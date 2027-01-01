package noteatlas

import (
	"path/filepath"
	"testing"
)

func TestMigrationPreservesDeletedRecords(t *testing.T) {
	dir := t.TempDir()
	src, err := migrationSQLite(filepath.Join(dir, "src.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer src.Close()
	dst, err := migrationSQLite(filepath.Join(dir, "dst.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer dst.Close()
	if _, err = src.Exec("INSERT INTO invite_codes(code,created_by,created_at,deleted_at) VALUES('old','admin',1,42),('live','admin',1,0)"); err != nil {
		t.Fatal(err)
	}
	if _, err = dst.Exec("INSERT INTO invite_codes(code,created_by,created_at,deleted_at) VALUES('extra','admin',1,50),('live','admin',1,60)"); err != nil {
		t.Fatal(err)
	}
	a, err := src.Begin()
	if err != nil {
		t.Fatal(err)
	}
	defer a.Rollback()
	b, err := dst.Begin()
	if err != nil {
		t.Fatal(err)
	}
	defer b.Rollback()
	if err = copyMigrationTable(a, b, "invite_codes", identityTables[1].columns); err != nil {
		t.Fatal(err)
	}
	var deleted int
	if err = b.QueryRow("SELECT deleted_at FROM invite_codes WHERE code='old'").Scan(&deleted); err != nil || deleted != 42 {
		t.Fatalf("deleted=%d err=%v", deleted, err)
	}
}
