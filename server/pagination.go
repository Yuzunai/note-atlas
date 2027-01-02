package noteatlas

import (
	"database/sql"
	"net/http"
	"strconv"
)

func pageParams(w http.ResponseWriter, r *http.Request, defaultSize int) (int, int, bool) {
	params := r.URL.Query()
	page, size := 1, defaultSize
	var err error
	if params.Has("page") {
		page, err = strconv.Atoi(params.Get("page"))
	}
	if err == nil && params.Has("pageSize") {
		size, err = strconv.Atoi(params.Get("pageSize"))
	}
	if err != nil || page < 1 || size < 1 || size > 100 {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "分页参数不正确"})
		return 0, 0, false
	}
	return page, size, true
}

func lastAvailablePage(page, size, total int) int {
	return min(page, max(1, (total+size-1)/size))
}

// 表名、列名和排序键均由后台路由指定，页码和页大小通过参数绑定。
func listAdminRecords[T any](w http.ResponseWriter, r *http.Request, key, table, columns, orderKey string, scan func(*sql.Rows) (T, error)) {
	page, size, ok := pageParams(w, r, 20)
	if !ok {
		return
	}
	ctx := r.Context()
	tx, err := db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		writeJSON(w, 500, map[string]string{"error": "读取列表失败"})
		return
	}
	defer tx.Rollback()
	var total int
	where := " FROM " + table + " WHERE deleted_at=0"
	if err = tx.QueryRowContext(ctx, "SELECT COUNT(*)"+where).Scan(&total); err != nil {
		writeJSON(w, 500, map[string]string{"error": "读取列表失败"})
		return
	}
	page = lastAvailablePage(page, size, total)
	rows, err := tx.QueryContext(ctx, "SELECT "+columns+where+" ORDER BY created_at DESC,"+orderKey+" DESC LIMIT ? OFFSET ?", size, (page-1)*size)
	if err != nil {
		writeJSON(w, 500, map[string]string{"error": "读取列表失败"})
		return
	}
	defer rows.Close()
	items := make([]T, 0, size)
	for rows.Next() {
		item, err := scan(rows)
		if err != nil {
			writeJSON(w, 500, map[string]string{"error": "读取列表失败"})
			return
		}
		items = append(items, item)
	}
	if rows.Err() != nil || tx.Commit() != nil {
		writeJSON(w, 500, map[string]string{"error": "读取列表失败"})
		return
	}
	writeJSON(w, 200, map[string]any{key: items, "page": page, "total": total})
}
