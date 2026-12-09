package api

import (
	"bufio"
	"context"
	"database/sql"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	_ "modernc.org/sqlite"
	"time"
)

func TestPairingFlow(t *testing.T) {
	e := newEnv(t, Options{})
	a := e.household("hh1", "devA")
	if w := e.do("POST", "/api/pair/household", "", map[string]string{"household_id": "hh1", "device_id": "x", "device_name": "x"}); w.Code != 409 {
		t.Fatalf("dup household: %d", w.Code)
	}
	if w := e.do("POST", "/api/pair/household", "", map[string]string{"household_id": "hh9", "device_id": "devA", "device_name": "x"}); w.Code != 409 {
		t.Fatalf("dup device: %d", w.Code)
	}
	if w := e.do("GET", "/api/pair/devices", "", nil); w.Code != 401 || w.Body.String() != "{\"error\":\"unauthorized\"}\n" {
		t.Fatalf("no token: %d %q", w.Code, w.Body)
	}

	// invite: format, normalization, single use
	w := e.do("POST", "/api/pair/invite", a, nil)
	inv := decode[struct {
		Code      string
		ExpiresAt int64 `json:"expires_at"`
	}](t, w)
	if w.Code != 201 || len(inv.Code) != 8 || strings.ContainsAny(inv.Code, "ILOU") || inv.ExpiresAt != t0.Add(10*time.Minute).UnixMilli() {
		t.Fatalf("invite: %d %+v", w.Code, inv)
	}
	redeem := func(code, dev string) *httptest.ResponseRecorder {
		return e.do("POST", "/api/pair/redeem", "", map[string]string{"code": code, "device_id": dev, "device_name": dev})
	}
	sloppy := strings.ToLower(inv.Code[:4] + "-" + inv.Code[4:])
	// duplicate device id: 409 and the code must stay usable
	if w := redeem(sloppy, "devA"); w.Code != 409 {
		t.Fatalf("redeem dup device: %d", w.Code)
	}
	w = redeem(" "+sloppy+" ", "devB")
	if w.Code != 201 {
		t.Fatalf("redeem: %d %s", w.Code, w.Body)
	}
	r := decode[struct {
		Token       string
		HouseholdID string `json:"household_id"`
	}](t, w)
	if r.HouseholdID != "hh1" || r.Token == "" {
		t.Fatalf("redeem body %+v", r)
	}
	if w := redeem(inv.Code, "devC"); w.Code != 400 || !strings.Contains(w.Body.String(), "invalid_code") {
		t.Fatalf("reuse: %d %s", w.Code, w.Body)
	}
	if w := redeem("ZZZZZZZZ", "devC"); w.Code != 400 {
		t.Fatalf("unknown code: %d", w.Code)
	}

	// expired
	code := decode[struct{ Code string }](t, e.do("POST", "/api/pair/invite", a, nil)).Code
	e.now = e.now.Add(10*time.Minute + time.Second)
	if w := redeem(code, "devC"); w.Code != 400 {
		t.Fatalf("expired: %d", w.Code)
	}

	// devices + last_seen throttle
	w = e.do("GET", "/api/pair/devices", r.Token, nil)
	devs := decode[struct {
		Devices []struct {
			DeviceID   string `json:"device_id"`
			Current    bool
			Revoked    bool
			LastSeenAt int64 `json:"last_seen_at"`
		}
	}](t, w)
	if len(devs.Devices) != 2 || devs.Devices[1].DeviceID != "devB" || !devs.Devices[1].Current || devs.Devices[0].Current {
		t.Fatalf("devices %+v", devs)
	}
	if devs.Devices[1].LastSeenAt != e.now.UnixMilli() {
		t.Fatalf("last_seen not touched: %+v", devs.Devices[1])
	}

	// revoke: other device, then self
	if w := e.do("POST", "/api/pair/devices/nope/revoke", a, nil); w.Code != 404 {
		t.Fatalf("revoke unknown: %d", w.Code)
	}
	if w := e.do("POST", "/api/pair/devices/devB/revoke", a, nil); w.Code != 204 {
		t.Fatalf("revoke: %d", w.Code)
	}
	if w := e.do("GET", "/api/sync/pull", r.Token, nil); w.Code != 401 {
		t.Fatalf("revoked token: %d", w.Code)
	}
	if w := e.do("POST", "/api/pair/devices/devA/revoke", a, nil); w.Code != 204 {
		t.Fatalf("self revoke: %d", w.Code)
	}
	if w := e.do("GET", "/api/pair/devices", a, nil); w.Code != 401 {
		t.Fatalf("self revoked: %d", w.Code)
	}
}

func TestSetupToken(t *testing.T) {
	e := newEnv(t, Options{SetupToken: "s3cret"})
	body := map[string]string{"household_id": "h", "device_id": "d", "device_name": "d"}
	for _, h := range [][]string{nil, {"X-Setup-Token", "nope"}} {
		if w := e.do("POST", "/api/pair/household", "", body, h...); w.Code != 401 {
			t.Fatalf("%v: %d", h, w.Code)
		}
	}
	if w := e.do("POST", "/api/pair/household", "", body, "X-Setup-Token", "s3cret"); w.Code != 201 {
		t.Fatalf("with token: %d", w.Code)
	}
}

func TestPushLWWAndIdempotency(t *testing.T) {
	e := newEnv(t, Options{})
	tok := e.household("hh1", "d1")
	b := t0.UnixMilli()
	if r := e.push(tok, ev("e1", hl(b, 1, "d1"), "d1", 1)); r.Accepted != 1 || len(r.Rejected) != 0 {
		t.Fatalf("%+v", r)
	}
	p1 := e.pull(tok, 0, 100)
	// same push again: accepted, seq unchanged
	if r := e.push(tok, ev("e1", hl(b, 1, "d1"), "d1", 1)); r.Accepted != 1 {
		t.Fatalf("%+v", r)
	}
	// older: accepted but ignored
	e.push(tok, ev("e1", hl(b, 0, "d1"), "d1", 99))
	p2 := e.pull(tok, 0, 100)
	if len(p2.Rows) != 1 || *p2.Rows[0].ServerSeq != *p1.Rows[0].ServerSeq || string(p2.Rows[0].Cols) != string(p1.Rows[0].Cols) {
		t.Fatalf("not idempotent: %+v vs %+v", p1, p2)
	}
	// newer wins, new seq; device_id tiebreak via hlc string
	e.push(tok, ev("e1", hl(b, 2, "d1"), "d1", 2))
	e.push(tok, ev("e1", hl(b, 2, "d2"), "d2", 3)) // same ms/counter, bigger device wins
	e.push(tok, ev("e1", hl(b, 2, "d0"), "d0", 4)) // smaller loses
	p3 := e.pull(tok, 0, 100)
	if len(p3.Rows) != 1 || p3.Rows[0].DeviceID != "d2" || *p3.Rows[0].ServerSeq != 3 || p3.Next != 3 {
		t.Fatalf("lww: %+v", p3.Rows)
	}
	// tombstone
	del := ev("e1", hl(b, 3, "d1"), "d1", 5)
	del["deleted"] = true
	e.push(tok, del)
	if p := e.pull(tok, 3, 100); len(p.Rows) != 1 || !p.Rows[0].Deleted {
		t.Fatalf("tombstone: %+v", p.Rows)
	}
}

func TestPushRejections(t *testing.T) {
	e := newEnv(t, Options{})
	tok := e.household("hh1", "d1")
	other := e.household("hh2", "d2")
	b := t0.UnixMilli()
	good := hl(b, 0, "d1")
	e.push(other, ev("owned-by-2", hl(b, 0, "d2"), "d2", 1))

	mod := func(r map[string]any, k string, v any) map[string]any { r[k] = v; return r }
	big := map[string]any{"type": "x", "data": map[string]any{"s": strings.Repeat("a", 70<<10)}}
	hh := func(id string) map[string]any {
		return map[string]any{"table": "households", "id": id, "hlc": good, "device_id": "d1", "cols": map[string]any{"name": "n"}}
	}
	cases := []struct {
		name, reason string
		row          map[string]any
	}{
		{"table", "unknown_table", mod(ev("a", good, "d1", 1), "table", "nope")},
		{"hlc", "bad_hlc", ev("a", "garbage", "d1", 1)},
		{"skew", "clock_skew", ev("a", hl(b+24*3600*1000+1, 0, "d1"), "d1", 1)},
		{"cols not object", "bad_cols", mod(ev("a", good, "d1", 1), "cols", "str")},
		{"cols null", "bad_cols", mod(ev("a", good, "d1", 1), "cols", nil)},
		{"no type", "bad_cols", mod(ev("a", good, "d1", 1), "cols", map[string]any{"data": map[string]any{}})},
		{"empty type", "bad_cols", mod(ev("a", good, "d1", 1), "cols", map[string]any{"type": "", "data": map[string]any{}})},
		{"data not object", "bad_cols", mod(ev("a", good, "d1", 1), "cols", map[string]any{"type": "x", "data": []int{1}})},
		{"too large", "too_large", mod(ev("a", good, "d1", 1), "cols", big)},
		{"foreign households id", "wrong_household", hh("hh2")},
		{"id of other household", "wrong_household", ev("owned-by-2", hl(b, 5, "d1"), "d1", 1)},
	}
	for _, c := range cases {
		r := e.push(tok, c.row)
		if r.Accepted != 0 || len(r.Rejected) != 1 || r.Rejected[0].Reason != c.reason {
			t.Errorf("%s: %+v", c.name, r)
		}
	}
	// 24h exactly is fine; own households row is fine
	if r := e.push(tok, ev("ok", hl(b+24*3600*1000, 0, "d1"), "d1", 1), hh("hh1")); r.Accepted != 2 {
		t.Errorf("valid rows: %+v", r)
	}
	// mixed batch: valid rows still applied
	r := e.push(tok, ev("m1", good, "d1", 1), ev("m2", "bad", "d1", 1))
	if r.Accepted != 1 || len(r.Rejected) != 1 {
		t.Errorf("mixed: %+v", r)
	}
	// limits
	many := make([]map[string]any, 501)
	for i := range many {
		many[i] = ev("x", good, "d1", 1)
	}
	if w := e.do("POST", "/api/sync/push", tok, map[string]any{"changes": many}); w.Code != 400 {
		t.Errorf("501 changes: %d", w.Code)
	}
	if w := e.do("POST", "/api/sync/push", tok, `{"changes":[],"pad":"`+strings.Repeat("a", 2<<20)+`"}`); w.Code != 413 {
		t.Errorf("big body: %d", w.Code)
	}
	if w := e.do("POST", "/api/sync/push", tok, "{nope"); w.Code != 400 {
		t.Errorf("bad json: %d", w.Code)
	}
}

func TestHouseholdIsolation(t *testing.T) {
	e := newEnv(t, Options{})
	a := e.household("hhA", "dA")
	b := e.household("hhB", "dB")
	base := t0.UnixMilli()
	e.push(a, ev("shared-id", hl(base, 1, "dA"), "dA", 1))
	// B tries to overwrite A's row with a newer hlc, then writes its own rows
	r := e.push(b, ev("shared-id", hl(base+1000, 0, "dB"), "dB", 2), ev("b-only", hl(base, 1, "dB"), "dB", 3))
	if r.Accepted != 1 || len(r.Rejected) != 1 || r.Rejected[0].Reason != "wrong_household" {
		t.Fatalf("%+v", r)
	}
	pa, pb := e.pull(a, 0, 100), e.pull(b, 0, 100)
	if len(pa.Rows) != 1 || pa.Rows[0].ID != "shared-id" || pa.Rows[0].DeviceID != "dA" {
		t.Fatalf("A sees %+v", pa.Rows)
	}
	if len(pb.Rows) != 1 || pb.Rows[0].ID != "b-only" {
		t.Fatalf("B sees %+v", pb.Rows)
	}
	// device list is per household too
	d := decode[struct{ Devices []struct{} }](t, e.do("GET", "/api/pair/devices", a, nil))
	if len(d.Devices) != 1 {
		t.Fatal("device leak")
	}
	if w := e.do("POST", "/api/pair/devices/dB/revoke", a, nil); w.Code != 404 {
		t.Fatalf("cross-household revoke: %d", w.Code)
	}
}

func TestPullPagination(t *testing.T) {
	e := newEnv(t, Options{})
	tok := e.household("hh", "d")
	b := t0.UnixMilli()
	var rows []map[string]any
	for i := 0; i < 5; i++ {
		rows = append(rows, ev(string(rune('a'+i)), hl(b, i, "d"), "d", i))
	}
	e.push(tok, rows...)
	var got []string
	since := int64(0)
	for pages := 0; ; pages++ {
		p := e.pull(tok, since, 2)
		for _, r := range p.Rows {
			got = append(got, r.ID)
		}
		since = p.Next
		if !p.HasMore {
			if pages != 2 {
				t.Fatalf("pages=%d", pages)
			}
			break
		}
	}
	if strings.Join(got, "") != "abcde" || since != 5 {
		t.Fatalf("got %v next=%d", got, since)
	}
	if p := e.pull(tok, 5, 2); len(p.Rows) != 0 || p.Next != 5 || p.HasMore {
		t.Fatalf("empty pull %+v", p)
	}
	for _, q := range []string{"since=-1", "since=x", "limit=0", "limit=x"} {
		if w := e.do("GET", "/api/sync/pull?"+q, tok, nil); w.Code != 400 {
			t.Errorf("%s: %d", q, w.Code)
		}
	}
	if w := e.do("GET", "/api/sync/pull?limit=99999", tok, nil); w.Code != 200 {
		t.Errorf("limit clamp: %d", w.Code)
	}
}

func TestStreamSSE(t *testing.T) {
	e := newEnv(t, Options{PingEvery: 50 * time.Millisecond})
	tok := e.household("hh", "d")
	other := e.household("hh2", "d2")
	srv := httptest.NewServer(e.h)
	defer srv.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	req, _ := http.NewRequestWithContext(ctx, "GET", srv.URL+"/api/sync/stream", nil)
	req.Header.Set("Authorization", "Bearer "+tok)
	resp, err := http.DefaultClient.Do(req) // returns once headers are flushed, i.e. subscribed
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != 200 || resp.Header.Get("Content-Type") != "text/event-stream" {
		t.Fatalf("%d %v", resp.StatusCode, resp.Header)
	}
	e.push(other, ev("x", hl(t0.UnixMilli(), 0, "d2"), "d2", 1)) // other household: no event
	e.push(tok, ev("a", hl(t0.UnixMilli(), 0, "d"), "d", 1))
	lines := make(chan string, 8)
	go func() {
		sc := bufio.NewScanner(resp.Body)
		for sc.Scan() {
			lines <- sc.Text()
		}
	}()
	for {
		select {
		case l := <-lines:
			if strings.HasPrefix(l, "data:") {
				if l == `data: {"seq":0}` {
					continue // initial seq on connect
				}
				if l != `data: {"seq":2}` {
					t.Fatalf("got %q", l)
				}
				return
			}
		case <-time.After(3 * time.Second):
			t.Fatal("no SSE event")
		}
	}
}

func TestRateLimit(t *testing.T) {
	e := newEnv(t, Options{PairLimit: 10})
	codes := make([]int, 0, 12)
	for i := 0; i < 12; i++ {
		w := e.do("POST", "/api/pair/redeem", "", map[string]string{"code": "AAAAAAAA", "device_id": "d", "device_name": "d"})
		codes = append(codes, w.Code)
	}
	if codes[9] != 400 || codes[10] != 429 || codes[11] != 429 {
		t.Fatalf("%v", codes)
	}
	e.now = e.now.Add(time.Minute) // refilled
	if w := e.do("POST", "/api/pair/redeem", "", map[string]string{"code": "AAAAAAAA", "device_id": "d", "device_name": "d"}); w.Code != 400 {
		t.Fatalf("after refill: %d", w.Code)
	}
}

func TestBackup(t *testing.T) {
	e := newEnv(t, Options{})
	tok := e.household("hh", "d")
	e.push(tok, ev("a", hl(t0.UnixMilli(), 0, "d"), "d", 1))
	dest := filepath.Join(t.TempDir(), "b.db")
	if err := e.st.Backup(context.Background(), dest); err != nil {
		t.Fatal(err)
	}
	if err := e.st.Backup(context.Background(), dest); err == nil {
		t.Fatal("backup over existing file must fail")
	}
	db, err := sql.Open("sqlite", dest)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = db.Close() }()
	var n int
	if err := db.QueryRow("SELECT COUNT(*) FROM rows").Scan(&n); err != nil || n != 1 {
		t.Fatalf("n=%d err=%v", n, err)
	}
}
