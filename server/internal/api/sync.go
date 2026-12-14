package api

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"time"

	"babylog/internal/hlc"
	"babylog/internal/store"
)

const (
	maxChanges  = 500
	maxBody     = 2 << 20
	maxColsSize = 64 << 10
	maxSkew     = 24 * time.Hour
)

// ponytail: extend per phase (PLAN 5.1); cols stay opaque.
var syncTables = map[string]bool{"households": true, "members": true, "babies": true, "events": true, "appointments": true, "reminders": true, "measurements": true, "vaccine_catalog": true, "vaccine_doses": true, "screenings": true}

type wireRow struct {
	Table     string          `json:"table"`
	ID        string          `json:"id"`
	HLC       string          `json:"hlc"`
	DeviceID  string          `json:"device_id"`
	Deleted   bool            `json:"deleted"`
	Cols      json.RawMessage `json:"cols"`
	ServerSeq *int64          `json:"server_seq,omitempty"`
}

type rejection struct {
	Table  string `json:"table"`
	ID     string `json:"id"`
	Reason string `json:"reason"`
}

func isObject(raw json.RawMessage) bool {
	t := bytes.TrimSpace(raw)
	return len(t) > 0 && t[0] == '{' && json.Valid(t)
}

// validate returns a rejection reason, or "" if the row is acceptable.
func (s *server) validate(c *wireRow, hh string) string {
	if !syncTables[c.Table] {
		return "unknown_table"
	}
	p, err := hlc.Parse(c.HLC)
	if err != nil {
		return "bad_hlc"
	}
	if p.DeviceID != c.DeviceID {
		return "bad_hlc"
	}
	if p.Ms > s.opt.Now().Add(maxSkew).UnixMilli() {
		return "clock_skew"
	}
	if len(c.Cols) > maxColsSize {
		return "too_large"
	}
	if c.ID == "" || len(c.ID) > maxIDLen || c.DeviceID == "" || !isObject(c.Cols) {
		return "bad_cols"
	}
	if c.Table == "households" && c.ID != hh {
		return "wrong_household"
	}
	if c.Table == "events" {
		var e struct {
			Type string          `json:"type"`
			Data json.RawMessage `json:"data"`
		}
		if json.Unmarshal(c.Cols, &e) != nil || e.Type == "" || !isObject(e.Data) {
			return "bad_cols"
		}
	}
	return ""
}

func (s *server) push(w http.ResponseWriter, r *http.Request, d device) {
	var req struct {
		Changes []wireRow `json:"changes"`
	}
	if !readJSON(w, r, maxBody, &req) {
		return
	}
	if len(req.Changes) > maxChanges {
		writeErr(w, http.StatusBadRequest, "too_many_changes")
		return
	}
	rejected := []rejection{}
	accepted := 0
	var lastSeq int64
	err := s.st.Tx(r.Context(), func(q *store.Queries) error {
		rejected, accepted, lastSeq = rejected[:0], 0, 0 // fresh state if the tx is ever retried
		for i := range req.Changes {
			c := &req.Changes[i]
			if reason := s.validate(c, d.HouseholdID); reason != "" {
				rejected = append(rejected, rejection{c.Table, c.ID, reason})
				continue
			}
			meta, err := q.RowMeta(r.Context(), store.RowMetaParams{TableName: c.Table, ID: c.ID})
			if err != nil && !errors.Is(err, sql.ErrNoRows) {
				return err
			}
			exists := err == nil
			if exists && meta.HouseholdID != d.HouseholdID {
				rejected = append(rejected, rejection{c.Table, c.ID, "wrong_household"})
				continue
			}
			if exists && c.HLC <= meta.Hlc {
				accepted++
				continue // idempotent / older: no change
			}
			seq, err := q.NextSeq(r.Context())
			if err != nil {
				return err
			}
			del := int64(0)
			if c.Deleted {
				del = 1
			}
			n, err := q.UpsertRow(r.Context(), store.UpsertRowParams{
				TableName: c.Table, ID: c.ID, HouseholdID: d.HouseholdID, Hlc: c.HLC,
				DeviceID: c.DeviceID, Deleted: del, ServerSeq: seq, Cols: string(c.Cols),
			})
			if err != nil {
				return err
			}
			if n == 0 { // guarded by household_id in the SQL
				rejected = append(rejected, rejection{c.Table, c.ID, "wrong_household"})
				continue
			}
			accepted++
			lastSeq = seq
		}
		return nil
	})
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "internal")
		return
	}
	if lastSeq > 0 {
		s.broker.publish(d.HouseholdID, lastSeq)
	}
	writeObj(w, http.StatusOK, map[string]any{"accepted": accepted, "rejected": rejected})
}

func (s *server) pull(w http.ResponseWriter, r *http.Request, d device) {
	since, limit := int64(0), int64(500)
	var err error
	if v := r.URL.Query().Get("since"); v != "" {
		if since, err = strconv.ParseInt(v, 10, 64); err != nil || since < 0 {
			writeErr(w, http.StatusBadRequest, "bad_request")
			return
		}
	}
	if v := r.URL.Query().Get("limit"); v != "" {
		if limit, err = strconv.ParseInt(v, 10, 64); err != nil || limit < 1 {
			writeErr(w, http.StatusBadRequest, "bad_request")
			return
		}
		limit = min(limit, 1000)
	}
	if top, err := s.st.MaxSeq(r.Context()); err != nil {
		writeErr(w, http.StatusInternalServerError, "internal")
		return
	} else if since > top {
		writeErr(w, http.StatusConflict, "cursor_ahead")
		return
	}
	got, err := s.st.PullRows(r.Context(), store.PullRowsParams{HouseholdID: d.HouseholdID, ServerSeq: since, Limit: limit + 1})
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "internal")
		return
	}
	hasMore := int64(len(got)) > limit
	if hasMore {
		got = got[:limit]
	}
	rows := make([]wireRow, 0, len(got))
	next := since
	for _, g := range got {
		seq := g.ServerSeq
		rows = append(rows, wireRow{g.TableName, g.ID, g.Hlc, g.DeviceID, g.Deleted != 0, json.RawMessage(g.Cols), &seq})
		next = seq
	}
	writeObj(w, http.StatusOK, map[string]any{"rows": rows, "next": next, "hasMore": hasMore})
}

func (s *server) stream(w http.ResponseWriter, r *http.Request, d device) {
	fl, ok := w.(http.Flusher)
	if !ok {
		writeErr(w, http.StatusInternalServerError, "internal")
		return
	}
	sb, cancel := s.broker.subscribe(d.HouseholdID, d.ID)
	defer cancel()
	rc := http.NewResponseController(w) // long-lived: lift the server read/write timeouts
	_ = rc.SetReadDeadline(time.Time{})
	_ = rc.SetWriteDeadline(time.Time{})
	top, err := s.st.HouseholdMaxSeq(r.Context(), d.HouseholdID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "internal")
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.WriteHeader(http.StatusOK)
	if _, err := fmt.Fprintf(w, "data: {\"seq\":%d}\n\n", top); err != nil {
		return
	}
	fl.Flush()
	tick := time.NewTicker(s.opt.PingEvery)
	defer tick.Stop()
	for {
		select {
		case <-r.Context().Done():
			return
		case <-sb.closed:
			return
		case seq := <-sb.ch:
			_, err = fmt.Fprintf(w, "data: {\"seq\":%d}\n\n", seq)
		case <-tick.C:
			_, err = fmt.Fprint(w, ": ping\n\n")
		}
		if err != nil {
			return // client gone
		}
		fl.Flush()
	}
}
