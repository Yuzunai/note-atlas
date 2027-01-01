package noteatlas

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/go-sql-driver/mysql"
	_ "modernc.org/sqlite"
)

var dbDriver string

func sqlitePath() (string, error) {
	if filename := os.Getenv("DATABASE_PATH"); filename != "" {
		return resolveConfigPath(filename), nil
	}
	root := envOr("NOTE_ATLAS_ROOT", envOr("FIELDMAP_ROOT", configDir))
	dir, err := filepath.Abs(filepath.Join(root, "data"))
	if err != nil {
		return "", err
	}
	filename := filepath.Join(dir, "note-atlas.sqlite")
	// 已有部署继续使用原库，避免升级后创建空库。
	if _, err := os.Stat(filename); errors.Is(err, os.ErrNotExist) {
		legacy := filepath.Join(dir, "fieldmap.sqlite")
		if _, err := os.Stat(legacy); err == nil {
			return legacy, nil
		} else if !errors.Is(err, os.ErrNotExist) {
			return "", err
		}
	} else if err != nil {
		return "", err
	}
	return filename, nil
}

// 按配置选择驱动。SQLite 使用单连接，确保连接级 PRAGMA 设置持续生效。
func openDatabase() error {
	driver := strings.ToLower(envOr("DATABASE_DRIVER", "sqlite"))
	if driver == "mariadb" || driver == "mysql" {
		return openMariaDB()
	}
	if driver != "sqlite" {
		return fmt.Errorf("unsupported DATABASE_DRIVER %q", driver)
	}
	dbDriver = "sqlite"
	filename, err := sqlitePath()
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(filename), 0750); err != nil {
		return err
	}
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
		User:                 envOr("DB_USER", "note_atlas_app"),
		Passwd:               os.Getenv("DB_PASSWORD"),
		Net:                  "tcp",
		Addr:                 net.JoinHostPort(envOr("DB_HOST", "127.0.0.1"), port),
		DBName:               envOr("DB_NAME", "note_atlas"),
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
