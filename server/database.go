package fieldmap

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log"
	"net"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/go-sql-driver/mysql"
	_ "modernc.org/sqlite"
)

var dbDriver string

func openDatabase() error {
	driver := strings.ToLower(envOr("DATABASE_DRIVER", "sqlite"))
	if driver == "mariadb" || driver == "mysql" {
		return openMariaDB()
	}
	if driver != "sqlite" {
		return fmt.Errorf("unsupported DATABASE_DRIVER %q", driver)
	}
	dbDriver = "sqlite"
	filename := os.Getenv("DATABASE_PATH")
	if filename == "" {
		if projectRoot := os.Getenv("FIELDMAP_ROOT"); projectRoot != "" {
			filename = filepath.Join(projectRoot, "data", "fieldmap.sqlite")
			var err error
			filename, err = filepath.Abs(filename)
			if err != nil {
				return err
			}
		} else {
			filename = filepath.Join("data", "fieldmap.sqlite")
		}
	}
	filename = resolveConfigPath(filename)
	if err := os.MkdirAll(filepath.Dir(filename), 0750); err != nil {
		return err
	}
	var err error
	db, err = sql.Open("sqlite", filename)
	if err != nil {
		return err
	}
	db.SetMaxOpenConns(1)
	if _, err = db.Exec(`PRAGMA foreign_keys = ON`); err != nil {
		return err
	}
	if _, err = db.Exec(`PRAGMA journal_mode = WAL`); err != nil {
		return err
	}
	if err = initializeSQLiteSchema(db); err != nil {
		return err
	}
	return nil
}

func openMariaDB() error {
	dbDriver = "mysql"
	if err := connectMariaDB(); err != nil {
		return err
	}
	if err := initializeMariaDBSchema(db); err != nil {
		return err
	}
	return importSQLiteOnce(db)
}

func connectMariaDB() error {
	port := envOr("DB_PORT", "3306")
	cfg := mysql.Config{
		User:                 envOr("DB_USER", "fieldmap_app"),
		Passwd:               os.Getenv("DB_PASSWORD"),
		Net:                  "tcp",
		Addr:                 net.JoinHostPort(envOr("DB_HOST", "127.0.0.1"), port),
		DBName:               envOr("DB_NAME", "fieldmap"),
		ParseTime:            true,
		AllowNativePasswords: true,
		Params:               map[string]string{"charset": "utf8mb4"},
	}
	var err error
	db, err = sql.Open("mysql", cfg.FormatDSN())
	if err != nil {
		return err
	}
	db.SetMaxOpenConns(16)
	db.SetMaxIdleConns(8)
	ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
	defer cancel()
	for {
		if err = db.PingContext(ctx); err == nil {
			break
		}
		select {
		case <-ctx.Done():
			return fmt.Errorf("connect to MariaDB: %w", err)
		case <-time.After(time.Second):
		}
	}
	return nil
}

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
	for _, table := range []string{"users", "sessions", "admin_sessions", "invite_codes", "user_maps", "broadcast_maps"} {
		if err = ensureSQLiteColumn(database, table, "deleted_at", "INTEGER NOT NULL DEFAULT 0"); err != nil {
			return err
		}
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

type importedUser struct {
	id, username, usernameKey, salt, passwordHash, role string
	createdAt                                           int64
	disabled                                            int
}

func importSQLiteOnce(database *sql.DB) error {
	var completed int
	err := database.QueryRow("SELECT 1 FROM migration_state WHERE migration_key='sqlite-to-mariadb-v1'").Scan(&completed)
	if err == nil {
		return nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	sourcePath := os.Getenv("SQLITE_IMPORT_PATH")
	if sourcePath == "" {
		return nil
	}
	sourcePath = resolveConfigPath(sourcePath)
	if _, err = os.Stat(sourcePath); err != nil {
		legacyPath := os.Getenv("SQLITE_LEGACY_PATH")
		if legacyPath == "" {
			return nil
		}
		legacyPath = resolveConfigPath(legacyPath)
		if _, legacyErr := os.Stat(legacyPath); legacyErr != nil {
			return nil
		}
		sourcePath = legacyPath
	}
	source, err := sql.Open("sqlite", sourcePath)
	if err != nil {
		return fmt.Errorf("open SQLite source: %w", err)
	}
	defer source.Close()
	users, err := readSQLiteUsers(source)
	if err != nil {
		return err
	}
	maps, err := readSQLiteMaps(source)
	if err != nil {
		return err
	}
	sessions, err := readSQLiteSessions(source)
	if err != nil {
		return err
	}
	tx, err := database.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	importedIDs := make(map[string]bool, len(users))
	for _, account := range users {
		if account.usernameKey == "admin" {
			continue
		}
		_, err = tx.Exec(`INSERT IGNORE INTO users
			(id,username,username_key,password_salt,password_hash,created_at,role,disabled)
			VALUES(?,?,?,?,?,?,?,?)`, account.id, account.username, account.usernameKey,
			account.salt, account.passwordHash, account.createdAt, account.role, account.disabled)
		if err != nil {
			return fmt.Errorf("import user: %w", err)
		}
		importedIDs[account.id] = true
	}
	for _, session := range sessions {
		if !importedIDs[session.userID] {
			continue
		}
		_, err = tx.Exec("INSERT IGNORE INTO sessions(token_hash,user_id,expires_at,created_at) VALUES(?,?,?,?)", session.tokenHash, session.userID, session.expiresAt, session.createdAt)
		if err != nil {
			return fmt.Errorf("import session: %w", err)
		}
	}
	for _, row := range maps {
		if !importedIDs[row.userID] {
			continue
		}
		_, err = tx.Exec("INSERT IGNORE INTO user_maps(user_id,annotations_json,updated_at,color_settings,color_updated_at) VALUES(?,?,?,?,?)", row.userID, row.annotations, row.updatedAt, row.colors, row.colorUpdated)
		if err != nil {
			return fmt.Errorf("import map: %w", err)
		}
	}
	_, err = tx.Exec("INSERT INTO migration_state(migration_key,completed_at) VALUES(?,?)", "sqlite-to-mariadb-v1", time.Now().UnixMilli())
	if err != nil {
		return err
	}
	if err = tx.Commit(); err != nil {
		return err
	}
	log.Printf("SQLite migration completed: %d users, %d maps and %d sessions copied", len(importedIDs), len(maps), len(sessions))
	return nil
}

func readSQLiteUsers(source *sql.DB) ([]importedUser, error) {
	columns := map[string]bool{}
	rows, err := source.Query("PRAGMA table_info(users)")
	if err != nil {
		return nil, fmt.Errorf("read SQLite users schema: %w", err)
	}
	for rows.Next() {
		var index, notNull, primaryKey int
		var name, dataType string
		var defaultValue any
		if err = rows.Scan(&index, &name, &dataType, &notNull, &defaultValue, &primaryKey); err != nil {
			rows.Close()
			return nil, err
		}
		columns[name] = true
	}
	if err = rows.Err(); err != nil {
		rows.Close()
		return nil, err
	}
	rows.Close()
	roleExpr, disabledExpr := "'user'", "0"
	if columns["role"] {
		roleExpr = "role"
	}
	if columns["disabled"] {
		disabledExpr = "disabled"
	}
	rows, err = source.Query("SELECT id,username,username_key,password_salt,password_hash,created_at," + roleExpr + "," + disabledExpr + " FROM users")
	if err != nil {
		return nil, fmt.Errorf("read SQLite users: %w", err)
	}
	defer rows.Close()
	var users []importedUser
	for rows.Next() {
		var account importedUser
		if err = rows.Scan(&account.id, &account.username, &account.usernameKey, &account.salt, &account.passwordHash, &account.createdAt, &account.role, &account.disabled); err != nil {
			return nil, err
		}
		users = append(users, account)
	}
	return users, rows.Err()
}

type importedSession struct {
	tokenHash, userID    string
	expiresAt, createdAt int64
}

func readSQLiteSessions(source *sql.DB) ([]importedSession, error) {
	rows, err := source.Query("SELECT token_hash,user_id,expires_at,created_at FROM sessions")
	if err != nil {
		if isMissingSQLiteTable(err) {
			return nil, nil
		}
		return nil, err
	}
	defer rows.Close()
	var sessions []importedSession
	for rows.Next() {
		var row importedSession
		if err = rows.Scan(&row.tokenHash, &row.userID, &row.expiresAt, &row.createdAt); err != nil {
			return nil, err
		}
		sessions = append(sessions, row)
	}
	return sessions, rows.Err()
}

type importedMap struct {
	userID, annotations string
	updatedAt           int64
	colors              sql.NullString
	colorUpdated        int64
}

func readSQLiteMaps(source *sql.DB) ([]importedMap, error) {
	rows, err := source.Query("SELECT user_id,annotations_json,updated_at,color_settings,color_updated_at FROM user_maps")
	if err != nil && strings.Contains(strings.ToLower(err.Error()), "no such column") {
		rows, err = source.Query("SELECT user_id,annotations_json,updated_at,NULL,0 FROM user_maps")
	}
	if err != nil {
		if isMissingSQLiteTable(err) {
			return nil, nil
		}
		return nil, err
	}
	defer rows.Close()
	var maps []importedMap
	for rows.Next() {
		var row importedMap
		if err = rows.Scan(&row.userID, &row.annotations, &row.updatedAt, &row.colors, &row.colorUpdated); err != nil {
			return nil, err
		}
		maps = append(maps, row)
	}
	return maps, rows.Err()
}

func isMissingSQLiteTable(err error) bool {
	return err != nil && strings.Contains(strings.ToLower(err.Error()), "no such table")
}
