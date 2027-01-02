package noteatlas

import (
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"time"
)

type mapRequest struct {
	Annotations []json.RawMessage `json:"annotations"`
}

type mapResponse struct {
	Annotations          []json.RawMessage `json:"annotations"`
	UpdatedAt            int64             `json:"updatedAt"`
	BroadcastAnnotations []json.RawMessage `json:"broadcastAnnotations"`
	BroadcastUpdatedAt   int64             `json:"broadcastUpdatedAt"`
	ColorSettings        *colorSettings    `json:"colorSettings"`
	ColorUpdatedAt       int64             `json:"colorUpdatedAt"`
}

func readMap(w http.ResponseWriter, current user) {
	var raw string
	var updated int64
	err := db.QueryRow("SELECT annotations_json,updated_at FROM user_maps WHERE deleted_at=0 AND user_id=?", current.ID).Scan(&raw, &updated)
	if errors.Is(err, sql.ErrNoRows) {
		raw = "[]"
		updated = 0
	} else if err != nil {
		writeJSON(w, 500, map[string]string{"error": "读取账号标注失败"})
		return
	}
	var annotations []json.RawMessage
	if err = json.Unmarshal([]byte(raw), &annotations); err != nil {
		writeJSON(w, 500, map[string]string{"error": "账号标注数据无法读取"})
		return
	}
	if annotations == nil {
		annotations = []json.RawMessage{}
	}
	broadcast, broadcastUpdated, _, broadcastErr := readBroadcastAnnotations()
	if broadcastErr != nil {
		writeJSON(w, 500, map[string]string{"error": "读取广播标注失败"})
		return
	}
	var settingsRaw sql.NullString
	var colorUpdated int64
	err = db.QueryRow("SELECT color_settings,color_updated_at FROM user_maps WHERE user_id=? AND deleted_at=0", current.ID).Scan(&settingsRaw, &colorUpdated)
	if err != nil && err != sql.ErrNoRows {
		writeJSON(w, 500, map[string]string{"error": "读取颜色设置失败"})
		return
	}
	var settings *colorSettings
	if settingsRaw.Valid {
		if err = json.Unmarshal([]byte(settingsRaw.String), &settings); err != nil {
			writeJSON(w, 500, map[string]string{"error": "读取颜色设置失败"})
			return
		}
	}
	writeJSON(w, http.StatusOK, mapResponse{Annotations: annotations, UpdatedAt: updated, BroadcastAnnotations: broadcast, BroadcastUpdatedAt: broadcastUpdated, ColorSettings: settings, ColorUpdatedAt: colorUpdated})
}

func annotationID(raw json.RawMessage) string {
	var item struct {
		ID string `json:"id"`
	}
	_ = json.Unmarshal(raw, &item)
	return item.ID
}

func annotationIDs(items []json.RawMessage) map[string]bool {
	ids := make(map[string]bool)
	for _, item := range items {
		if id := annotationID(item); id != "" {
			ids[id] = true
		}
	}
	return ids
}

// 客户端提交标注全集。通过新旧 ID 的差集，找出需要同步移除的广播。
func writeMap(w http.ResponseWriter, r *http.Request, current user) {
	var req mapRequest
	if err := decodeJSON(w, r, 5*1024*1024, &req); err != nil {
		writeError(w, err)
		return
	}
	if req.Annotations == nil || len(req.Annotations) > 10000 {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "标注数据格式不正确"})
		return
	}
	raw, err := json.Marshal(req.Annotations)
	if err != nil {
		writeJSON(w, 400, map[string]string{"error": "标注数据格式不正确"})
		return
	}
	query := `INSERT INTO user_maps(user_id,annotations_json,updated_at) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET annotations_json=excluded.annotations_json,updated_at=excluded.updated_at,deleted_at=0`
	if dbDriver == "mysql" {
		query = `INSERT INTO user_maps(user_id,annotations_json,updated_at) VALUES(?,?,?) ON DUPLICATE KEY UPDATE annotations_json=VALUES(annotations_json),updated_at=VALUES(updated_at),deleted_at=0`
	}
	tx, err := db.Begin()
	if err != nil {
		writeJSON(w, 500, map[string]string{"error": "同步保存失败"})
		return
	}
	defer tx.Rollback()
	var oldRaw string
	var previous int64
	oldQuery := "SELECT annotations_json,updated_at FROM user_maps WHERE user_id=? AND deleted_at=0"
	if dbDriver == "mysql" {
		oldQuery += " FOR UPDATE"
	}
	err = tx.QueryRow(oldQuery, current.ID).Scan(&oldRaw, &previous)
	updated := max(time.Now().UnixMilli(), previous+1)
	if err != nil && err != sql.ErrNoRows {
		writeJSON(w, 500, map[string]string{"error": "同步保存失败"})
		return
	}
	remaining := annotationIDs(req.Annotations)
	var old []json.RawMessage
	_ = json.Unmarshal([]byte(oldRaw), &old)
	removed := annotationIDs(old)
	for id := range remaining {
		delete(removed, id)
	}
	if current.Role == "admin" && len(removed) > 0 {
		var publicRaw string
		var publicTime int64
		// 锁定广播行，确保删除使用的版本和标注与随后更新的记录一致。
		publicQuery := "SELECT annotations_json,updated_at FROM broadcast_maps WHERE id=1 AND deleted_at=0"
		if dbDriver == "mysql" {
			publicQuery += " FOR UPDATE"
		}
		err = tx.QueryRow(publicQuery).Scan(&publicRaw, &publicTime)
		if err != nil && err != sql.ErrNoRows {
			writeJSON(w, 500, map[string]string{"error": "同步保存失败"})
			return
		}
		var public []json.RawMessage
		if json.Unmarshal([]byte(publicRaw), &public) == nil {
			kept := make([]json.RawMessage, 0, len(public))
			for _, item := range public {
				id := annotationID(item)
				if !removed[id] {
					kept = append(kept, item)
				}
			}
			if len(kept) != len(public) {
				bytes, _ := json.Marshal(kept)
				if updated <= publicTime {
					updated = publicTime + 1
				}
				if err = updateAnnotationIndex(tx, broadcastOwner, public, kept); err != nil {
					writeJSON(w, 500, map[string]string{"error": "同步保存失败"})
					return
				}
				if _, err = tx.Exec("UPDATE broadcast_maps SET annotations_json=?,updated_at=? WHERE id=1 AND deleted_at=0", string(bytes), updated); err != nil {
					writeJSON(w, 500, map[string]string{"error": "同步保存失败"})
					return
				}
			}
		}
	}
	if _, err = tx.Exec(query, current.ID, string(raw), updated); err != nil {
		writeJSON(w, 500, map[string]string{"error": "同步保存失败"})
		return
	}
	if err = updateAnnotationIndex(tx, current.ID, old, req.Annotations); err == nil {
		err = tx.Commit()
	}
	if err != nil {
		writeJSON(w, 500, map[string]string{"error": "同步保存失败"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]int64{"updatedAt": updated})
}
