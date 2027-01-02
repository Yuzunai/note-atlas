package noteatlas

import (
	"database/sql"
)

// 维护 MariaDB 的建表与兼容升级逻辑，字段语义与 SQLite 保持一致。
func initializeMariaDBSchema(database *sql.DB) error {
	statements := []string{
		`CREATE TABLE IF NOT EXISTS users (
			id VARCHAR(64) PRIMARY KEY, username VARCHAR(128) NOT NULL,
			username_key VARCHAR(128) NOT NULL UNIQUE, password_salt VARCHAR(64) NOT NULL,
			password_hash VARCHAR(256) NOT NULL, created_at BIGINT NOT NULL,
			role VARCHAR(16) NOT NULL DEFAULT 'user', disabled TINYINT(1) NOT NULL DEFAULT 0
		) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
		`CREATE TABLE IF NOT EXISTS sessions (
			token_hash CHAR(64) PRIMARY KEY, user_id VARCHAR(64) NOT NULL,
			expires_at BIGINT NOT NULL, created_at BIGINT NOT NULL,
			INDEX sessions_user_id_idx (user_id),
			CONSTRAINT sessions_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
		) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
		`CREATE TABLE IF NOT EXISTS admin_sessions (
			token_hash CHAR(64) PRIMARY KEY, user_id VARCHAR(64) NULL,
			expires_at BIGINT NOT NULL, created_at BIGINT NOT NULL,
			INDEX admin_sessions_user_id_idx (user_id)
		) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
		`CREATE TABLE IF NOT EXISTS user_maps (
			user_id VARCHAR(64) PRIMARY KEY, annotations_json LONGTEXT NOT NULL,
			updated_at BIGINT NOT NULL
		) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
		`CREATE TABLE IF NOT EXISTS invite_codes (
			code VARCHAR(128) PRIMARY KEY, created_by VARCHAR(64) NOT NULL,
			created_at BIGINT NOT NULL, expires_at BIGINT NOT NULL DEFAULT 0,
			max_uses INT NOT NULL DEFAULT 1, used_count INT NOT NULL DEFAULT 0,
			revoked TINYINT(1) NOT NULL DEFAULT 0
		) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
		`CREATE TABLE IF NOT EXISTS broadcast_maps (
			id TINYINT PRIMARY KEY, annotations_json LONGTEXT NOT NULL,
			updated_at BIGINT NOT NULL DEFAULT 0, updated_by VARCHAR(64) NOT NULL DEFAULT ''
		) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
		`CREATE TABLE IF NOT EXISTS annotation_list (
			owner VARCHAR(64) NOT NULL, position INT NOT NULL, annotation_id LONGBLOB NOT NULL,
			title LONGTEXT NOT NULL, note LONGTEXT NOT NULL, color LONGTEXT NOT NULL, kind LONGTEXT NOT NULL,
			search_text LONGBLOB NOT NULL, PRIMARY KEY(owner,position),
			INDEX annotation_owner_id (owner,annotation_id(128))
		) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
		`CREATE TABLE IF NOT EXISTS migration_state (
			migration_key VARCHAR(100) PRIMARY KEY, completed_at BIGINT NOT NULL
		) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
	}
	for _, statement := range statements {
		if _, err := database.Exec(statement); err != nil {
			return err
		}
	}
	if err := ensureMariaDBColumn(database, "admin_sessions", "user_id", "VARCHAR(64) NULL AFTER token_hash"); err != nil {
		return err
	}
	for _, table := range []string{"sessions", "admin_sessions"} {
		if err := ensureMariaDBColumn(database, table, "refresh_hash", "CHAR(64) NOT NULL DEFAULT ''"); err != nil {
			return err
		}
	}
	for _, table := range []string{"users", "sessions", "admin_sessions", "invite_codes", "user_maps", "broadcast_maps"} {
		if err := ensureMariaDBColumn(database, table, "deleted_at", "BIGINT NOT NULL DEFAULT 0"); err != nil {
			return err
		}
	}
	if err := ensureMariaDBColumn(database, "users", "avatar_data", "MEDIUMTEXT NULL"); err != nil {
		return err
	}
	if err := ensureMariaDBColumn(database, "user_maps", "color_settings", "TEXT NULL"); err != nil {
		return err
	}
	if err := ensureMariaDBColumn(database, "user_maps", "color_updated_at", "BIGINT NOT NULL DEFAULT 0"); err != nil {
		return err
	}
	var count int
	if err := database.QueryRow("SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA=DATABASE() AND TABLE_NAME='user_maps' AND CONSTRAINT_NAME='user_maps_user_fk'").Scan(&count); err != nil {
		return err
	}
	if count > 0 {
		_, err := database.Exec("ALTER TABLE user_maps DROP FOREIGN KEY user_maps_user_fk")
		return err
	}
	return nil
}

func ensureMariaDBColumn(database *sql.DB, table, column, definition string) error {
	var count int
	if err := database.QueryRow(`SELECT COUNT(*) FROM information_schema.COLUMNS
		WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=?`, table, column).Scan(&count); err != nil {
		return err
	}
	if count > 0 {
		return nil
	}
	_, err := database.Exec("ALTER TABLE " + table + " ADD COLUMN " + column + " " + definition)
	return err
}
