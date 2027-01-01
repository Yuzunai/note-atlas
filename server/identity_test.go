package noteatlas

import (
	"crypto/rand"
	"crypto/rsa"
	"strings"
	"testing"
)

func TestSignedIdentityToken(t *testing.T) {
	previousMode, previousKey := identityMode, signingKey
	identityMode = true
	var err error
	signingKey, err = rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { identityMode, signingKey = previousMode, previousKey }()
	token, err := signSession("admin", "admin", "superadmin")
	if err != nil {
		t.Fatal(err)
	}
	if !verifyIdentityToken(token) {
		t.Fatal("valid token rejected")
	}
	parts := strings.Split(token, ".")
	parts[1] = parts[1][:len(parts[1])-2] + "AA"
	if verifyIdentityToken(strings.Join(parts, ".")) {
		t.Fatal("tampered token accepted")
	}
}
