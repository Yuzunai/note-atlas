package noteatlas

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
)

func TestAnnotationList(t *testing.T) {
	database, err := migrationSQLite(filepath.Join(t.TempDir(), "test.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	prev, driver := db, dbDriver
	db, dbDriver = database, "sqlite"
	t.Cleanup(func() {
		db, dbDriver = prev, driver
		database.Close()
	})
	_, err = db.Exec(`INSERT INTO user_maps(user_id,annotations_json,updated_at) VALUES
		('u','[{"id":"a","tag":"good","latlng":[1,2]},{"id":"b","title":"ABC","note":"50%","type":"area","vertices":[1]}]',1),
		('other','[{"id":"secret"}]',1)`)
	if err != nil {
		t.Fatal(err)
	}
	if err := initializeAnnotationIndex(db); err != nil {
		t.Fatal(err)
	}
	admin := user{ID: "u", Role: "admin"}
	ordinary := user{ID: "u", Role: "user"}
	save := func(body string, write func(http.ResponseWriter, *http.Request, user)) {
		t.Helper()
		w := httptest.NewRecorder()
		write(w, httptest.NewRequest(http.MethodPut, "/", strings.NewReader(body)), admin)
		if w.Code != 200 {
			t.Fatal(w.Body.String())
		}
	}
	save(`{"annotations":[{"id":"a","title":"重复"},{"id":"c","title":"广播"}]}`, writeBroadcastAnnotations)
	list := func(account user, query string, total, page int) []annotationSummary {
		t.Helper()
		w := httptest.NewRecorder()
		readAnnotationList(w, httptest.NewRequest(http.MethodGet, "/api/annotations?"+query, nil), account)
		var result annotationPage
		if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil || w.Code != 200 || result.Total != total || result.Page != page {
			t.Fatalf("query %s: %d %s", query, w.Code, w.Body.String())
		}
		for _, key := range []string{"latlng", "vertices", "secret", "updatedAt"} {
			if strings.Contains(w.Body.String(), key) {
				t.Fatalf("unexpected field: %s", w.Body.String())
			}
		}
		return result.Items
	}
	if items := list(ordinary, "pageSize=1", 2, 1); len(items) != 1 || items[0].Title != "好送" || items[0].Color != "#25865b" {
		t.Fatal(items)
	}
	if items := list(admin, "page=99&pageSize=1", 3, 3); len(items) != 1 || items[0].ID != "c" || !items[0].Broadcast {
		t.Fatal(items)
	}
	list(admin, "q=重复", 0, 1)
	list(ordinary, "q=abc", 1, 1)
	list(ordinary, "q=%25", 1, 1)
	list(ordinary, "q=区域", 1, 1)
	save(`{"annotations":[{"id":"b","title":"新标题"}]}`, writeMap)
	list(admin, "q=新标题", 1, 1)
	list(admin, "q=重复", 0, 1)
	list(admin, "", 2, 1)
	save(`{"annotations":[]}`, writeBroadcastAnnotations)
	list(admin, "", 1, 1)
	var batch []map[string]any
	for i := 0; i < 105; i++ {
		batch = append(batch, map[string]any{"id": strconv.Itoa(i), "title": "批量", "latlng": []int{1, 2}})
	}
	body, err := json.Marshal(map[string]any{"annotations": batch})
	if err != nil {
		t.Fatal(err)
	}
	save(string(body), writeMap)
	if items := list(ordinary, "page=11", 105, 11); len(items) != 5 {
		t.Fatal(items)
	}
	w := httptest.NewRecorder()
	readAnnotationList(w, httptest.NewRequest(http.MethodGet, "/api/annotations?updatedAt=1", nil), admin)
	if w.Code != http.StatusConflict {
		t.Fatal(w.Body.String())
	}
	for _, query := range []string{"page=-1", "pageSize=101", "pageSize=0", "page=x"} {
		w := httptest.NewRecorder()
		readAnnotationList(w, httptest.NewRequest(http.MethodGet, "/api/annotations?"+query, nil), admin)
		if w.Code != 400 {
			t.Errorf("%s: %d", query, w.Code)
		}
	}
}
