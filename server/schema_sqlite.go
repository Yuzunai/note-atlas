package noteatlas

import (
	"database/sql"
)

// 首次创建和旧库升级共用入口，旧表缺失的列由下方检查逐一补齐。
func initializeSQLiteSchema(database *sql.DB) error {
	_, err := database.Exec(`CREATE TABLE IF NOT EXISTS users (
		id TEXT PRIMARY KEY, username TEXT NOT NULL, username_key TEXT NOT NULL UNIQUE,
		password_salt TEXT NOT NULL, password_hash TEXT NOT NULL, created_at INTEGER NOT NULL,
		role TEXT NOT NULL DEFAULT 'user', disabled INTEGER NOT NULL DEFAULT 0
	);
	CREATE TABLE IF NOT EXISTS sessions (
		token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL
	);
	CREATE TABLE IF NOT EXISTS admin_sessions (
		token_hash TEXT PRIMARY KEY, user_id TEXT NULL REFERENCES users(id) ON DELETE CASCADE,
		expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL
	);
	CREATE TABLE IF NOT EXISTS user_maps (
		user_id TEXT PRIMARY KEY,
		annotations_json TEXT NOT NULL DEFAULT '[]', updated_at INTEGER NOT NULL
	);
	CREATE TABLE IF NOT EXISTS invite_codes (
		code TEXT PRIMARY KEY, created_by TEXT NOT NULL, created_at INTEGER NOT NULL,
		expires_at INTEGER NOT NULL DEFAULT 0, max_uses INTEGER NOT NULL DEFAULT 1,
		used_count INTEGER NOT NULL DEFAULT 0, revoked INTEGER NOT NULL DEFAULT 0
	);
	CREATE TABLE IF NOT EXISTS broadcast_maps (
		id INTEGER PRIMARY KEY, annotations_json TEXT NOT NULL DEFAULT '[]',
		updated_at INTEGER NOT NULL DEFAULT 0, updated_by TEXT NOT NULL DEFAULT ''
	);
	CREATE TABLE IF NOT EXISTS annotation_list (
		owner TEXT NOT NULL, position INTEGER NOT NULL, annotation_id TEXT NOT NULL,
		title TEXT NOT NULL, note TEXT NOT NULL, color TEXT NOT NULL, kind TEXT NOT NULL,
		search_text TEXT NOT NULL, PRIMARY KEY(owner,position)
	);
	CREATE INDEX IF NOT EXISTS annotation_owner_id ON annotation_list(owner,annotation_id);
	CREATE TABLE IF NOT EXISTS migration_state (
		migration_key TEXT PRIMARY KEY, completed_at INTEGER NOT NULL
	);`)
	if err != nil {
		return err
	}
	if err = ensureSQLiteColumn(database, "users", "role", "TEXT NOT NULL DEFAULT 'user'"); err != nil {
		return err
	}
	if err = ensureSQLiteColumn(database, "users", "disabled", "INTEGER NOT NULL DEFAULT 0"); err != nil {
		return err
	}
	if err = ensureSQLiteColumn(database, "users", "avatar_data", "TEXT NULL"); err != nil {
		return err
	}
	if err = ensureSQLiteColumn(database, "user_maps", "color_settings", "TEXT NULL"); err != nil {
		return err
	}
	if err = ensureSQLiteColumn(database, "user_maps", "color_updated_at", "INTEGER NOT NULL DEFAULT 0"); err != nil {
		return err
	}
	if err = ensureSQLiteColumn(database, "admin_sessions", "user_id", "TEXT NULL REFERENCES users(id) ON DELETE CASCADE"); err != nil {
		return err
	}
	for _, table := range []string{"sessions", "admin_sessions"} {
		if err = ensureSQLiteColumn(database, table, "refresh_hash", "TEXT NOT NULL DEFAULT ''"); err != nil {
			return err
		}
		if _, err = database.Exec("CREATE UNIQUE INDEX IF NOT EXISTS " + table + "_refresh_idx ON " + table + "(refresh_hash) WHERE refresh_hash<>''"); err != nil {
			return err
		}
	}
	for _, table := range []string{"users", "sessions", "admin_sessions", "invite_codes", "user_maps", "broadcast_maps"} {
		if err = ensureSQLiteColumn(database, table, "deleted_at", "INTEGER NOT NULL DEFAULT 0"); err != nil {
			return err
		}
	}
	if _, err = database.Exec(`CREATE INDEX IF NOT EXISTS users_active_order ON users(deleted_at,created_at DESC,id DESC);
		CREATE INDEX IF NOT EXISTS invites_active_order ON invite_codes(deleted_at,created_at DESC,code DESC);`); err != nil {
		return err
	}
	return detachSQLiteMaps(database)
}

func ensureSQLiteColumn(database *sql.DB, table, column, definition string) error {
	rows, err := database.Query("PRAGMA table_info(" + table + ")")
	if err != nil {
		return err
	}
	found := false
	for rows.Next() {
		var index, notNull, primaryKey int
		var name, dataType string
		var defaultValue any
		if err = rows.Scan(&index, &name, &dataType, &notNull, &defaultValue, &primaryKey); err != nil {
			rows.Close()
			return err
		}
		if name == column {
			found = true
		}
	}
	err = rows.Err()
	rows.Close()
	if err != nil || found {
		return err
	}
	_, err = database.Exec("ALTER TABLE " + table + " ADD COLUMN " + column + " " + definition)
	return err
}
