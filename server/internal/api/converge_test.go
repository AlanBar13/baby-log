package api

import (
	"encoding/json"
	"fmt"
	"math/rand"
	"testing"

	"babylog/internal/hlc"
)

type crow struct {
	hlc, dev string
	deleted  bool
	cols     string
}

type simClient struct {
	dev, tok string
	offset   int64 // wall-clock skew, +-1h
	clock    hlc.State
	rows     map[string]crow
	dirty    map[string]bool
	cursor   int64
}

type simWorld struct {
	e    *env
	rng  *rand.Rand
	step int64 // fake wall time advances 1s per operation
	ids  []string
}

func (w *simWorld) nowMs(c *simClient) int64 { return t0.UnixMilli() + c.offset + w.step*1000 }

func (w *simWorld) write(c *simClient) {
	w.step++
	id := w.ids[w.rng.Intn(len(w.ids))]
	var h string
	h, c.clock = hlc.Now(c.clock, w.nowMs(c), c.dev)
	c.rows[id] = crow{h, c.dev, w.rng.Intn(5) == 0, fmt.Sprintf(`{"type":"t","data":{"v":%d}}`, w.rng.Intn(1000))}
	c.dirty[id] = true
}

// sync pushes dirty rows then pulls everything new; returns whether anything moved.
func (w *simWorld) sync(t *testing.T, c *simClient, pullFirst bool) bool {
	moved := false
	pull := func() {
		for {
			p := w.e.pull(c.tok, c.cursor, 1+w.rng.Intn(4))
			for _, r := range p.Rows {
				local, ok := c.rows[r.ID]
				if !ok || r.HLC > local.hlc {
					c.rows[r.ID] = crow{r.HLC, r.DeviceID, r.Deleted, string(r.Cols)}
					delete(c.dirty, r.ID)
					moved = true
				}
				var err error
				if c.clock, err = hlc.Receive(c.clock, r.HLC, w.nowMs(c)); err != nil {
					t.Fatal(err)
				}
			}
			c.cursor = p.Next
			if !p.HasMore {
				return
			}
		}
	}
	push := func() {
		var changes []map[string]any
		sent := map[string]string{}
		for id := range c.dirty {
			r := c.rows[id]
			sent[id] = r.hlc
			changes = append(changes, map[string]any{"table": "events", "id": id, "hlc": r.hlc,
				"device_id": r.dev, "deleted": r.deleted, "cols": json.RawMessage(r.cols)})
		}
		if len(changes) == 0 {
			return
		}
		res := w.e.push(c.tok, changes...)
		if res.Accepted != len(changes) || len(res.Rejected) != 0 {
			t.Fatalf("push result %+v", res)
		}
		for id, h := range sent {
			if c.rows[id].hlc == h {
				delete(c.dirty, id)
			}
		}
		moved = true
	}
	if pullFirst {
		pull()
		push()
	} else {
		push()
		pull()
	}
	return moved
}

func runConvergence(t *testing.T, seed int64) {
	rng := rand.New(rand.NewSource(seed))
	w := &simWorld{e: newEnv(t, Options{}), rng: rng}
	defer func() { _ = w.e.st.Close() }()
	for i := 0; i < 2+rng.Intn(4); i++ {
		w.ids = append(w.ids, fmt.Sprintf("id%d", i))
	}
	n := 3 + rng.Intn(3)
	clients := make([]*simClient, n)
	for i := range clients {
		c := &simClient{dev: fmt.Sprintf("dev%d", i), offset: rng.Int63n(2*3600*1000+1) - 3600*1000,
			rows: map[string]crow{}, dirty: map[string]bool{}}
		if i == 0 {
			c.tok = w.e.household("hh", c.dev)
		} else {
			c.tok = w.e.join(clients[0].tok, c.dev)
		}
		clients[i] = c
	}
	for _, c := range clients { // offline writes
		for k := rng.Intn(8); k > 0; k-- {
			w.write(c)
		}
	}
	for round := 0; ; round++ {
		if round > 30 {
			t.Fatalf("seed %d: no convergence after 30 rounds", seed)
		}
		active := false
		rng.Shuffle(n, func(i, j int) { clients[i], clients[j] = clients[j], clients[i] })
		for _, c := range clients {
			if round < 3 && rng.Intn(2) == 0 { // keep writing while others sync
				w.write(c)
				active = true
			}
			if w.sync(t, c, rng.Intn(2) == 0) {
				active = true
			}
		}
		if !active {
			break
		}
	}
	srv := map[string]crow{}
	for _, r := range w.e.pull(clients[0].tok, 0, 1000).Rows {
		srv[r.ID] = crow{r.HLC, r.DeviceID, r.Deleted, string(r.Cols)}
	}
	for _, c := range clients {
		if len(c.rows) != len(srv) {
			t.Fatalf("seed %d: %s has %d rows, server %d", seed, c.dev, len(c.rows), len(srv))
		}
		for id, want := range srv {
			if got := c.rows[id]; got != want {
				t.Fatalf("seed %d: %s row %s = %+v, server %+v", seed, c.dev, id, got, want)
			}
		}
	}
}

// TestConvergence is the PLAN section 5 property test: 3-5 skewed-clock clients
// write offline, then push/pull against the real handler in random order.
func TestConvergence(t *testing.T) {
	seeds := int64(250)
	if testing.Short() {
		seeds = 30
	}
	for seed := int64(1); seed <= seeds; seed++ {
		runConvergence(t, seed)
	}
}
