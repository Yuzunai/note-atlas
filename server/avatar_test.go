package noteatlas

import (
	"bytes"
	"crypto/rand"
	"crypto/rsa"
	"encoding/base64"
	"encoding/json"
	"image"
	"image/png"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"
)

func TestAvatarPersistsAcrossSessions(t *testing.T) {
	oldDB, oldMode, oldKey := db, identityMode, signingKey
	defer func() { db, identityMode, signingKey = oldDB, oldMode, oldKey }()
	identityMode = true
	var err error
	db, err = migrationSQLite(filepath.Join(t.TempDir(), "identity.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	signingKey, err = rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec("INSERT INTO users(id,username,username_key,password_salt,password_hash,created_at) VALUES('test','tester','tester','salt','hash',1)"); err != nil {
		t.Fatal(err)
	}
	first, err := createSession("test")
	if err != nil {
		t.Fatal(err)
	}
	var pngBytes bytes.Buffer
	if err = png.Encode(&pngBytes, image.NewRGBA(image.Rect(0, 0, 8, 8))); err != nil {
		t.Fatal(err)
	}
	avatar := "data:image/png;base64," + base64.StdEncoding.EncodeToString(pngBytes.Bytes())
	body, err := json.Marshal(map[string]string{"avatar": avatar})
	if err != nil {
		t.Fatal(err)
	}
	request := func(method, token string, body []byte) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, "/api/avatar", bytes.NewReader(body))
		req.Header.Set("Authorization", "Bearer "+token)
		res := httptest.NewRecorder()
		handleAPI(res, req)
		return res
	}
	if res := request(http.MethodPut, first.access, body); res.Code != 200 {
		t.Fatalf("save status %d", res.Code)
	}
	second, err := createSession("test")
	if err != nil {
		t.Fatal(err)
	}
	res := request(http.MethodGet, second.access, nil)
	var payload struct {
		Avatar string `json:"avatar"`
	}
	if res.Code != 200 || json.Unmarshal(res.Body.Bytes(), &payload) != nil || payload.Avatar != avatar {
		t.Fatal("avatar unavailable in second session")
	}
}
