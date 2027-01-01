package noteatlas

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
)

func TestColorSettingsPersistWithoutReplacingAnnotations(t *testing.T) {
	database, err := migrationSQLite(filepath.Join(t.TempDir(), "test.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	previous, driver := db, dbDriver
	db, dbDriver = database, "sqlite"
	defer func() { db, dbDriver = previous, driver; database.Close() }()
	if _, err = db.Exec("INSERT INTO users(id,username,username_key,password_salt,password_hash,created_at) VALUES('u','tester','tester','s','h',1)"); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec("INSERT INTO user_maps(user_id,annotations_json,updated_at) VALUES('u','[{\"id\":\"a\"}]',1)"); err != nil {
		t.Fatal(err)
	}
	body := `{"palette":["#111111","#222222","#333333","#444444","#555555","#666666","#777777","#888888"],"defaultColor":"#222222"}`
	w := httptest.NewRecorder()
	writeColorSettings(w, httptest.NewRequest(http.MethodPut, "/api/color-settings", strings.NewReader(body)), user{ID: "u"})
	if w.Code != 200 {
		t.Fatalf("save: %d %s", w.Code, w.Body.String())
	}
	w = httptest.NewRecorder()
	readMap(w, user{ID: "u"})
	var response mapResponse
	if err = json.Unmarshal(w.Body.Bytes(), &response); err != nil {
		t.Fatal(err)
	}
	if response.ColorSettings == nil || response.ColorSettings.DefaultColor != "#222222" || len(response.Annotations) != 1 || response.UpdatedAt != 1 {
		t.Fatalf("unexpected response: %s", w.Body.String())
	}
}
