package api

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"net/netip"
	"sync"
	"time"
)

func writeObj(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}

func writeErr(w http.ResponseWriter, code int, msg string) {
	writeObj(w, code, map[string]string{"error": msg})
}

// readJSON decodes a size-limited JSON body; it writes the error response and returns false on failure.
func readJSON(w http.ResponseWriter, r *http.Request, limit int64, v any) bool {
	r.Body = http.MaxBytesReader(w, r.Body, limit)
	dec := json.NewDecoder(r.Body)
	err := dec.Decode(v)
	if err == nil { // reject trailing data after the first value
		if err = dec.Decode(&struct{}{}); errors.Is(err, io.EOF) {
			return true
		} else if err == nil {
			err = errors.New("trailing data")
		}
	}
	if _, big := err.(*http.MaxBytesError); big {
		writeErr(w, http.StatusRequestEntityTooLarge, "too_large")
	} else {
		writeErr(w, http.StatusBadRequest, "bad_request")
	}
	return false
}

func hashToken(t string) string {
	h := sha256.Sum256([]byte(t))
	return hex.EncodeToString(h[:])
}

func newToken() (string, error) {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(b), nil
}

func clientIP(r *http.Request) string {
	// ponytail: behind Docker or a reverse proxy every request may share one IP (and
	// X-Forwarded-For is not trusted here); revisit with trusted-proxy config in Phase 6.
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	if a, err := netip.ParseAddr(host); err == nil && a.Is6() && !a.Is4In6() {
		if p, err := a.Prefix(64); err == nil { // IPv6: one bucket per /64
			return p.String()
		}
	}
	return host
}

const maxLimiterKeys = 10000

// limiter is an in-memory token bucket per key.
type limiter struct {
	mu        sync.Mutex
	m         map[string]*bucket
	perMin    float64
	now       func() time.Time
	lastSweep time.Time
}

type bucket struct {
	tokens float64
	at     time.Time
}

func newLimiter(perMin int, now func() time.Time) *limiter {
	return &limiter{m: map[string]*bucket{}, perMin: float64(perMin), now: now}
}

func (l *limiter) allow(key string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	t := l.now()
	if t.Sub(l.lastSweep) > time.Minute { // idle for a minute = full bucket = forgettable
		for k, b := range l.m {
			if t.Sub(b.at) > time.Minute {
				delete(l.m, k)
			}
		}
		l.lastSweep = t
	}
	b, ok := l.m[key]
	if !ok {
		if len(l.m) >= maxLimiterKeys { // bound memory under many-IP floods
			for k, o := range l.m {
				if t.Sub(o.at) > time.Minute {
					delete(l.m, k)
				}
			}
			if len(l.m) >= maxLimiterKeys {
				l.m = map[string]*bucket{} // still full: reset
			}
		}
		b = &bucket{tokens: l.perMin, at: t}
		l.m[key] = b
	}
	b.tokens = min(l.perMin, b.tokens+t.Sub(b.at).Minutes()*l.perMin)
	b.at = t
	if b.tokens < 1 {
		return false
	}
	b.tokens--
	return true
}

// broker fans out "household changed" notifications to SSE subscribers.
type broker struct {
	mu   sync.Mutex
	subs map[string]map[*sub]struct{}
}

type sub struct {
	ch     chan int64
	dev    string
	closed chan struct{} // closed when the device is revoked
}

func newBroker() *broker { return &broker{subs: map[string]map[*sub]struct{}{}} }

func (b *broker) subscribe(hh, dev string) (*sub, func()) {
	s := &sub{ch: make(chan int64, 1), dev: dev, closed: make(chan struct{})}
	b.mu.Lock()
	if b.subs[hh] == nil {
		b.subs[hh] = map[*sub]struct{}{}
	}
	b.subs[hh][s] = struct{}{}
	b.mu.Unlock()
	return s, func() {
		b.mu.Lock()
		delete(b.subs[hh], s)
		if len(b.subs[hh]) == 0 {
			delete(b.subs, hh)
		}
		b.mu.Unlock()
	}
}

// kick ends every open stream of a device (called on revoke).
func (b *broker) kick(hh, dev string) {
	b.mu.Lock()
	defer b.mu.Unlock()
	for s := range b.subs[hh] {
		if s.dev == dev {
			select {
			case <-s.closed:
			default:
				close(s.closed)
			}
		}
	}
}

// publish never blocks; a slow subscriber just gets the latest seq (clients pull anyway).
func (b *broker) publish(hh string, seq int64) {
	b.mu.Lock()
	defer b.mu.Unlock()
	for s := range b.subs[hh] {
		select {
		case s.ch <- seq:
		default:
			select {
			case <-s.ch:
			default:
			}
			select {
			case s.ch <- seq:
			default:
			}
		}
	}
}
