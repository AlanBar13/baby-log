package api

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"
	"time"

	"babylog/internal/hlc"
	"babylog/internal/store"
)

var t0 = time.Date(2026, 6, 1, 12, 0, 0, 0, time.UTC)

type env struct {
	t   *testing.T
	h   http.Handler
	st  *store.Store
	now time.Time
}

func newEnv(t *testing.T, opt Options) *env {
	t.Helper()
	st, err := store.Open(filepath.Join(t.TempDir(), "sub", "t.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = st.Close() })
	e := &env{t: t, st: st, now: t0}
	opt.Now = func() time.Time { return e.now }
	if opt.PairLimit == 0 {
		opt.PairLimit = 100000
	}
	e.h = NewHandler(spa, st, opt)
	return e
}

func (e *env) do(method, path, tok string, body any, hdr ...string) *httptest.ResponseRecorder {
	e.t.Helper()
	var rd bytes.Buffer
	if s, ok := body.(string); ok {
		rd.WriteString(s)
	} else if body != nil {
		_ = json.NewEncoder(&rd).Encode(body)
	}
	r := httptest.NewRequest(method, path, &rd)
	if tok != "" {
		r.Header.Set("Authorization", "Bearer "+tok)
	}
	for i := 0; i+1 < len(hdr); i += 2 {
		r.Header.Set(hdr[i], hdr[i+1])
	}
	w := httptest.NewRecorder()
	e.h.ServeHTTP(w, r)
	return w
}

func decode[T any](t *testing.T, w *httptest.ResponseRecorder) T {
	t.Helper()
	var v T
	if err := json.Unmarshal(w.Body.Bytes(), &v); err != nil {
		t.Fatalf("decode %q: %v", w.Body, err)
	}
	return v
}

func (e *env) household(hh, dev string) string {
	e.t.Helper()
	w := e.do("POST", "/api/pair/household", "", map[string]string{"household_id": hh, "device_id": dev, "device_name": dev})
	if w.Code != 201 {
		e.t.Fatalf("household: %d %s", w.Code, w.Body)
	}
	return decode[struct{ Token string }](e.t, w).Token
}

// join pairs a new device into the household of tok via invite+redeem.
func (e *env) join(tok, dev string) string {
	e.t.Helper()
	w := e.do("POST", "/api/pair/invite", tok, nil)
	if w.Code != 201 {
		e.t.Fatalf("invite: %d %s", w.Code, w.Body)
	}
	code := decode[struct{ Code string }](e.t, w).Code
	w = e.do("POST", "/api/pair/redeem", "", map[string]string{"code": code, "device_id": dev, "device_name": dev})
	if w.Code != 201 {
		e.t.Fatalf("redeem: %d %s", w.Code, w.Body)
	}
	return decode[struct{ Token string }](e.t, w).Token
}

func hl(ms int64, counter int, dev string) string { return hlc.Format(ms, counter, dev) }

func ev(id, h, dev string, v int) map[string]any {
	return map[string]any{"table": "events", "id": id, "hlc": h, "device_id": dev, "deleted": false,
		"cols": map[string]any{"type": "contraction", "started_at": v, "data": map[string]any{"v": v}}}
}

type pushRes struct {
	Accepted int
	Rejected []rejection
}

func (e *env) push(tok string, rows ...map[string]any) pushRes {
	e.t.Helper()
	w := e.do("POST", "/api/sync/push", tok, map[string]any{"changes": rows})
	if w.Code != 200 {
		e.t.Fatalf("push: %d %s", w.Code, w.Body)
	}
	return decode[pushRes](e.t, w)
}

type pullRes struct {
	Rows    []wireRow
	Next    int64
	HasMore bool
}

func (e *env) pull(tok string, since int64, limit int) pullRes {
	e.t.Helper()
	w := e.do("GET", fmt.Sprintf("/api/sync/pull?since=%d&limit=%d", since, limit), tok, nil)
	if w.Code != 200 {
		e.t.Fatalf("pull: %d %s", w.Code, w.Body)
	}
	return decode[pullRes](e.t, w)
}
