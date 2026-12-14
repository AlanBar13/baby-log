package push

import (
	"crypto/ecdh"
	"crypto/ecdsa"
	"crypto/rand"
	"crypto/sha256"
	"encoding/asn1"
	"encoding/json"
	"math/big"
	"os"
	"strings"
	"testing"
	"time"
)

func TestLatestDueVectors(t *testing.T) {
	raw, err := os.ReadFile("../../../packages/schema/reminder-vectors.json")
	if err != nil {
		t.Fatal(err)
	}
	var v struct {
		Cases []struct {
			Name         string          `json:"name"`
			Kind         string          `json:"kind"`
			Rule         json.RawMessage `json:"rule"`
			Now          int64           `json:"now"`
			LastFeeding  *int64          `json:"last_feeding"`
			Appointments []int64         `json:"appointments"`
			Vaccines     []int64         `json:"vaccines"`
			Latest       *int64          `json:"latest"`
		} `json:"cases"`
	}
	if err := json.Unmarshal(raw, &v); err != nil {
		t.Fatal(err)
	}
	if len(v.Cases) == 0 {
		t.Fatal("no cases")
	}
	for _, c := range v.Cases {
		t.Run(c.Name, func(t *testing.T) {
			got := latestDue(c.Kind, c.Rule, c.Now, c.LastFeeding, c.Appointments, c.Vaccines)
			if (got == nil) != (c.Latest == nil) || (got != nil && *got != *c.Latest) {
				t.Fatalf("got %v want %v", got, c.Latest)
			}
		})
	}
}

func TestEncryptRoundTrip(t *testing.T) {
	ua, _ := ecdh.P256().GenerateKey(rand.Reader)
	auth := make([]byte, 16)
	_, _ = rand.Read(auth)
	msg := []byte(`{"kind":"feeding","id":"r1"}`)
	body, err := Encrypt(msg, ua.PublicKey().Bytes(), auth)
	if err != nil {
		t.Fatal(err)
	}
	got, err := Decrypt(body, ua, auth)
	if err != nil || string(got) != string(msg) {
		t.Fatalf("got %q, %v", got, err)
	}
	if _, err := Decrypt(body, ua, make([]byte, 16)); err == nil {
		t.Fatal("wrong auth secret must fail")
	}
}

func TestVapidJWT(t *testing.T) {
	k, _ := genKey()
	now := time.Unix(1_700_000_000, 0)
	jwt, err := vapidJWT(k, "https://push.example.com/send/abc", "https://example.com", now)
	if err != nil {
		t.Fatal(err)
	}
	p := strings.Split(jwt, ".")
	if len(p) != 3 {
		t.Fatal("not a JWT")
	}
	sig, _ := B64(p[2])
	if len(sig) != 64 {
		t.Fatalf("sig len %d", len(sig))
	}
	der, _ := asn1.Marshal(struct{ R, S *big.Int }{new(big.Int).SetBytes(sig[:32]), new(big.Int).SetBytes(sig[32:])})
	h := sha256.Sum256([]byte(p[0] + "." + p[1]))
	if !ecdsa.VerifyASN1(&k.PublicKey, h[:], der) {
		t.Fatal("bad signature")
	}
	cl, _ := B64(p[1])
	var c struct {
		Aud, Sub string
		Exp      int64
	}
	_ = json.Unmarshal(cl, &c)
	if c.Aud != "https://push.example.com" || c.Sub != "https://example.com" || c.Exp != now.Add(12*time.Hour).Unix() {
		t.Fatalf("claims %+v", c)
	}
}

func TestLatestDueRejectsHugeValues(t *testing.T) {
	big := int64(1) << 59
	for _, c := range []struct {
		kind, rule string
		last       *int64
		appts      []int64
	}{
		{"medication", `{"every_min":576460752303423488,"start_at":0,"until":null}`, nil, nil},
		{"medication", `{"every_min":480,"start_at":0,"until":576460752303423488}`, nil, nil},
		{"feeding", `{"after_min":180}`, &big, nil},
		{"appointment", `{"before_min":60}`, nil, []int64{big}},
		{"vaccine", `{"before_min":60}`, nil, []int64{big}},
	} {
		if got := latestDue(c.kind, json.RawMessage(c.rule), 1_700_000_000_000, c.last, c.appts, c.appts); got != nil {
			t.Errorf("%s %s: got %d", c.kind, c.rule, *got)
		}
	}
}
