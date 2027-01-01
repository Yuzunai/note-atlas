package noteatlas

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestSQLitePathAfterRename(t *testing.T) {
	root := t.TempDir()
	t.Setenv("NOTE_ATLAS_ROOT", root)
	t.Setenv("DATABASE_PATH", "")
	dir := filepath.Join(root, "data")
	if err := os.Mkdir(dir, 0700); err != nil {
		t.Fatal(err)
	}
	check := func(want string) {
		t.Helper()
		if got, err := sqlitePath(); err != nil || got != want {
			t.Fatalf("sqlitePath() = %q, %v, want %q", got, err, want)
		}
	}
	current := filepath.Join(dir, "note-atlas.sqlite")
	legacy := filepath.Join(dir, "fieldmap.sqlite")
	check(current)
	if err := os.WriteFile(legacy, nil, 0600); err != nil {
		t.Fatal(err)
	}
	check(legacy)
	if err := os.WriteFile(current, nil, 0600); err != nil {
		t.Fatal(err)
	}
	check(current)
	t.Setenv("DATABASE_PATH", legacy)
	check(legacy)
}

func TestLegacySessionCookieUpgrade(t *testing.T) {
	r := httptest.NewRequest(http.MethodGet, "/", nil)
	token := strings.Repeat("a", 40)
	r.AddCookie(&http.Cookie{Name: "fieldmap_session", Value: token})
	if got, ok := requestSessionToken(r); !ok || got != token {
		t.Fatal("旧会话未被识别")
	}
	w := httptest.NewRecorder()
	setSessionCookie(w, r, token)
	cookies := w.Result().Cookies()
	if len(cookies) != 2 || cookies[0].Name != "note_atlas_session" || cookies[0].Value != token ||
		cookies[1].Name != "fieldmap_session" || cookies[1].MaxAge >= 0 {
		t.Fatal("刷新会话时未替换旧 Cookie")
	}
}
