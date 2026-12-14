// Package api builds the HTTP handler: JSON API plus the embedded SPA.
package api

import (
	"database/sql"
	"errors"
	"io/fs"
	"mime"
	"net/http"
	"path"
	"strings"
	"time"

	"babylog/internal/push"
	"babylog/internal/store"
)

func init() {
	// Windows registry may not know this type.
	_ = mime.AddExtensionType(".webmanifest", "application/manifest+json")
}

// Options configures the API. Zero values get production defaults.
type Options struct {
	SetupToken string                 // BABYLOG_SETUP_TOKEN; empty = open household creation
	Now        func() time.Time       // injectable clock
	PairLimit  int                    // pairing requests per minute per IP (default 10)
	PingEvery  time.Duration          // SSE keep-alive interval (default 25s)
	Push       *push.Service          // Web Push; nil disables /api/push/*
	PushHostOK func(host string) bool // test hook replacing the push-service allowlist
}

type server struct {
	st     *store.Store
	opt    Options
	broker *broker
}

func (s *server) nowMs() int64 { return s.opt.Now().UnixMilli() }

// auth resolves the Bearer token to a device and touches last_seen_at (at most once a minute).
func (s *server) auth(h func(http.ResponseWriter, *http.Request, device)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		tok, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
		if !ok || tok == "" {
			writeErr(w, http.StatusUnauthorized, "unauthorized")
			return
		}
		d, err := s.st.DeviceByTokenHash(r.Context(), hashToken(tok))
		if errors.Is(err, sql.ErrNoRows) || (err == nil && d.Revoked != 0) {
			writeErr(w, http.StatusUnauthorized, "unauthorized")
			return
		}
		if err != nil {
			writeErr(w, http.StatusInternalServerError, "internal")
			return
		}
		if now := s.nowMs(); now-d.LastSeenAt >= 60_000 {
			_ = s.st.TouchDevice(r.Context(), store.TouchDeviceParams{LastSeenAt: now, ID: d.ID})
		}
		h(w, r, device{ID: d.ID, HouseholdID: d.HouseholdID})
	}
}

// NewHandler serves /api/* and falls back to the SPA in spa (rooted at index.html).
// With a nil store only health and the SPA are served.
func NewHandler(spa fs.FS, st *store.Store, opt Options) http.Handler {
	if opt.Now == nil {
		opt.Now = time.Now
	}
	if opt.PairLimit == 0 {
		opt.PairLimit = 10
	}
	if opt.PingEvery == 0 {
		opt.PingEvery = 25 * time.Second
	}
	s := &server{st: st, opt: opt, broker: newBroker()}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, http.StatusOK, `{"status":"ok"}`)
	})
	if st != nil {
		rl := newLimiter(opt.PairLimit, opt.Now)
		limited := func(h http.HandlerFunc) http.HandlerFunc {
			return func(w http.ResponseWriter, r *http.Request) {
				if !rl.allow(clientIP(r)) {
					writeErr(w, http.StatusTooManyRequests, "rate_limited")
					return
				}
				h(w, r)
			}
		}
		mux.HandleFunc("POST /api/pair/household", limited(s.pairHousehold))
		mux.HandleFunc("POST /api/pair/invite", limited(s.auth(s.pairInvite)))
		mux.HandleFunc("POST /api/pair/redeem", limited(s.pairRedeem))
		mux.HandleFunc("GET /api/pair/devices", s.auth(s.listDevices))
		mux.HandleFunc("POST /api/pair/devices/{id}/revoke", s.auth(s.revokeDevice))
		mux.HandleFunc("POST /api/sync/push", s.auth(s.push))
		mux.HandleFunc("GET /api/sync/pull", s.auth(s.pull))
		mux.HandleFunc("GET /api/sync/stream", s.auth(s.stream))
		if opt.Push != nil {
			mux.HandleFunc("GET /api/push/key", s.pushKey)
			mux.HandleFunc("POST /api/push/subscribe", s.auth(s.pushSubscribe))
			mux.HandleFunc("POST /api/push/unsubscribe", s.auth(s.pushUnsubscribe))
			mux.HandleFunc("POST /api/push/test", s.auth(s.pushTest))
		}
	}
	mux.HandleFunc("/api/", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, http.StatusNotFound, `{"error":"not found"}`)
	})
	mux.Handle("/", spaHandler(spa))

	return logRequests(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "no-referrer")
		mux.ServeHTTP(w, r)
	}))
}

func writeJSON(w http.ResponseWriter, code int, body string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	_, _ = w.Write([]byte(body))
}

func spaHandler(spa fs.FS) http.Handler {
	files := http.FileServerFS(spa)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if _, err := fs.Stat(spa, "index.html"); err != nil {
			http.Error(w, "web build missing: run make build", http.StatusServiceUnavailable)
			return
		}
		name := strings.TrimPrefix(r.URL.Path, "/")
		if st, err := fs.Stat(spa, name); name == "" || err != nil || st.IsDir() {
			if err != nil && (strings.HasPrefix(name, "_app/") || path.Ext(name) != "") {
				http.NotFound(w, r)
				return
			}
			// SPA navigation: serve index.html directly (FileServer would redirect it).
			w.Header().Set("Cache-Control", "no-cache")
			http.ServeFileFS(w, r, spa, "index.html")
			return
		}
		if strings.HasPrefix(name, "_app/immutable/") {
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		} else {
			w.Header().Set("Cache-Control", "no-cache")
		}
		files.ServeHTTP(w, r)
	})
}
