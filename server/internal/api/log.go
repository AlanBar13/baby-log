package api

import (
	"log/slog"
	"net/http"
	"strings"
	"time"
)

// recorder captures the status and size of a response. Unwrap keeps
// http.ResponseController working, Flush keeps SSE streaming.
type recorder struct {
	http.ResponseWriter
	status int
	bytes  int
}

func (r *recorder) WriteHeader(code int) {
	if r.status == 0 {
		r.status = code
	}
	r.ResponseWriter.WriteHeader(code)
}

func (r *recorder) Write(b []byte) (int, error) {
	if r.status == 0 {
		r.status = http.StatusOK
	}
	n, err := r.ResponseWriter.Write(b)
	r.bytes += n
	return n, err
}

func (r *recorder) Flush() {
	if f, ok := r.ResponseWriter.(http.Flusher); ok {
		f.Flush()
	}
}

func (r *recorder) Unwrap() http.ResponseWriter { return r.ResponseWriter }

// logRequests logs one line per request. It logs the route pattern, never the
// raw path, query, body, IP or token, so no ids or health data reach the logs.
// API calls log at info (5xx at error); static SPA files only at debug.
func logRequests(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		rec := &recorder{ResponseWriter: w}
		next.ServeHTTP(rec, r)
		if rec.status == 0 {
			rec.status = http.StatusOK
		}
		level := slog.LevelInfo
		switch {
		case rec.status >= 500:
			level = slog.LevelError
		case !strings.HasPrefix(r.URL.Path, "/api/"):
			level = slog.LevelDebug
		}
		route := r.Pattern // set by ServeMux on this same request
		if route == "" {
			route = r.Method + " (unmatched)"
		}
		slog.Log(r.Context(), level, "http",
			"route", route,
			"status", rec.status,
			"dur_ms", time.Since(start).Milliseconds(),
			"bytes", rec.bytes,
		)
	})
}
