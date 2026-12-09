// Package hlc is the Go port of packages/schema/src/hlc.ts (Hybrid Logical Clock).
// Format: <ms 13 digits>-<counter 4 hex>-<device_id>; comparable as a plain string.
package hlc

import (
	"fmt"
	"regexp"
	"strconv"
)

const maxCounter = 0xffff

var re = regexp.MustCompile(`^(\d{13})-([0-9a-f]{4})-(.+)$`)

// State is the local clock state: last physical ms and logical counter.
type State struct {
	Ms      int64
	Counter int
}

// Parsed is a decoded HLC string.
type Parsed struct {
	Ms       int64
	Counter  int
	DeviceID string
}

func Format(ms int64, counter int, deviceID string) string {
	return fmt.Sprintf("%013d-%04x-%s", ms, counter, deviceID)
}

func Parse(h string) (Parsed, error) {
	m := re.FindStringSubmatch(h)
	if m == nil {
		return Parsed{}, fmt.Errorf("invalid HLC: %q", h)
	}
	ms, _ := strconv.ParseInt(m[1], 10, 64)
	c, _ := strconv.ParseInt(m[2], 16, 32)
	return Parsed{Ms: ms, Counter: int(c), DeviceID: m[3]}, nil
}

func Compare(a, b string) int {
	switch {
	case a < b:
		return -1
	case a > b:
		return 1
	}
	return 0
}

func norm(ms int64, counter int) State {
	if counter > maxCounter {
		return State{ms + 1, 0}
	}
	return State{ms, counter}
}

// Now ticks the clock for a local write.
func Now(s State, nowMs int64, deviceID string) (string, State) {
	ms := max(s.Ms, nowMs)
	c := 0
	if ms == s.Ms {
		c = s.Counter + 1
	}
	n := norm(ms, c)
	return Format(n.Ms, n.Counter, deviceID), n
}

// Receive merges a remote HLC into the local state.
func Receive(s State, remote string, nowMs int64) (State, error) {
	r, err := Parse(remote)
	if err != nil {
		return s, err
	}
	ms := max(s.Ms, r.Ms, nowMs)
	c := 0
	l, rm := ms == s.Ms, ms == r.Ms
	switch {
	case l && rm:
		c = max(s.Counter, r.Counter) + 1
	case l:
		c = s.Counter + 1
	case rm:
		c = r.Counter + 1
	}
	return norm(ms, c), nil
}
