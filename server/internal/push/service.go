package push

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"math"
	"net/http"
	"net/url"
	"time"

	"babylog/internal/store"
)

const defaultSubject = "https://github.com/AlanBar13/baby-log"

// maxLate: instances older than this are skipped silently (PLAN.md 8.1).
const maxLate = 15 * 60_000

// Service owns the VAPID key and sends pushes; Run drives the reminder scheduler.
type Service struct {
	st      *store.Store
	key     *ecdsa.PrivateKey
	subject string
	client  *http.Client
	now     func() time.Time
}

// New loads the VAPID key from the DB (creating it on first start). A nil client
// gets a 10 s timeout; tests inject one that trusts their fake push service.
func New(ctx context.Context, st *store.Store, subject string, client *http.Client) (*Service, error) {
	if subject == "" {
		subject = defaultSubject
	}
	if client == nil {
		client = &http.Client{Timeout: 10 * time.Second}
	}
	s := &Service{st: st, subject: subject, client: client, now: time.Now}
	v, err := st.GetSetting(ctx, "vapid_private")
	if errors.Is(err, sql.ErrNoRows) {
		if s.key, err = genKey(); err != nil {
			return nil, err
		}
		b, err := s.key.Bytes()
		if err != nil {
			return nil, err
		}
		return s, st.SetSetting(ctx, store.SetSettingParams{Key: "vapid_private", Value: enc(b)})
	}
	if err != nil {
		return nil, err
	}
	raw, err := B64(v)
	if err != nil {
		return nil, err
	}
	s.key, err = ecdsa.ParseRawPrivateKey(elliptic.P256(), raw)
	return s, err
}

// PublicKey is the VAPID public key (uncompressed point, base64url without padding).
func (s *Service) PublicKey() string {
	b, _ := s.key.PublicKey.Bytes()
	return enc(b)
}

// SafeErr drops the request URL from net/http errors: a push endpoint URL is a
// per-device capability and must not reach the logs.
func SafeErr(err error) error {
	if ue, ok := errors.AsType[*url.Error](err); ok {
		return fmt.Errorf("%s: %w", ue.Op, ue.Err)
	}
	return err
}

// Deliver sends payload to one subscription, deleting it if the push service says it is gone.
func (s *Service) Deliver(ctx context.Context, endpoint, p256dh, auth string, payload []byte) error {
	err := s.send(ctx, endpoint, p256dh, auth, payload)
	if errors.Is(err, ErrGone) {
		if derr := s.st.DeleteSubscription(ctx, endpoint); derr != nil {
			slog.Error("push: delete subscription", "err", derr)
		}
	}
	return err
}

// Run ticks every 30 s until ctx is cancelled.
func (s *Service) Run(ctx context.Context) {
	t := time.NewTicker(30 * time.Second)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			s.Tick(ctx, s.now())
		}
	}
}

// Tick fires every due reminder of every household that has live subscriptions.
func (s *Service) Tick(ctx context.Context, now time.Time) {
	hhs, err := s.st.SubscriptionHouseholds(ctx)
	if err != nil {
		slog.Error("push: households", "err", err)
		return
	}
	for _, hh := range hhs {
		func() {
			defer func() {
				if p := recover(); p != nil {
					slog.Error("push: tick panic", "household", hh, "panic", p)
				}
			}()
			if err := s.tickHousehold(ctx, hh, now.UnixMilli()); err != nil {
				slog.Error("push: tick", "household", hh, "err", err)
			}
		}()
	}
}

func (s *Service) tickHousehold(ctx context.Context, hh string, now int64) error {
	reminders, err := s.st.HouseholdReminders(ctx, hh)
	if err != nil {
		return err
	}
	var lastFeeding *int64
	if v, err := s.st.LastFeedingStart(ctx, hh); err == nil {
		lastFeeding = &v
	} else if !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	appts, err := s.st.AppointmentTimes(ctx, hh)
	if err != nil {
		return err
	}
	var vaccines []int64 // loaded lazily, only if an enabled vaccine reminder exists
	vaccinesLoaded := false
	var subs []store.HouseholdSubscriptionsRow // loaded lazily, only if something fires
	for _, r := range reminders {
		var c struct {
			Kind    string          `json:"kind"`
			Rule    json.RawMessage `json:"rule"`
			Enabled bool            `json:"enabled"`
		}
		if json.Unmarshal([]byte(r.Cols), &c) != nil || !c.Enabled {
			continue
		}
		if c.Kind == "vaccine" && !vaccinesLoaded {
			vaccinesLoaded = true
			if vaccines, err = s.st.VaccineDueTimes(ctx, hh); err != nil {
				slog.Error("push: vaccine times", "household", hh, "err", err)
				vaccinesLoaded = false // retry on next reminder; this one is skipped via empty list
			}
		}
		due := latestDue(c.Kind, c.Rule, now, lastFeeding, appts, vaccines)
		if due == nil {
			continue
		}
		fired := int64(math.MinInt64)
		if v, err := s.st.FiredAt(ctx, r.ID); err == nil {
			fired = v
		} else if !errors.Is(err, sql.ErrNoRows) {
			return err
		}
		if *due <= fired || now-*due > maxLate {
			continue
		}
		if subs == nil {
			if subs, err = s.st.HouseholdSubscriptions(ctx, hh); err != nil {
				return err
			}
		}
		payload, _ := json.Marshal(map[string]string{"kind": c.Kind, "id": r.ID})
		settled := len(subs) == 0 // retry next tick only if every send failed transiently
		failed := 0
		for _, sub := range subs {
			err := s.Deliver(ctx, sub.Endpoint, sub.P256dh, sub.Auth, payload)
			if err == nil || errors.Is(err, ErrGone) {
				settled = true
			}
			if err != nil {
				failed++
				slog.Warn("push: send", "err", SafeErr(err))
			}
		}
		slog.Info("push: fired", "kind", c.Kind, "subs", len(subs), "failed", failed, "settled", settled)
		if !settled {
			continue
		}
		if err := s.st.SetFiredAt(ctx, store.SetFiredAtParams{ReminderID: r.ID, HouseholdID: hh, FiredAt: *due}); err != nil {
			return err
		}
	}
	return nil
}
