package noteatlas

import (
	"crypto/rand"
	"crypto/rsa"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
)

func TestChangePasswordRevokesSessions(t *testing.T) {
	previousMode, previousKey := identityMode, signingKey
	identityMode = true
	var keyErr error
	signingKey, keyErr = rsa.GenerateKey(rand.Reader, 2048)
	if keyErr != nil {
		t.Fatal(keyErr)
	}
	defer func() { identityMode, signingKey = previousMode, previousKey }()
	database, err := migrationSQLite(filepath.Join(t.TempDir(), "test.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	previous := db
	db = database
	defer func() { db = previous; database.Close() }()
	hash, err := passwordDigest("old-password", "salt")
	if err != nil {
		t.Fatal(err)
	}
	_, err = db.Exec("INSERT INTO users(id,username,username_key,password_salt,password_hash,created_at) VALUES('u','tester','tester','salt',?,1)", hash)
	if err != nil {
		t.Fatal(err)
	}
	token, err := createSession("u")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = createAdminSession("u"); err != nil {
		t.Fatal(err)
	}
	request := func(body string) *httptest.ResponseRecorder {
		r := httptest.NewRequest(http.MethodPost, "/api/auth/password", strings.NewReader(body))
		r.AddCookie(&http.Cookie{Name: sessionCookieName, Value: token.access})
		w := httptest.NewRecorder()
		changePassword(w, r)
		return w
	}
	if w := request(`{"currentPassword":"wrong-password","newPassword":"new-password"}`); w.Code != http.StatusUnauthorized {
		t.Fatalf("wrong password: %d", w.Code)
	}
	if w := request(`{"currentPassword":"old-password","newPassword":"short"}`); w.Code != http.StatusBadRequest {
		t.Fatalf("short password: %d", w.Code)
	}
	if w := request(`{"currentPassword":"old-password","newPassword":"new-password"}`); w.Code != http.StatusOK {
		t.Fatalf("change: %d %s", w.Code, w.Body.String())
	}
	if w := request(`{"currentPassword":"old-password","newPassword":"new-password"}`); w.Code != http.StatusUnauthorized {
		t.Fatalf("revoked session: %d", w.Code)
	}
	var salt, stored string
	if err = db.QueryRow("SELECT password_salt,password_hash FROM users WHERE id='u'").Scan(&salt, &stored); err != nil {
		t.Fatal(err)
	}
	computed, err := passwordDigest("new-password", salt)
	if err != nil || computed != stored {
		t.Fatal("new password not stored")
	}
	var active int
	if err = db.QueryRow("SELECT COUNT(*) FROM admin_sessions WHERE user_id='u' AND deleted_at=0").Scan(&active); err != nil || active != 0 {
		t.Fatal("admin session not revoked")
	}
}
