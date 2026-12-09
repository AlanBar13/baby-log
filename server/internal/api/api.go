// Package api builds the HTTP handler: JSON API plus the embedded SPA.
package api

import (
	"io/fs"
	"mime"
	"net/http"
	"path"
	"strings"
)

func init() {
	// Windows registry may not know this type.
	_ = mime.AddExtensionType(".webmanifest", "application/manifest+json")
}

// NewHandler serves /api/* and falls back to the SPA in spa (rooted at index.html).
func NewHandler(spa fs.FS) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, http.StatusOK, `{"status":"ok"}`)
	})
	mux.HandleFunc("/api/", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, http.StatusNotFound, `{"error":"not found"}`)
	})
	mux.Handle("/", spaHandler(spa))

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "no-referrer")
		mux.ServeHTTP(w, r)
	})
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
