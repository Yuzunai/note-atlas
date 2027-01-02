package noteatlas

import (
	"database/sql"
	"encoding/json"
	"strings"
	"time"
)

// 空 owner 表示公共广播。position 保留原始顺序，也允许旧数据缺少 ID。
const broadcastOwner = ""

type annotationSummary struct {
	ID        string `json:"id"`
	Title     string `json:"title"`
	Note      string `json:"note"`
	Color     string `json:"color"`
	Type      string `json:"type"`
	Broadcast bool   `json:"broadcast,omitempty"`
}

func summarizeAnnotation(raw json.RawMessage) annotationSummary {
	var item struct {
		annotationSummary
		Tag string `json:"tag"`
	}
	_ = json.Unmarshal(raw, &item)
	summary := item.annotationSummary
	summary.Broadcast = false
	summary.Title = strings.TrimSpace(summary.Title)
	var label, color string
	switch item.Tag {
	case "good":
		label, color = "好送", "#25865b"
	case "hard":
		label, color = "不好送", "#d94f45"
	case "stairs":
		label, color = "要爬楼", "#d88a12"
	}
	if summary.Color == "" {
		summary.Color = color
	}
	if summary.Title == "" {
		summary.Title = label
	}
	if summary.Title == "" {
		summary.Title = summary.kindLabel()
	}
	return summary
}

func (s annotationSummary) kindLabel() string {
	switch s.Type {
	case "area":
		return "区域"
	case "building":
		return "楼栋"
	default:
		return "地点"
	}
}

// 只写入摘要有变化的位置。拖动、调整轮廓和单条编辑不会重写整个列表。
func updateAnnotationIndex(tx *sql.Tx, owner string, old, items []json.RawMessage) error {
	if len(old) == 0 {
		if _, err := tx.Exec("DELETE FROM annotation_list WHERE owner=?", owner); err != nil {
			return err
		}
	} else if len(items) < len(old) {
		if _, err := tx.Exec("DELETE FROM annotation_list WHERE owner=? AND position>=?", owner, len(items)); err != nil {
			return err
		}
	}
	args := make([]any, 0, 800)
	for i, raw := range items {
		s := summarizeAnnotation(raw)
		if i < len(old) && s == summarizeAnnotation(old[i]) {
			continue
		}
		search := strings.ToLower(s.Title + " " + s.Note + " " + s.kindLabel())
		args = append(args, owner, i, s.ID, s.Title, s.Note, s.Color, s.Type, search)
		if len(args) == 800 {
			if err := saveSummaries(tx, args, len(old) > 0); err != nil {
				return err
			}
			args = args[:0]
		}
	}
	if len(args) > 0 {
		return saveSummaries(tx, args, len(old) > 0)
	}
	return nil
}

func saveSummaries(tx *sql.Tx, args []any, upsert bool) error {
	query := "INSERT INTO annotation_list(owner,position,annotation_id,title,note,color,kind,search_text) VALUES " +
		strings.Repeat("(?,?,?,?,?,?,?,?),", len(args)/8-1) + "(?,?,?,?,?,?,?,?)"
	// 切库时源库和目标库可能使用不同驱动，重建只插入新行。
	if !upsert {
		_, err := tx.Exec(query, args...)
		return err
	}
	if dbDriver == "mysql" {
		query += ` ON DUPLICATE KEY UPDATE annotation_id=VALUES(annotation_id),title=VALUES(title),
			note=VALUES(note),color=VALUES(color),kind=VALUES(kind),search_text=VALUES(search_text)`
	} else {
		query += ` ON CONFLICT(owner,position) DO UPDATE SET annotation_id=excluded.annotation_id,title=excluded.title,
			note=excluded.note,color=excluded.color,kind=excluded.kind,search_text=excluded.search_text`
	}
	_, err := tx.Exec(query, args...)
	return err
}

// 首次升级和切库时从原始地图重建派生数据。标记和数据在同一事务提交。
func initializeAnnotationIndex(database *sql.DB) error {
	tx, err := database.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var ready int
	if err = tx.QueryRow("SELECT COUNT(*) FROM migration_state WHERE migration_key='annotation-list-v1'").Scan(&ready); err != nil || ready > 0 {
		return err
	}
	if err = rebuildAnnotationIndex(tx); err != nil {
		return err
	}
	return tx.Commit()
}

func rebuildAnnotationIndex(tx *sql.Tx) error {
	if _, err := tx.Exec("DELETE FROM annotation_list"); err != nil {
		return err
	}
	rows, err := tx.Query("SELECT user_id FROM user_maps WHERE deleted_at=0")
	if err != nil {
		return err
	}
	var owners []string
	for rows.Next() {
		var owner string
		if err := rows.Scan(&owner); err != nil {
			rows.Close()
			return err
		}
		owners = append(owners, owner)
	}
	if err := rows.Close(); err != nil {
		return err
	}
	if err := rows.Err(); err != nil {
		return err
	}
	for _, owner := range owners {
		row := tx.QueryRow("SELECT annotations_json FROM user_maps WHERE user_id=? AND deleted_at=0", owner)
		if err := indexStoredMap(tx, owner, row); err != nil {
			return err
		}
	}
	row := tx.QueryRow("SELECT annotations_json FROM broadcast_maps WHERE id=1 AND deleted_at=0")
	if err := indexStoredMap(tx, broadcastOwner, row); err != nil {
		return err
	}
	if _, err := tx.Exec("DELETE FROM migration_state WHERE migration_key='annotation-list-v1'"); err != nil {
		return err
	}
	_, err = tx.Exec("INSERT INTO migration_state(migration_key,completed_at) VALUES('annotation-list-v1',?)", time.Now().UnixMilli())
	return err
}

func indexStoredMap(tx *sql.Tx, owner string, row *sql.Row) error {
	var raw string
	if err := row.Scan(&raw); err == sql.ErrNoRows {
		return nil
	} else if err != nil {
		return err
	}
	var items []json.RawMessage
	if err := json.Unmarshal([]byte(raw), &items); err != nil {
		return err
	}
	return updateAnnotationIndex(tx, owner, nil, items)
}
