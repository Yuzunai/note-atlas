package noteatlas

import (
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"time"
)

func readBroadcastAnnotations() ([]json.RawMessage, int64, string, error) {
	var raw, updatedBy string
	var updatedAt int64
	if redisClient != nil {
		err := db.QueryRow("SELECT updated_at,updated_by FROM broadcast_maps WHERE deleted_at=0 AND id=1").Scan(&updatedAt, &updatedBy)
		if errors.Is(err, sql.ErrNoRows) {
			return []json.RawMessage{}, 0, "", nil
		}
		if err != nil {
			return nil, 0, "", err
		}
		if annotations := cachedBroadcast(updatedAt); annotations != nil {
			return annotations, updatedAt, updatedBy, nil
		}
	}
	err := db.QueryRow("SELECT annotations_json,updated_at,updated_by FROM broadcast_maps WHERE deleted_at=0 AND id=1").Scan(&raw, &updatedAt, &updatedBy)
	if errors.Is(err, sql.ErrNoRows) {
		return []json.RawMessage{}, 0, "", nil
	}
	if err != nil {
		return nil, 0, "", err
	}
	var annotations []json.RawMessage
	if err = json.Unmarshal([]byte(raw), &annotations); err != nil {
		return nil, 0, "", err
	}
	if annotations == nil {
		annotations = []json.RawMessage{}
	}
	if redisClient != nil {
		// 回填使用与标注同一次查询的版本，避免并发写入时混用版本。
		cacheBroadcast(updatedAt, raw)
	}
	return annotations, updatedAt, updatedBy, nil
}

// 广播以整份标注列表为单位替换。
func writeBroadcastAnnotations(w http.ResponseWriter, r *http.Request, current user) {
	var request mapRequest
	if err := decodeJSON(w, r, 5*1024*1024, &request); err != nil {
		writeError(w, err)
		return
	}
	if request.Annotations == nil || len(request.Annotations) > 10000 {
		writeJSON(w, 400, map[string]string{"error": "广播标注格式不正确"})
		return
	}
	raw, err := json.Marshal(request.Annotations)
	if err != nil {
		writeJSON(w, 400, map[string]string{"error": "广播标注格式不正确"})
		return
	}
	query := `INSERT INTO broadcast_maps(id,annotations_json,updated_at,updated_by) VALUES(1,?,?,?)
		ON CONFLICT(id) DO UPDATE SET annotations_json=excluded.annotations_json,
		updated_at=MAX(broadcast_maps.updated_at+1,excluded.updated_at),updated_by=excluded.updated_by,deleted_at=0`
	if dbDriver == "mysql" {
		query = `INSERT INTO broadcast_maps(id,annotations_json,updated_at,updated_by) VALUES(1,?,?,?)
			ON DUPLICATE KEY UPDATE annotations_json=VALUES(annotations_json),
			updated_at=GREATEST(updated_at+1,VALUES(updated_at)),updated_by=VALUES(updated_by),deleted_at=0`
	}
	err = saveBroadcast(query, string(raw), current.ID, request.Annotations)
	if err != nil {
		writeJSON(w, 500, map[string]string{"error": "保存广播标注失败"})
		return
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func saveBroadcast(query, raw, userID string, items []json.RawMessage) error {
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err = tx.Exec(query, raw, time.Now().UnixMilli(), userID); err != nil {
		return err
	}
	if err = updateAnnotationIndex(tx, broadcastOwner, nil, items); err != nil {
		return err
	}
	return tx.Commit()
}
