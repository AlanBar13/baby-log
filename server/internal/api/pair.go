package api

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"database/sql"
	"errors"
	"net/http"
	"strings"
	"time"

	"babylog/internal/store"
)

const (
	crockford      = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
	inviteTTL      = 10 * time.Minute
	maxIDLen       = 128
	maxName        = 100
	maxLiveInvites = 5
)

type device struct {
	ID, HouseholdID string
}

func newCode() (string, error) {
	b := make([]byte, 8)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	for i := range b {
		b[i] = crockford[b[i]&31] // 256 % 32 == 0: no modulo bias
	}
	return string(b), nil
}

// normalizeCode: uppercase, drop spaces/hyphens, Crockford aliases (O->0, I/L->1).
func normalizeCode(s string) string {
	var sb strings.Builder
	for _, c := range strings.ToUpper(s) {
		switch c {
		case ' ', '-':
			continue
		case 'O':
			c = '0'
		case 'I', 'L':
			c = '1'
		}
		sb.WriteRune(c)
	}
	return sb.String()
}

func validIDName(id, name string) bool {
	return id != "" && len(id) <= maxIDLen && strings.TrimSpace(name) != "" && len(name) <= maxName
}

type pairReq struct {
	HouseholdID string `json:"household_id"`
	DeviceID    string `json:"device_id"`
	DeviceName  string `json:"device_name"`
	Code        string `json:"code"`
}

var errConflict = errors.New("conflict")
var errBadCode = errors.New("invalid_code")

// newDevice inserts a device and returns its fresh token.
func (s *server) newDevice(ctx context.Context, q *store.Queries, hh, id, name string) (string, error) {
	n, err := q.CountDevices(ctx, id)
	if err != nil {
		return "", err
	}
	if n > 0 {
		return "", errConflict
	}
	tok, err := newToken()
	if err != nil {
		return "", err
	}
	now := s.nowMs()
	return tok, q.InsertDevice(ctx, store.InsertDeviceParams{
		ID: id, HouseholdID: hh, Name: name, TokenHash: hashToken(tok), CreatedAt: now, LastSeenAt: now,
	})
}

func (s *server) pairHousehold(w http.ResponseWriter, r *http.Request) {
	if s.opt.SetupToken != "" &&
		subtle.ConstantTimeCompare([]byte(r.Header.Get("X-Setup-Token")), []byte(s.opt.SetupToken)) != 1 {
		writeErr(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	var req pairReq
	if !readJSON(w, r, 64<<10, &req) {
		return
	}
	if !validIDName(req.HouseholdID, req.DeviceName) || req.DeviceID == "" || len(req.DeviceID) > maxIDLen {
		writeErr(w, http.StatusBadRequest, "bad_request")
		return
	}
	var tok string
	err := s.st.Tx(r.Context(), func(q *store.Queries) error {
		n, err := q.CountHouseholds(r.Context(), req.HouseholdID)
		if err != nil {
			return err
		}
		if n > 0 {
			return errConflict
		}
		if err := q.InsertHousehold(r.Context(), store.InsertHouseholdParams{ID: req.HouseholdID, CreatedAt: s.nowMs()}); err != nil {
			return err
		}
		tok, err = s.newDevice(r.Context(), q, req.HouseholdID, req.DeviceID, req.DeviceName)
		return err
	})
	switch {
	case errors.Is(err, errConflict):
		writeErr(w, http.StatusConflict, "conflict")
	case err != nil:
		writeErr(w, http.StatusInternalServerError, "internal")
	default:
		writeObj(w, http.StatusCreated, map[string]string{"token": tok})
	}
}

func (s *server) pairInvite(w http.ResponseWriter, r *http.Request, d device) {
	code, err := newCode()
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "internal")
		return
	}
	live, err := s.st.CountLiveInvites(r.Context(), store.CountLiveInvitesParams{HouseholdID: d.HouseholdID, ExpiresAt: s.nowMs()})
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "internal")
		return
	}
	if live >= maxLiveInvites {
		writeErr(w, http.StatusTooManyRequests, "too_many_invites")
		return
	}
	exp := s.opt.Now().Add(inviteTTL).UnixMilli()
	if err := s.st.InsertInvite(r.Context(), store.InsertInviteParams{
		CodeHash: hashToken(code), HouseholdID: d.HouseholdID, ExpiresAt: exp,
	}); err != nil {
		writeErr(w, http.StatusInternalServerError, "internal")
		return
	}
	writeObj(w, http.StatusCreated, map[string]any{"code": code, "expires_at": exp})
}

func (s *server) pairRedeem(w http.ResponseWriter, r *http.Request) {
	var req pairReq
	if !readJSON(w, r, 64<<10, &req) {
		return
	}
	if !validIDName(req.DeviceID, req.DeviceName) {
		writeErr(w, http.StatusBadRequest, "bad_request")
		return
	}
	var tok, hh string
	hash := hashToken(normalizeCode(req.Code))
	// One transaction: a failed device insert (409) leaves the code unused.
	err := s.st.Tx(r.Context(), func(q *store.Queries) error {
		inv, err := q.InviteByHash(r.Context(), hash)
		if errors.Is(err, sql.ErrNoRows) {
			return errBadCode
		}
		if err != nil {
			return err
		}
		if inv.UsedAt.Valid || inv.ExpiresAt <= s.nowMs() {
			return errBadCode
		}
		n, err := q.UseInvite(r.Context(), store.UseInviteParams{UsedAt: sql.NullInt64{Int64: s.nowMs(), Valid: true}, CodeHash: hash})
		if err != nil {
			return err
		}
		if n != 1 {
			return errBadCode
		}
		hh = inv.HouseholdID
		tok, err = s.newDevice(r.Context(), q, hh, req.DeviceID, req.DeviceName)
		return err
	})
	switch {
	case errors.Is(err, errBadCode):
		writeErr(w, http.StatusBadRequest, "invalid_code")
	case errors.Is(err, errConflict):
		writeErr(w, http.StatusConflict, "conflict")
	case err != nil:
		writeErr(w, http.StatusInternalServerError, "internal")
	default:
		writeObj(w, http.StatusCreated, map[string]string{"token": tok, "household_id": hh})
	}
}

func (s *server) listDevices(w http.ResponseWriter, r *http.Request, d device) {
	rows, err := s.st.ListDevices(r.Context(), d.HouseholdID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "internal")
		return
	}
	type dev struct {
		DeviceID   string `json:"device_id"`
		Name       string `json:"name"`
		CreatedAt  int64  `json:"created_at"`
		LastSeenAt int64  `json:"last_seen_at"`
		Revoked    bool   `json:"revoked"`
		Current    bool   `json:"current"`
	}
	out := make([]dev, 0, len(rows))
	for _, x := range rows {
		out = append(out, dev{x.ID, x.Name, x.CreatedAt, x.LastSeenAt, x.Revoked != 0, x.ID == d.ID})
	}
	writeObj(w, http.StatusOK, map[string]any{"devices": out})
}

func (s *server) revokeDevice(w http.ResponseWriter, r *http.Request, d device) {
	n, err := s.st.RevokeDevice(r.Context(), store.RevokeDeviceParams{ID: r.PathValue("id"), HouseholdID: d.HouseholdID})
	switch {
	case err != nil:
		writeErr(w, http.StatusInternalServerError, "internal")
	case n == 0:
		writeErr(w, http.StatusNotFound, "not_found")
	default:
		if err := s.st.DeleteDeviceSubscriptions(r.Context(), r.PathValue("id")); err != nil {
			writeErr(w, http.StatusInternalServerError, "internal")
			return
		}
		s.broker.kick(d.HouseholdID, r.PathValue("id"))
		w.WriteHeader(http.StatusNoContent)
	}
}
