package hlc

import (
	"encoding/json"
	"os"
	"testing"
)

type st struct {
	Ms      int64 `json:"ms"`
	Counter int   `json:"counter"`
}

func TestVectors(t *testing.T) {
	raw, err := os.ReadFile("../../../packages/schema/hlc-vectors.json")
	if err != nil {
		t.Fatal(err)
	}
	var v struct {
		Format []struct {
			Ms       int64  `json:"ms"`
			Counter  int    `json:"counter"`
			DeviceID string `json:"deviceId"`
			Expect   string `json:"expect"`
		} `json:"format"`
		Now []struct {
			State    st     `json:"state"`
			NowMs    int64  `json:"nowMs"`
			DeviceID string `json:"deviceId"`
			Expect   struct {
				Hlc   string `json:"hlc"`
				State st     `json:"state"`
			} `json:"expect"`
		} `json:"now"`
		Receive []struct {
			State  st     `json:"state"`
			Remote string `json:"remote"`
			NowMs  int64  `json:"nowMs"`
			Expect st     `json:"expect"`
		} `json:"receive"`
		Compare []struct {
			A, B   string
			Expect int `json:"expect"`
		} `json:"compare"`
	}
	if err := json.Unmarshal(raw, &v); err != nil {
		t.Fatal(err)
	}
	if len(v.Format) == 0 || len(v.Now) == 0 || len(v.Receive) == 0 || len(v.Compare) == 0 {
		t.Fatal("empty vector group")
	}
	for i, c := range v.Format {
		h := Format(c.Ms, c.Counter, c.DeviceID)
		if h != c.Expect {
			t.Errorf("format[%d] %q != %q", i, h, c.Expect)
		}
		p, err := Parse(h)
		if err != nil || p.Ms != c.Ms || p.Counter != c.Counter || p.DeviceID != c.DeviceID {
			t.Errorf("parse[%d] %+v %v", i, p, err)
		}
	}
	for i, c := range v.Now {
		h, s := Now(State{c.State.Ms, c.State.Counter}, c.NowMs, c.DeviceID)
		if h != c.Expect.Hlc || s != (State{c.Expect.State.Ms, c.Expect.State.Counter}) {
			t.Errorf("now[%d] %q %+v", i, h, s)
		}
	}
	for i, c := range v.Receive {
		s, err := Receive(State{c.State.Ms, c.State.Counter}, c.Remote, c.NowMs)
		if err != nil || s != (State{c.Expect.Ms, c.Expect.Counter}) {
			t.Errorf("receive[%d] %+v %v", i, s, err)
		}
	}
	for i, c := range v.Compare {
		if got := Compare(c.A, c.B); got != c.Expect {
			t.Errorf("compare[%d] %d", i, got)
		}
	}
}

func TestParseInvalid(t *testing.T) {
	for _, h := range []string{"", "x", "123-0000-d", "1700000000000-00G0-d", "1700000000000-0000-"} {
		if _, err := Parse(h); err == nil {
			t.Errorf("%q should fail", h)
		}
	}
}
