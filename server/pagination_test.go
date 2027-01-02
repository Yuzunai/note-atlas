package noteatlas

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"
)

func TestAdminPages(t *testing.T) {
	database, err := migrationSQLite(filepath.Join(t.TempDir(), "test.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	previous := db
	db = database
	t.Cleanup(func() { db = previous; database.Close() })
	_, err = db.Exec(`INSERT INTO users(id,username,username_key,password_salt,password_hash,created_at,deleted_at)
		VALUES('a','a','a','s','h',1,0),('b','b','b','s','h',1,0),('c','c','c','s','h',2,1);
		INSERT INTO invite_codes(code,created_by,created_at,deleted_at)
		VALUES('a','admin',1,0),('b','admin',1,0),('c','admin',2,1)`)
	if err != nil {
		t.Fatal(err)
	}
	for _, test := range []struct{ path, key, id string }{
		{"/api/admin/users", "users", "id"},
		{"/api/admin/invites", "invites", "code"},
	} {
		for _, page := range []struct {
			query    string
			expected int
			id       string
		}{
			{"?pageSize=1", 1, "b"},
			{"?page=9&pageSize=1", 2, "a"},
		} {
			w := httptest.NewRecorder()
			handleAdminAPI(w, httptest.NewRequest(http.MethodGet, test.path+page.query, nil), user{Role: "admin"})
			var result struct {
				Users   []map[string]any `json:"users"`
				Invites []map[string]any `json:"invites"`
				Page    int              `json:"page"`
				Total   int              `json:"total"`
			}
			if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil || w.Code != 200 || result.Page != page.expected || result.Total != 2 {
				t.Fatal(w.Body.String())
			}
			items := result.Users
			if test.key == "invites" {
				items = result.Invites
			}
			if len(items) != 1 || items[0][test.id] != page.id || items[0]["passwordHash"] != nil || items[0]["createdBy"] != nil {
				t.Fatal(items)
			}
		}
	}
}
