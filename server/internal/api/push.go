package api

import (
	"crypto/ecdh"
	"log/slog"
	"net/http"
	"net/url"
	"strings"

	"babylog/internal/push"
	"babylog/internal/store"
)

const maxEndpoint = 2048

// pushHosts are the known push services (exact or subdomain match): SSRF guard.
var pushHosts = []string{"fcm.googleapis.com", "push.services.mozilla.com", "notify.windows.com", "push.apple.com"}

func allowedPushHost(host string) bool {
	for _, h := range pushHosts {
		if host == h || strings.HasSuffix(host, "."+h) {
			return true
		}
	}
	return false
}

func (s *server) pushKey(w http.ResponseWriter, _ *http.Request) {
	writeObj(w, http.StatusOK, map[string]string{"key": s.opt.Push.PublicKey()})
}

func (s *server) pushSubscribe(w http.ResponseWriter, r *http.Request, d device) {
	var req struct {
		Endpoint string `json:"endpoint"`
		Keys     struct {
			P256dh string `json:"p256dh"`
			Auth   string `json:"auth"`
		} `json:"keys"`
	}
	if !readJSON(w, r, 16<<10, &req) {
		return
	}
	u, err := url.Parse(req.Endpoint)
	p, perr := push.B64(req.Keys.P256dh)
	a, aerr := push.B64(req.Keys.Auth)
	if err != nil || u.Scheme != "https" || u.Hostname() == "" || !s.pushHostOK(u.Hostname()) || len(req.Endpoint) > maxEndpoint ||
		perr != nil || aerr != nil || len(a) != 16 {
		writeErr(w, http.StatusBadRequest, "bad_request")
		return
	}
	if _, err := ecdh.P256().NewPublicKey(p); err != nil { // also checks length 65
		writeErr(w, http.StatusBadRequest, "bad_request")
		return
	}
	n, err := s.st.UpsertSubscription(r.Context(), store.UpsertSubscriptionParams{
		Endpoint: req.Endpoint, HouseholdID: d.HouseholdID, DeviceID: d.ID,
		P256dh: req.Keys.P256dh, Auth: req.Keys.Auth, CreatedAt: s.nowMs(),
	})
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "internal")
		return
	}
	if n == 0 { // endpoint belongs to another household
		writeErr(w, http.StatusConflict, "conflict")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *server) pushUnsubscribe(w http.ResponseWriter, r *http.Request, d device) {
	var req struct {
		Endpoint string `json:"endpoint"`
	}
	if !readJSON(w, r, 16<<10, &req) {
		return
	}
	if err := s.st.DeleteHouseholdSubscription(r.Context(), store.DeleteHouseholdSubscriptionParams{Endpoint: req.Endpoint, HouseholdID: d.HouseholdID}); err != nil {
		writeErr(w, http.StatusInternalServerError, "internal")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// pushTest sends {"kind":"test"} to the caller's own subscriptions. Delivery
// failures are not reported (the contract answers 204); they show up in the logs.
func (s *server) pushTest(w http.ResponseWriter, r *http.Request, d device) {
	subs, err := s.st.DeviceSubscriptions(r.Context(), d.ID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "internal")
		return
	}
	for _, sub := range subs {
		if err := s.opt.Push.Deliver(r.Context(), sub.Endpoint, sub.P256dh, sub.Auth, []byte(`{"kind":"test"}`)); err != nil {
			slog.Warn("push test", "err", push.SafeErr(err))
		}
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *server) pushHostOK(host string) bool {
	if s.opt.PushHostOK != nil { // tests only
		return s.opt.PushHostOK(host)
	}
	return allowedPushHost(host)
}
