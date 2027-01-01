package noteatlas

import (
	"fmt"
	"os"
)

// ImportIdentity copies accounts and invitations from the configured legacy database.
func ImportIdentity(target string) error {
	file, err := os.OpenFile(target, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return fmt.Errorf("目标文件必须不存在: %w", err)
	}
	file.Close()
	if err = openDatabase(); err != nil {
		return err
	}
	defer db.Close()
	dest, err := migrationSQLite(target)
	if err != nil {
		return err
	}
	defer dest.Close()
	srcTx, err := db.Begin()
	if err != nil {
		return err
	}
	defer srcTx.Rollback()
	dstTx, err := dest.Begin()
	if err != nil {
		return err
	}
	defer dstTx.Rollback()
	for _, table := range identityTables {
		if table.name != "users" && table.name != "invite_codes" {
			continue
		}
		if err = copyMigrationTable(srcTx, dstTx, table.name, table.columns); err != nil {
			return err
		}
	}
	if err = dstTx.Commit(); err != nil {
		return err
	}
	return nil
}
