package noteatlas

import (
	"database/sql"
	"errors"
	"net/http"
	"net/url"
	"strings"
	"time"
)

type adminUserRecord struct {
	ID        string `json:"id"`
	Username  string `json:"username"`
	Role      string `json:"role"`
	Disabled  bool   `json:"disabled"`
	CreatedAt int64  `json:"createdAt"`
}

func handleAdminAPI(w http.ResponseWriter, r *http.Request, current user) {
	switch r.URL.Path {
	case "/api/admin/users":
		if r.Method == http.MethodGet {
			listAdminUsers(w)
			return
		}
	case "/api/admin/invites":
		switch r.Method {
		case http.MethodGet:
			listInvites(w)
			return
		case http.MethodPost:
			createInvite(w, r, current)
			return
		}

	}
	if strings.HasPrefix(r.URL.Path, "/api/admin/users/") {
		manageAdminUser(w, r, current, strings.TrimPrefix(r.URL.Path, "/api/admin/users/"))
		return
	}
	if strings.HasPrefix(r.URL.Path, "/api/admin/invites/") && strings.HasSuffix(r.URL.Path, "/purge") && r.Method == http.MethodDelete {
		code := strings.TrimSuffix(strings.TrimPrefix(r.URL.Path, "/api/admin/invites/"), "/purge")
		deleteRevokedInvite(w, code)
		return
	}
	if strings.HasPrefix(r.URL.Path, "/api/admin/invites/") && r.Method == http.MethodDelete {
		revokeInvite(w, r, strings.TrimPrefix(r.URL.Path, "/api/admin/invites/"))
		return
	}
	writeJSON(w, http.StatusNotFound, map[string]string{"error": "后台接口不存在"})
}

func listAdminUsers(w http.ResponseWriter) {
	rows, err := db.Query("SELECT id,username,role,disabled,created_at FROM users WHERE deleted_at=0 ORDER BY created_at DESC")
	if err != nil {
		writeJSON(w, 500, map[string]string{"error": "读取用户列表失败"})
		return
	}
	defer rows.Close()
	users := make([]adminUserRecord, 0)
	for rows.Next() {
		var item adminUserRecord
		var disabled int
		if err = rows.Scan(&item.ID, &item.Username, &item.Role, &disabled, &item.CreatedAt); err != nil {
			writeJSON(w, 500, map[string]string{"error": "读取用户列表失败"})
			return
		}
		item.Disabled = disabled != 0
		users = append(users, item)
	}
	if err = rows.Err(); err != nil {
		writeJSON(w, 500, map[string]string{"error": "读取用户列表失败"})
		return
	}
	writeJSON(w, 200, map[string]any{"users": users})
}

// 修改账号前校验目标角色和操作者权限，避免普通管理员越权管理其他管理员。
func manageAdminUser(w http.ResponseWriter, r *http.Request, current user, tail string) {
	parts := strings.Split(strings.Trim(tail, "/"), "/")
	if len(parts) == 0 || parts[0] == "" {
		writeJSON(w, 404, map[string]string{"error": "用户不存在"})
		return
	}
	id, err := url.PathUnescape(parts[0])
	if err != nil || id == "admin" {
		writeJSON(w, 404, map[string]string{"error": "用户不存在"})
		return
	}
	var role string
	err = db.QueryRow("SELECT role FROM users WHERE deleted_at=0 AND id=?", id).Scan(&role)
	if errors.Is(err, sql.ErrNoRows) {
		writeJSON(w, 404, map[string]string{"error": "用户不存在"})
		return
	}
	if err != nil {
		writeJSON(w, 500, map[string]string{"error": "读取用户失败"})
		return
	}
	if current.ID == id {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "不能在当前会话中删除、禁用或修改自己的管理员身份"})
		return
	}
	if role == "admin" && current.Role != "superadmin" {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "只有顶级管理员可以管理其他管理员"})
		return
	}
	if len(parts) == 1 && r.Method == http.MethodDelete {
		tx, beginErr := db.Begin()
		if beginErr != nil {
			writeJSON(w, 500, map[string]string{"error": "删除用户失败"})
			return
		}
		defer tx.Rollback()
		now := time.Now().UnixMilli()
		for _, table := range []string{"sessions", "admin_sessions", "user_maps"} {
			if _, err = tx.Exec("UPDATE "+table+" SET deleted_at=? WHERE user_id=? AND deleted_at=0", now, id); err != nil {
				writeJSON(w, 500, map[string]string{"error": "删除用户失败"})
				return
			}
		}
		if _, err = tx.Exec("UPDATE users SET deleted_at=? WHERE id=? AND deleted_at=0", now, id); err != nil {
			writeJSON(w, 500, map[string]string{"error": "删除用户失败"})
			return
		}
		if err = tx.Commit(); err != nil {
			writeJSON(w, 500, map[string]string{"error": "删除用户失败"})
			return
		}
		evictUserRefresh(id)
		writeJSON(w, 200, map[string]bool{"ok": true})
		return
	}
	if len(parts) == 2 && parts[1] == "role" && r.Method == http.MethodPost {
		var body struct {
			Role string `json:"role"`
		}
		if decodeErr := decodeJSON(w, r, 4096, &body); decodeErr != nil {
			writeError(w, decodeErr)
			return
		}
		if body.Role != "user" && body.Role != "admin" {
			writeJSON(w, 400, map[string]string{"error": "角色必须是 user 或 admin"})
			return
		}
		if _, err = db.Exec("UPDATE users SET role=? WHERE id=?", body.Role, id); err != nil {
			writeJSON(w, 500, map[string]string{"error": "更新管理员角色失败"})
			return
		}
		if body.Role != "admin" {
			_, _ = db.Exec("UPDATE admin_sessions SET deleted_at=1 WHERE user_id=?", id)
		}
		writeJSON(w, 200, map[string]bool{"ok": true})
		return
	}
	if len(parts) == 2 && parts[1] == "disabled" && r.Method == http.MethodPost {
		var body struct {
			Disabled bool `json:"disabled"`
		}
		if decodeErr := decodeJSON(w, r, 4096, &body); decodeErr != nil {
			writeError(w, decodeErr)
			return
		}
		disabled := 0
		if body.Disabled {
			disabled = 1
		}
		if _, err = db.Exec("UPDATE users SET disabled=? WHERE id=?", disabled, id); err != nil {
			writeJSON(w, 500, map[string]string{"error": "更新用户状态失败"})
			return
		}
		if body.Disabled {
			_, _ = db.Exec("UPDATE sessions SET deleted_at=1 WHERE user_id=?", id)
			_, _ = db.Exec("UPDATE admin_sessions SET deleted_at=1 WHERE user_id=?", id)
			evictUserRefresh(id)
		}
		writeJSON(w, 200, map[string]bool{"ok": true})
		return
	}
	writeJSON(w, http.StatusNotFound, map[string]string{"error": "后台接口不存在"})
}
