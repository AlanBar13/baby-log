// Package push implements Web Push (RFC 8030/8291/8292) with the stdlib only,
// plus the reminder scheduler that uses it (PLAN.md 8.1).
package push

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdh"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/hkdf"
	"crypto/rand"
	"crypto/sha256"
	"encoding/asn1"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math/big"
	"net/http"
	"net/url"
	"strings"
	"time"
)

// ErrGone means the push service no longer knows the subscription (404/410).
var ErrGone = errors.New("subscription gone")

const recordSize = 4096

// B64 decodes base64url, padded or not.
func B64(s string) ([]byte, error) {
	return base64.RawURLEncoding.DecodeString(strings.TrimRight(s, "="))
}

func enc(b []byte) string { return base64.RawURLEncoding.EncodeToString(b) }

func expand(prk []byte, info string, n int) ([]byte, error) {
	return hkdf.Expand(sha256.New, prk, info, n)
}

// Encrypt builds an aes128gcm (RFC 8188) body for one subscription (RFC 8291).
func Encrypt(plain []byte, uaPub, auth []byte) ([]byte, error) {
	ua, err := ecdh.P256().NewPublicKey(uaPub)
	if err != nil {
		return nil, err
	}
	as, err := ecdh.P256().GenerateKey(rand.Reader)
	if err != nil {
		return nil, err
	}
	salt := make([]byte, 16)
	if _, err := rand.Read(salt); err != nil {
		return nil, err
	}
	asPub := as.PublicKey().Bytes()
	cek, nonce, err := keys(as, ua, uaPub, asPub, auth, salt)
	if err != nil {
		return nil, err
	}
	if len(plain)+1 > recordSize-16-86 { // header is 86 bytes, tag 16
		return nil, errors.New("payload too large")
	}
	blk, err := aes.NewCipher(cek)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(blk)
	if err != nil {
		return nil, err
	}
	ct := gcm.Seal(nil, nonce, append(append([]byte{}, plain...), 0x02), nil)
	out := append([]byte{}, salt...)
	out = binary.BigEndian.AppendUint32(out, recordSize)
	out = append(out, byte(len(asPub)))
	out = append(out, asPub...)
	return append(out, ct...), nil
}

// keys derives the content encryption key and nonce; priv/pub are either side's.
func keys(priv *ecdh.PrivateKey, peer *ecdh.PublicKey, uaPub, asPub, auth, salt []byte) (cek, nonce []byte, err error) {
	secret, err := priv.ECDH(peer)
	if err != nil {
		return nil, nil, err
	}
	prkKey, err := hkdf.Extract(sha256.New, secret, auth)
	if err != nil {
		return nil, nil, err
	}
	ikm, err := expand(prkKey, "WebPush: info\x00"+string(uaPub)+string(asPub), 32)
	if err != nil {
		return nil, nil, err
	}
	prk, err := hkdf.Extract(sha256.New, ikm, salt)
	if err != nil {
		return nil, nil, err
	}
	if cek, err = expand(prk, "Content-Encoding: aes128gcm\x00", 16); err != nil {
		return nil, nil, err
	}
	nonce, err = expand(prk, "Content-Encoding: nonce\x00", 12)
	return cek, nonce, err
}

// Decrypt is the receiver side of Encrypt (used by tests).
func Decrypt(body []byte, ua *ecdh.PrivateKey, auth []byte) ([]byte, error) {
	if len(body) < 21 || int(body[20]) != 65 || len(body) < 21+65+17 {
		return nil, errors.New("short body")
	}
	salt, asPub := body[:16], body[21:86]
	as, err := ecdh.P256().NewPublicKey(asPub)
	if err != nil {
		return nil, err
	}
	cek, nonce, err := keys(ua, as, ua.PublicKey().Bytes(), asPub, auth, salt)
	if err != nil {
		return nil, err
	}
	blk, err := aes.NewCipher(cek)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(blk)
	if err != nil {
		return nil, err
	}
	pt, err := gcm.Open(nil, nonce, body[86:], nil)
	if err != nil {
		return nil, err
	}
	i := bytes.LastIndexByte(pt, 0x02)
	if i < 0 {
		return nil, errors.New("no padding delimiter")
	}
	return pt[:i], nil
}

// vapidJWT returns a signed ES256 JWT for the endpoint's origin (RFC 8292).
func vapidJWT(k *ecdsa.PrivateKey, endpoint, subject string, now time.Time) (string, error) {
	u, err := url.Parse(endpoint)
	if err != nil {
		return "", err
	}
	claims, _ := json.Marshal(map[string]any{"aud": u.Scheme + "://" + u.Host, "exp": now.Add(12 * time.Hour).Unix(), "sub": subject})
	in := enc([]byte(`{"typ":"JWT","alg":"ES256"}`)) + "." + enc(claims)
	h := sha256.Sum256([]byte(in))
	der, err := ecdsa.SignASN1(rand.Reader, k, h[:])
	if err != nil {
		return "", err
	}
	var rs struct{ R, S *big.Int }
	if _, err := asn1.Unmarshal(der, &rs); err != nil {
		return "", err
	}
	sig := make([]byte, 64)
	rs.R.FillBytes(sig[:32])
	rs.S.FillBytes(sig[32:])
	return in + "." + enc(sig), nil
}

func genKey() (*ecdsa.PrivateKey, error) { return ecdsa.GenerateKey(elliptic.P256(), rand.Reader) }

// send posts one encrypted message; 404/410 return ErrGone.
func (s *Service) send(ctx context.Context, endpoint, p256dh, auth string, payload []byte) error {
	ua, err1 := B64(p256dh)
	au, err2 := B64(auth)
	if err := errors.Join(err1, err2); err != nil {
		return err
	}
	body, err := Encrypt(payload, ua, au)
	if err != nil {
		return err
	}
	jwt, err := vapidJWT(s.key, endpoint, s.subject, s.now())
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, "POST", endpoint, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "vapid t="+jwt+", k="+s.PublicKey())
	req.Header.Set("Content-Encoding", "aes128gcm")
	req.Header.Set("Content-Type", "application/octet-stream")
	req.Header.Set("TTL", "3600")
	req.Header.Set("Urgency", "high")
	resp, err := s.client.Do(req)
	if err != nil {
		return err
	}
	defer func() { _ = resp.Body.Close() }()
	_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
	switch {
	case resp.StatusCode == http.StatusNotFound || resp.StatusCode == http.StatusGone:
		return ErrGone
	case resp.StatusCode >= 300:
		return fmt.Errorf("push service: status %d", resp.StatusCode)
	}
	return nil
}
