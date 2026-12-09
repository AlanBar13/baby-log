package api

import (
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
)

var spa = fstest.MapFS{
	"index.html":           {Data: []byte("<html>app</html>")},
	"_app/immutable/a.js":  {Data: []byte("x")},
	"manifest.webmanifest": {Data: []byte("{}")},
}

func get(fsys fstest.MapFS, path string) *httptest.ResponseRecorder {
	w := httptest.NewRecorder()
	NewHandler(fsys, nil, Options{}).ServeHTTP(w, httptest.NewRequest("GET", path, nil))
	return w
}

func TestHealth(t *testing.T) {
	w := get(spa, "/api/health")
	if w.Code != 200 || strings.TrimSpace(w.Body.String()) != `{"status":"ok"}` || w.Header().Get("Content-Type") != "application/json" {
		t.Fatalf("got %d %q %q", w.Code, w.Body, w.Header().Get("Content-Type"))
	}
	if w.Header().Get("X-Content-Type-Options") != "nosniff" || w.Header().Get("Referrer-Policy") != "no-referrer" {
		t.Fatal("missing security headers")
	}
}

func TestAPINotFound(t *testing.T) {
	w := get(spa, "/api/nope")
	if w.Code != 404 || strings.Contains(w.Body.String(), "<html") || w.Header().Get("Content-Type") != "application/json" {
		t.Fatalf("got %d %q", w.Code, w.Body)
	}
}

func TestSPAFallback(t *testing.T) {
	for _, p := range []string{"/", "/ajustes"} {
		w := get(spa, p)
		if w.Code != 200 || w.Body.String() != "<html>app</html>" || w.Header().Get("Cache-Control") != "no-cache" {
			t.Fatalf("%s: got %d %q", p, w.Code, w.Body)
		}
	}
}

func TestMissingAssets404(t *testing.T) {
	for _, p := range []string{"/_app/immutable/missing.js", "/missing.png"} {
		if w := get(spa, p); w.Code != 404 || strings.Contains(w.Body.String(), "<html") {
			t.Fatalf("%s: got %d %q", p, w.Code, w.Body)
		}
	}
	if w := get(spa, "/ajustes/perfil"); w.Code != 200 || w.Body.String() != "<html>app</html>" {
		t.Fatalf("got %d %q", w.Code, w.Body)
	}
}

func TestCacheHeaders(t *testing.T) {
	if got := get(spa, "/_app/immutable/a.js").Header().Get("Cache-Control"); got != "public, max-age=31536000, immutable" {
		t.Fatalf("immutable: %q", got)
	}
	w := get(spa, "/manifest.webmanifest")
	if w.Header().Get("Cache-Control") != "no-cache" || !strings.HasPrefix(w.Header().Get("Content-Type"), "application/manifest+json") {
		t.Fatalf("manifest: %v", w.Header())
	}
}

func TestMissingBuild(t *testing.T) {
	w := get(fstest.MapFS{}, "/")
	if w.Code != 503 || !strings.Contains(w.Body.String(), "run make build") {
		t.Fatalf("got %d %q", w.Code, w.Body)
	}
}
