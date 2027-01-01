package noteatlas

import "database/sql"

// Map records reference identity IDs across databases.
func detachSQLiteMaps(db *sql.DB) error {
	rows, err := db.Query("PRAGMA foreign_key_list(user_maps)")
	if err != nil {
		return err
	}
	hasKey := rows.Next()
	rows.Close()
	if !hasKey {
		return nil
	}
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for _, query := range []string{
		"CREATE TABLE user_maps_detached (user_id TEXT PRIMARY KEY, annotations_json TEXT NOT NULL DEFAULT '[]', updated_at INTEGER NOT NULL, deleted_at INTEGER NOT NULL DEFAULT 0, color_settings TEXT NULL, color_updated_at INTEGER NOT NULL DEFAULT 0)",
		"INSERT INTO user_maps_detached SELECT user_id,annotations_json,updated_at,deleted_at,color_settings,color_updated_at FROM user_maps",
		"DROP TABLE user_maps",
		"ALTER TABLE user_maps_detached RENAME TO user_maps",
	} {
		if _, err = tx.Exec(query); err != nil {
			return err
		}
	}
	return tx.Commit()
}
