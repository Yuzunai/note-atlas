package noteatlas

import (
	"database/sql"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// Parent rows first for inserts, last for deletes. migration_state is local to each database.
var migrationTables = []struct{ name, columns string }{
	{"user_maps", "user_id,annotations_json,updated_at,deleted_at,color_settings,color_updated_at"},
	{"broadcast_maps", "id,annotations_json,updated_at,updated_by,deleted_at"},
}

var identityTables = []struct{ name, columns string }{
	{"users", "id,username,username_key,password_salt,password_hash,created_at,role,disabled,deleted_at,avatar_data"},
	{"invite_codes", "code,created_by,created_at,expires_at,max_uses,used_count,revoked,deleted_at"},
}

func migrate(args []string) error {
	if len(args) < 1 || len(args) > 2 || (args[0] != "to-sqlite" && args[0] != "to-mariadb") ||
		(len(args) == 2 && args[1] != "--dry-run" && args[1] != "--replace") {
		return errors.New("usage: note-atlas migrate {to-sqlite|to-mariadb} [--dry-run|--replace]")
	}
	toMaria := args[0] == "to-mariadb"
	preview := len(args) == 2 && args[1] == "--dry-run"
	replace := len(args) == 2 && args[1] == "--replace"
	path, err := sqlitePath()
	if err != nil {
		return err
	}
	var source, target *sql.DB
	if toMaria {
		// Upgrade only a temporary copy, including any committed WAL pages.
		tmp, err := os.MkdirTemp("", "note-atlas-source-")
		if err != nil {
			return err
		}
		defer os.RemoveAll(tmp)
		snapshot := filepath.Join(tmp, "source.sqlite")
		uri := url.URL{Scheme: "file", Path: path, RawQuery: "mode=ro"}
		original, err := sql.Open("sqlite", uri.String())
		if err != nil {
			return err
		}
		_, err = original.Exec("VACUUM INTO ?", snapshot)
		original.Close()
		if err != nil {
			return fmt.Errorf("读取 SQLite 源库 %s: %w", path, err)
		}
		source, err = migrationSQLite(snapshot)
		if err != nil {
			return err
		}
	} else {
		if err = connectMariaDB(); err != nil {
			return err
		}
		source = db
		if err = initializeMariaDBSchema(source); err != nil {
			source.Close()
			return err
		}
	}
	defer source.Close()
	src, err := source.Begin()
	if err != nil {
		return err
	}
	defer src.Rollback()
	n, err := migrationCounts(src, "源库")
	if err != nil {
		return err
	}
	if n == 0 {
		return errors.New("源库为空，已停止迁移")
	}
	if preview {
		fmt.Println("仅预览源库，未写入目标库")
		return nil
	}
	if toMaria {
		if err = connectMariaDB(); err != nil {
			return err
		}
		target = db
		defer target.Close()
		if err = initializeMariaDBSchema(target); err != nil {
			return err
		}
	} else {
		target, err = migrationSQLite(path)
		if err != nil {
			return err
		}
		defer target.Close()
	}
	dst, err := target.Begin()
	if err != nil {
		return err
	}
	defer dst.Rollback()
	n, err = migrationCounts(dst, "目标库")
	if err != nil {
		return err
	}
	if n > 0 {
		if !replace {
			return errors.New("目标库非空。确认要完整替换时添加 --replace，工具会先备份")
		}
		if err = backupTarget(dst, filepath.Dir(path), args[0]); err != nil {
			return fmt.Errorf("备份失败: %w", err)
		}
		for i := len(migrationTables) - 1; i >= 0; i-- {
			if _, err = dst.Exec("UPDATE "+migrationTables[i].name+" SET deleted_at=? WHERE deleted_at=0", time.Now().UnixMilli()); err != nil {
				return err
			}
		}
	}
	if err = copyMigrationTables(src, dst); err != nil {
		return err
	}
	if toMaria {
		_, err = dst.Exec("INSERT INTO migration_state(migration_key,completed_at) VALUES('sqlite-to-mariadb-v1',?) ON DUPLICATE KEY UPDATE completed_at=VALUES(completed_at)", time.Now().UnixMilli())
		if err != nil {
			return err
		}
	}
	if err = rebuildAnnotationIndex(dst); err != nil {
		return err
	}
	if err = dst.Commit(); err != nil {
		return err
	}
	fmt.Println("迁移完成，已逐表核对行数。请更新 DATABASE_DRIVER 后启动应用。")
	return nil
}

func migrationSQLite(path string) (*sql.DB, error) {
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		return nil, err
	}
	f, err := os.OpenFile(path, os.O_CREATE|os.O_RDWR, 0600)
	if err != nil {
		return nil, err
	}
	f.Close()
	conn, err := sql.Open("sqlite", path)
	if err != nil {
		return nil, err
	}
	conn.SetMaxOpenConns(1)
	if _, err = conn.Exec("PRAGMA foreign_keys=ON"); err == nil {
		err = initializeSQLiteSchema(conn)
	}
	if err != nil {
		conn.Close()
		return nil, err
	}
	return conn, nil
}

func migrationCounts(tx *sql.Tx, label string) (int64, error) {
	var total int64
	for _, t := range migrationTables {
		var count int64
		if err := tx.QueryRow("SELECT COUNT(*) FROM " + t.name + " WHERE deleted_at=0").Scan(&count); err != nil {
			return 0, fmt.Errorf("%s %s: %w", label, t.name, err)
		}
		fmt.Printf("%s %s %d\n", label, t.name, count)
		total += count
	}
	return total, nil
}

func backupTarget(src *sql.Tx, dir, direction string) error {
	dir = filepath.Join(dir, "backups")
	if err := os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	file, err := os.CreateTemp(dir, strings.TrimPrefix(direction, "to-")+"-"+time.Now().Format("20060102-150405")+"-*.sqlite")
	if err != nil {
		return err
	}
	path := file.Name()
	file.Close()
	complete := false
	defer func() {
		if !complete {
			os.Remove(path)
		}
	}()
	backup, err := migrationSQLite(path)
	if err != nil {
		return err
	}
	defer backup.Close()
	tx, err := backup.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err = copyMigrationTables(src, tx); err != nil {
		return err
	}
	if err = tx.Commit(); err != nil {
		return err
	}
	complete = true
	fmt.Println("目标库业务数据已备份至", path)
	return nil
}

func copyMigrationTables(src, dst *sql.Tx) error {
	for _, t := range migrationTables {
		if err := copyMigrationTable(src, dst, t.name, t.columns); err != nil {
			return fmt.Errorf("复制 %s 失败: %w", t.name, err)
		}
	}
	return nil
}

func copyMigrationTable(src, dst *sql.Tx, table, columns string) error {
	rows, err := src.Query("SELECT " + columns + " FROM " + table)
	if err != nil {
		return err
	}
	defer rows.Close()
	size := strings.Count(columns, ",") + 1
	// Update matching primary keys so replacement preserves tombstones.
	names := strings.Split(columns, ",")
	key := names[0]
	assignments := make([]string, len(names))
	for i, name := range names {
		assignments[i] = name + "=?"
	}
	update, err := dst.Prepare("UPDATE " + table + " SET " + strings.Join(assignments, ",") + " WHERE " + key + "=?")
	if err != nil {
		return err
	}
	defer update.Close()
	exists, err := dst.Prepare("SELECT COUNT(*) FROM " + table + " WHERE " + key + "=?")
	if err != nil {
		return err
	}
	defer exists.Close()
	stmt, err := dst.Prepare("INSERT INTO " + table + " (" + columns + ") VALUES (?" + strings.Repeat(",?", size-1) + ")")
	if err != nil {
		return err
	}
	defer stmt.Close()
	values, ptrs := make([]any, size), make([]any, size)
	for i := range values {
		ptrs[i] = &values[i]
	}
	var copied, actual, sourceActive int64
	for rows.Next() {
		if err = rows.Scan(ptrs...); err != nil {
			return err
		}
		// MySQL returns text as bytes. Bind strings to SQLite TEXT columns.
		for i, v := range values {
			if b, ok := v.([]byte); ok {
				values[i] = string(b)
			}
		}
		var found int
		if err = exists.QueryRow(values[0]).Scan(&found); err != nil {
			return err
		}
		if found > 0 {
			_, err = update.Exec(append(values, values[0])...)
		} else {
			_, err = stmt.Exec(values...)
		}
		if err != nil {
			return fmt.Errorf("第 %d 行: %w", copied+1, err)
		}
		copied++
		for i, name := range names {
			if name == "deleted_at" && values[i] == int64(0) {
				sourceActive++
			}
		}
	}
	if err = rows.Err(); err != nil {
		return err
	}
	if err = dst.QueryRow("SELECT COUNT(*) FROM " + table + " WHERE deleted_at=0").Scan(&actual); err != nil {
		return err
	}
	if actual != sourceActive {
		return fmt.Errorf("有效记录预期 %d 行，读回 %d 行", sourceActive, actual)
	}
	return nil
}
