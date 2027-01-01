package fieldmap

import (
	"context"
	"database/sql"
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
