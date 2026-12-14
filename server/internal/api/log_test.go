package api

import (
	"bytes"
	"encoding/json"
	"log/slog"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
)

func TestLogRequests(t *testing.T) {
	var buf bytes.Buffer
	prev := slog.Default()
	slog.SetDefault(slog.New(slog.NewJSONHandler(&buf, nil)))
	t.Cleanup(func() { slog.SetDefault(prev) })

	h := NewHandler(fstest.MapFS{"index.html": {Data: []byte("x")}}, nil, Options{})
	for _, path := range []string{"/api/health", "/api/secret-id-123?token=abc", "/app.js"} {
		h.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest("GET", path, nil))
	}

	lines := strings.Split(strings.TrimSpace(buf.String()), "\n")
	if len(lines) != 2 { // the static file logs at debug, below the default level
		t.Fatalf("want 2 lines, got %d: %s", len(lines), buf.String())
	}
	want := []struct {
		route  string
		status float64
	}{{"GET /api/health", 200}, {"/api/", 404}}
	for i, l := range lines {
		var m map[string]any
		if err := json.Unmarshal([]byte(l), &m); err != nil {
			t.Fatal(err)
		}
		if m["route"] != want[i].route || m["status"] != want[i].status || m["msg"] != "http" {
			t.Errorf("line %d = %s", i, l)
		}
	}
	if strings.Contains(buf.String(), "secret-id-123") || strings.Contains(buf.String(), "abc") {
		t.Errorf("raw path or query leaked: %s", buf.String())
	}
}
