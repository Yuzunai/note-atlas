package noteatlas

import (
	"database/sql"
	"net/http"
	"strconv"
	"strings"
)

type annotationPage struct {
	Items []annotationSummary `json:"items"`
	Page  int                 `json:"page"`
	Total int                 `json:"total"`
}

func readAnnotationList(w http.ResponseWriter, r *http.Request, current user) {
	params := r.URL.Query()
	page, size := 1, 10
	var err error
	if params.Has("page") {
		page, err = strconv.Atoi(params.Get("page"))
	}
	if err == nil && params.Has("pageSize") {
		size, err = strconv.Atoi(params.Get("pageSize"))
	}
	if err != nil || page < 1 || size < 1 || size > 100 {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "分页参数不正确"})
		return
	}
	result, err := queryAnnotationPage(r, current, strings.TrimSpace(params.Get("q")), page, size)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "读取标注列表失败"})
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func queryAnnotationPage(r *http.Request, current user, search string, page, size int) (annotationPage, error) {
	result := annotationPage{Items: make([]annotationSummary, 0, size)}
	// 管理员的同 ID 个人标注优先，即使搜索词只匹配广播版本。
	filter := "a.owner IN (SELECT user_id FROM user_maps WHERE user_id=? AND deleted_at=0)"
	args := []any{current.ID}
	if current.Role == "admin" {
		filter += ` OR (a.owner='' AND EXISTS (SELECT 1 FROM broadcast_maps WHERE id=1 AND deleted_at=0) AND NOT EXISTS (
			SELECT 1 FROM annotation_list p JOIN user_maps m ON m.user_id=p.owner
			WHERE p.owner=? AND m.deleted_at=0 AND p.annotation_id=a.annotation_id))`
		args = append(args, current.ID)
	}
	where := " FROM annotation_list a WHERE (" + filter + ")"
	if search != "" {
		where += " AND INSTR(a.search_text,?)>0"
		args = append(args, strings.ToLower(search))
	}
	ctx := r.Context()
	tx, err := db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return result, err
	}
	defer tx.Rollback()
	if err = tx.QueryRowContext(ctx, "SELECT COUNT(*)"+where, args...).Scan(&result.Total); err != nil {
		return result, err
	}
	result.Page = min(page, max(1, (result.Total+size-1)/size))
	order := " ORDER BY a.position"
	if current.Role == "admin" {
		order = " ORDER BY a.owner='', a.position"
	}
	rows, err := tx.QueryContext(ctx, "SELECT a.annotation_id,a.title,a.note,a.color,a.kind,a.owner=''"+where+order+" LIMIT ? OFFSET ?", append(args, size, (result.Page-1)*size)...)
	if err != nil {
		return result, err
	}
	defer rows.Close()
	for rows.Next() {
		var item annotationSummary
		if err := rows.Scan(&item.ID, &item.Title, &item.Note, &item.Color, &item.Type, &item.Broadcast); err != nil {
			return result, err
		}
		result.Items = append(result.Items, item)
	}
	if err = rows.Err(); err != nil {
		return result, err
	}
	return result, tx.Commit()
}
