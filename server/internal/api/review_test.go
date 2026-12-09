package api

import (
	"bufio"
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"babylog/internal/store"
)

func TestUpsertGuardedByHousehold(t *testing.T) {
	e := newEnv(t, Options{})
	tok := e.household("hh1", "d1")
	e.push(tok, ev("a", hl(t0.UnixMilli(), 0, "d1"), "d1", 1))
	n, err := e.st.UpsertRow(context.Background(), store.UpsertRowParams{
		TableName: "events", ID: "a", HouseholdID: "other", Hlc: "z", DeviceID: "x", ServerSeq: 99, Cols: "{}"})
	if err != nil || n != 0 {
		t.Fatalf("n=%d err=%v", n, err)
	}
}

func TestHLCSuffixMustMatchDevice(t *testing.T) {
	e := newEnv(t, Options{})
	tok := e.household("hh1", "d1")
	r := e.push(tok, ev("a", hl(t0.UnixMilli(), 0, "d2"), "d1", 1))
	if r.Accepted != 0 || len(r.Rejected) != 1 || r.Rejected[0].Reason != "bad_hlc" {
		t.Fatalf("%+v", r)
	}
}

func TestCursorAhead(t *testing.T) {
	e := newEnv(t, Options{})
	tok := e.household("hh1", "d1")
	e.push(tok, ev("a", hl(t0.UnixMilli(), 0, "d1"), "d1", 1))
	if w := e.do("GET", "/api/sync/pull?since=1", tok, nil); w.Code != 200 {
		t.Fatalf("since=max: %d", w.Code)
	}
	w := e.do("GET", "/api/sync/pull?since=2", tok, nil)
	if w.Code != 409 || !strings.Contains(w.Body.String(), `"cursor_ahead"`) {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
}

func TestTrailingJSONRejected(t *testing.T) {
	e := newEnv(t, Options{})
	tok := e.household("hh1", "d1")
	for _, b := range []string{`{"changes":[]}{}`, `{"changes":[]} x`} {
		if w := e.do("POST", "/api/sync/push", tok, b); w.Code != 400 {
			t.Errorf("%q: %d", b, w.Code)
		}
	}
	if w := e.do("POST", "/api/sync/push", tok, "{\"changes\":[]}\n"); w.Code != 200 {
		t.Errorf("trailing newline: %d", w.Code)
	}
}

func TestInviteCap(t *testing.T) {
	e := newEnv(t, Options{})
	tok := e.household("hh1", "d1")
	for i := 0; i < 5; i++ {
		if w := e.do("POST", "/api/pair/invite", tok, nil); w.Code != 201 {
			t.Fatalf("%d: %d", i, w.Code)
		}
	}
	w := e.do("POST", "/api/pair/invite", tok, nil)
	if w.Code != 429 || !strings.Contains(w.Body.String(), `"too_many_invites"`) {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	e.now = e.now.Add(11 * time.Minute) // expired ones no longer count
	if w := e.do("POST", "/api/pair/invite", tok, nil); w.Code != 201 {
		t.Fatalf("after expiry: %d", w.Code)
	}
}

func TestClientIPv6Prefix(t *testing.T) {
	for addr, want := range map[string]string{
		"[2001:db8:1:2:aaaa::1]:5000": "2001:db8:1:2::/64",
		"[2001:db8:1:2:bbbb::9]:6":    "2001:db8:1:2::/64",
		"192.0.2.7:1234":              "192.0.2.7",
	} {
		r := httptest.NewRequest("GET", "/", nil)
		r.RemoteAddr = addr
		if got := clientIP(r); got != want {
			t.Errorf("%s: %s want %s", addr, got, want)
		}
	}
}

func TestLimiterBounded(t *testing.T) {
	now := t0
	l := newLimiter(10, func() time.Time { return now })
	for i := 0; i < maxLimiterKeys+50; i++ {
		l.allow(string(rune(i + 1000)))
	}
	if len(l.m) > maxLimiterKeys {
		t.Fatalf("len=%d", len(l.m))
	}
}

func TestRevokeClosesStream(t *testing.T) {
	e := newEnv(t, Options{})
	a := e.household("hh", "dA")
	b := e.join(a, "dB")
	srv := httptest.NewServer(e.h)
	defer srv.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	req, _ := http.NewRequestWithContext(ctx, "GET", srv.URL+"/api/sync/stream", nil)
	req.Header.Set("Authorization", "Bearer "+b)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = resp.Body.Close() }()
	if w := e.do("POST", "/api/pair/devices/dB/revoke", a, nil); w.Code != 204 {
		t.Fatalf("revoke %d", w.Code)
	}
	done := make(chan struct{})
	go func() {
		sc := bufio.NewScanner(resp.Body)
		for sc.Scan() {
		}
		close(done)
	}()
	select {
	case <-done:
	case <-time.After(3 * time.Second):
		t.Fatal("stream still open after revoke")
	}
}
