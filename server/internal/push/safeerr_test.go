package push

import (
	"errors"
	"net/url"
	"strings"
	"testing"
)

func TestSafeErrDropsEndpoint(t *testing.T) {
	err := &url.Error{Op: "Post", URL: "https://fcm.googleapis.com/fcm/send/SECRET", Err: errors.New("timeout")}
	if got := SafeErr(err).Error(); strings.Contains(got, "SECRET") || got != "Post: timeout" {
		t.Fatalf("got %q", got)
	}
	if plain := errors.New("x"); SafeErr(plain) != plain {
		t.Fatal("non-url errors pass through")
	}
}
