package noteatlas

import (
	"database/sql"
	"errors"
	"fmt"
	"log"
	"os"
	"strings"
	"time"
)

type importedUser struct {
	id, username, usernameKey, salt, passwordHash, role string
	createdAt                                           int64
	disabled                                            int
}

// 兼容旧部署的首次导入，通过 migration_state 区分已完成的迁移。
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
	if err = rebuildAnnotationIndex(tx); err != nil {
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
