package api

import (
	"context"
	"crypto/ecdh"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"babylog/internal/push"
)

type got struct {
	path, auth, enc, ttl string
	body                 []byte
}

type fakePush struct {
	*httptest.Server
	mu   sync.Mutex
	reqs []got
	code map[string]int // path -> forced status
}

func newFakePush(t *testing.T) *fakePush {
	f := &fakePush{code: map[string]int{}}
	f.Server = httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		f.mu.Lock()
		defer f.mu.Unlock()
		f.reqs = append(f.reqs, got{r.URL.Path, r.Header.Get("Authorization"), r.Header.Get("Content-Encoding"), r.Header.Get("TTL"), b})
		if c := f.code[r.URL.Path]; c != 0 {
			w.WriteHeader(c)
			return
		}
		w.WriteHeader(http.StatusCreated)
	}))
	t.Cleanup(f.Close)
	return f
}

// take returns and clears the requests received so far.
func (f *fakePush) take() []got {
	f.mu.Lock()
	defer f.mu.Unlock()
	r := f.reqs
	f.reqs = nil
	return r
}

type dev struct {
	tok  string
	priv *ecdh.PrivateKey
	auth []byte
}

func (e *env) subscribe(f *fakePush, tok, path string) dev {
	e.t.Helper()
	d := dev{tok: tok, auth: make([]byte, 16)}
	d.priv, _ = ecdh.P256().GenerateKey(rand.Reader)
	_, _ = rand.Read(d.auth)
	w := e.do("POST", "/api/push/subscribe", tok, map[string]any{
		"endpoint": f.URL + path,
		"keys": map[string]string{
			"p256dh": base64.RawURLEncoding.EncodeToString(d.priv.PublicKey().Bytes()),
			"auth":   base64.URLEncoding.EncodeToString(d.auth), // padded is accepted too
		},
	})
	if w.Code != 204 {
		e.t.Fatalf("subscribe: %d %s", w.Code, w.Body)
	}
	return d
}

func (d dev) payload(t *testing.T, g got) map[string]string {
	t.Helper()
	if g.enc != "aes128gcm" || g.ttl != "3600" || !strings.HasPrefix(g.auth, "vapid t=") {
		t.Fatalf("bad headers: %+v", g)
	}
	pt, err := push.Decrypt(g.body, d.priv, d.auth)
	if err != nil {
		t.Fatal(err)
	}
	var m map[string]string
	if err := json.Unmarshal(pt, &m); err != nil {
		t.Fatal(err)
	}
	return m
}

func TestPushReminderAcceptance(t *testing.T) {
	f := newFakePush(t)
	e := newEnv(t, Options{})
	ps, err := push.New(context.Background(), e.st, "", f.Client())
	if err != nil {
		t.Fatal(err)
	}
	e.h = NewHandler(spa, e.st, Options{Now: func() time.Time { return e.now }, PairLimit: 100000, Push: ps, PushHostOK: func(string) bool { return true }})

	if w := e.do("GET", "/api/push/key", "", nil); w.Code != 200 || len(decode[struct{ Key string }](t, w).Key) != 87 {
		t.Fatalf("key: %d %s", w.Code, w.Body)
	}
	tokA := e.household("hh", "devA")
	tokB := e.join(tokA, "devB")
	a := e.subscribe(f, tokA, "/a")
	b := e.subscribe(f, tokB, "/b")

	feed := t0.Add(-time.Hour).UnixMilli()
	h := hl(t0.UnixMilli(), 0, "devA")
	e.push(tokA,
		map[string]any{"table": "events", "id": "f1", "hlc": h, "device_id": "devA", "deleted": false,
			"cols": map[string]any{"type": "feeding", "started_at": feed, "data": map[string]any{}}},
		map[string]any{"table": "reminders", "id": "r1", "hlc": h, "device_id": "devA", "deleted": false,
			"cols": map[string]any{"kind": "feeding", "rule": map[string]any{"after_min": 180}, "enabled": true}})
	due := time.UnixMilli(feed).Add(180 * time.Minute) // t0 + 2h

	ctx := context.Background()
	ps.Tick(ctx, due.Add(-time.Second))
	if r := f.take(); len(r) != 0 {
		t.Fatalf("pushed before due: %d", len(r))
	}
	ps.Tick(ctx, due)
	r := f.take()
	if len(r) != 2 {
		t.Fatalf("want 2 pushes, got %d", len(r))
	}
	for _, g := range r {
		d := a
		if g.path == "/b" {
			d = b
		}
		if m := d.payload(t, g); m["kind"] != "feeding" || m["id"] != "r1" {
			t.Fatalf("payload %v", m)
		}
	}
	if r[0].path == r[1].path {
		t.Fatal("both pushes went to the same device")
	}
	ps.Tick(ctx, due.Add(time.Minute))
	if r := f.take(); len(r) != 0 {
		t.Fatalf("duplicate push: %d", len(r))
	}

	// Test push goes only to the caller.
	if w := e.do("POST", "/api/push/test", tokA, nil); w.Code != 204 {
		t.Fatal(w.Code)
	}
	if r := f.take(); len(r) != 1 || r[0].path != "/a" || a.payload(t, r[0])["kind"] != "test" {
		t.Fatalf("test push: %+v", r)
	}

	// New feeding moves the due time; revoked B gets nothing.
	e.now = t0.Add(3 * time.Hour)
	feed2 := e.now.UnixMilli()
	e.push(tokA, map[string]any{"table": "events", "id": "f2", "hlc": hl(feed2, 0, "devA"), "device_id": "devA", "deleted": false,
		"cols": map[string]any{"type": "feeding", "started_at": feed2, "data": map[string]any{}}})
	if w := e.do("POST", "/api/pair/devices/devB/revoke", tokA, nil); w.Code != 204 {
		t.Fatal(w.Code)
	}
	ps.Tick(ctx, e.now.Add(180*time.Minute))
	if r := f.take(); len(r) != 1 || r[0].path != "/a" {
		t.Fatalf("after revoke: %+v", r)
	}
	var n int
	if err := e.st.DB.QueryRow(`SELECT COUNT(*) FROM push_subscriptions WHERE device_id='devB'`).Scan(&n); err != nil || n != 0 {
		t.Fatalf("revoked device keeps subscriptions: %d %v", n, err)
	}

	// 410 from the push service drops the subscription.
	f.mu.Lock()
	f.code["/a"] = http.StatusGone
	f.mu.Unlock()
	if w := e.do("POST", "/api/push/test", tokA, nil); w.Code != 204 {
		t.Fatal(w.Code)
	}
	if err := e.st.DB.QueryRow(`SELECT COUNT(*) FROM push_subscriptions`).Scan(&n); err != nil || n != 0 {
		t.Fatalf("gone subscription kept: %d %v", n, err)
	}
}

func TestPushSubscribeValidation(t *testing.T) {
	f := newFakePush(t)
	e := newEnv(t, Options{})
	ps, _ := push.New(context.Background(), e.st, "", f.Client())
	e.h = NewHandler(spa, e.st, Options{Now: func() time.Time { return e.now }, PairLimit: 100000, Push: ps, PushHostOK: func(string) bool { return true }})
	tok := e.household("hh", "devA")
	k, _ := ecdh.P256().GenerateKey(rand.Reader)
	pub := base64.RawURLEncoding.EncodeToString(k.PublicKey().Bytes())
	auth := base64.RawURLEncoding.EncodeToString(make([]byte, 16))
	for name, body := range map[string]map[string]any{
		"http":       {"endpoint": "http://x.example/p", "keys": map[string]string{"p256dh": pub, "auth": auth}},
		"long":       {"endpoint": "https://x.example/" + strings.Repeat("a", 2100), "keys": map[string]string{"p256dh": pub, "auth": auth}},
		"short key":  {"endpoint": "https://x.example/p", "keys": map[string]string{"p256dh": "AAAA", "auth": auth}},
		"short auth": {"endpoint": "https://x.example/p", "keys": map[string]string{"p256dh": pub, "auth": "AAAA"}},
	} {
		if w := e.do("POST", "/api/push/subscribe", tok, body); w.Code != 400 {
			t.Errorf("%s: %d", name, w.Code)
		}
	}
	if w := e.do("POST", "/api/push/subscribe", "", map[string]any{}); w.Code != 401 {
		t.Errorf("unauth: %d", w.Code)
	}
}

func TestPushAllowlistAndConflict(t *testing.T) {
	e := newEnv(t, Options{})
	ps, _ := push.New(context.Background(), e.st, "", nil)
	e.h = NewHandler(spa, e.st, Options{Now: func() time.Time { return e.now }, PairLimit: 100000, Push: ps}) // default allowlist
	tok1 := e.household("hh1", "devA")
	tok2 := e.household("hh2", "devB")
	k, _ := ecdh.P256().GenerateKey(rand.Reader)
	keys := map[string]string{
		"p256dh": base64.RawURLEncoding.EncodeToString(k.PublicKey().Bytes()),
		"auth":   base64.RawURLEncoding.EncodeToString(make([]byte, 16)),
	}
	sub := func(tok, ep string) int {
		return e.do("POST", "/api/push/subscribe", tok, map[string]any{"endpoint": ep, "keys": keys}).Code
	}
	for _, ep := range []string{"https://127.0.0.1/x", "https://evil.example/x", "https://fcm.googleapis.com.evil.example/x", "https://notfcm.googleapis.com/x"} {
		if c := sub(tok1, ep); c != 400 {
			t.Errorf("%s: %d", ep, c)
		}
	}
	ok := "https://updates.push.services.mozilla.com/wpush/v2/abc"
	if c := sub(tok1, ok); c != 204 {
		t.Fatalf("allowed: %d", c)
	}
	if c := sub(tok1, ok); c != 204 {
		t.Fatalf("re-subscribe: %d", c)
	}
	if c := sub(tok2, ok); c != 409 {
		t.Fatalf("other household: %d", c)
	}
}

func TestPushSkipsStaleInstance(t *testing.T) {
	f := newFakePush(t)
	e := newEnv(t, Options{})
	ps, _ := push.New(context.Background(), e.st, "", f.Client())
	e.h = NewHandler(spa, e.st, Options{Now: func() time.Time { return e.now }, PairLimit: 100000, Push: ps, PushHostOK: func(string) bool { return true }})
	tok := e.household("hh", "devA")
	e.subscribe(f, tok, "/a")
	feed := t0.UnixMilli()
	h := hl(feed, 0, "devA")
	e.push(tok,
		map[string]any{"table": "events", "id": "f1", "hlc": h, "device_id": "devA", "deleted": false,
			"cols": map[string]any{"type": "feeding", "started_at": feed, "data": map[string]any{}}},
		map[string]any{"table": "reminders", "id": "r1", "hlc": h, "device_id": "devA", "deleted": false,
			"cols": map[string]any{"kind": "feeding", "rule": map[string]any{"after_min": 180}, "enabled": true}})
	due := t0.Add(180 * time.Minute)
	ps.Tick(context.Background(), due.Add(20*time.Minute))
	if r := f.take(); len(r) != 0 {
		t.Fatalf("stale instance pushed: %d", len(r))
	}
	ps.Tick(context.Background(), due.Add(15*time.Minute)) // earlier tick cannot fire it either: still within 15 min
	if r := f.take(); len(r) != 1 {
		t.Fatalf("15 min late should still fire: %d", len(r))
	}
}
