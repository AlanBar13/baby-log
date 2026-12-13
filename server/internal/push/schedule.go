package push

import "encoding/json"

// latestDue returns the most recent instance <= now of a reminder (PLAN.md 8.1), or nil.
// Rules that fail validation yield nil. Times are Unix ms.
func latestDue(kind string, rule json.RawMessage, now int64, lastFeeding *int64, appointments, vaccines []int64) *int64 {
	var r struct {
		AfterMin  *int64 `json:"after_min"`
		EveryMin  *int64 `json:"every_min"`
		StartAt   *int64 `json:"start_at"`
		Until     *int64 `json:"until"`
		BeforeMin *int64 `json:"before_min"`
	}
	if json.Unmarshal(rule, &r) != nil {
		return nil
	}
	const minMs, maxMs = 60_000, 100_000_000_000_000 // timestamps outside 0..1e14 are garbage; keeps all math far from overflow
	ok := func(t int64) bool { return t >= 0 && t <= maxMs }
	var best *int64
	take := func(t int64) {
		if t <= now && (best == nil || t > *best) {
			best = &t
		}
	}
	targets := appointments
	if kind == "vaccine" {
		targets = vaccines
	}
	switch kind {
	case "feeding":
		if r.AfterMin != nil && *r.AfterMin >= 15 && *r.AfterMin <= 1440 && lastFeeding != nil && ok(*lastFeeding) {
			take(*lastFeeding + *r.AfterMin*minMs)
		}
	case "medication":
		if r.EveryMin == nil || *r.EveryMin < 15 || *r.EveryMin > 525600 || r.StartAt == nil || !ok(*r.StartAt) || now < *r.StartAt {
			return nil
		}
		end := now
		if r.Until != nil {
			if !ok(*r.Until) {
				return nil
			}
			end = min(now, *r.Until)
		}
		if end >= *r.StartAt {
			step := *r.EveryMin * minMs
			take(*r.StartAt + (end-*r.StartAt)/step*step)
		}
	case "appointment", "vaccine":
		if r.BeforeMin != nil && *r.BeforeMin >= 0 && *r.BeforeMin <= 10080 {
			for _, a := range targets {
				if a > now && ok(a) {
					take(a - *r.BeforeMin*minMs)
				}
			}
		}
	}
	return best
}
