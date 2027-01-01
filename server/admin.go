package fieldmap

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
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

type inviteRequest struct {
	MaxUses        *int `json:"maxUses"`
	ExpiresInHours int  `json:"expiresInHours"`
}

type inviteRecord struct {
	Code      string `json:"code"`
	CreatedAt int64  `json:"createdAt"`
	ExpiresAt int64  `json:"expiresAt"`
	MaxUses   int    `json:"maxUses"`
	UsedCount int    `json:"usedCount"`
	Revoked   bool   `json:"revoked"`
}

func loadAdminPassword() string {
	password := os.Getenv("ADMIN_PASSWORD")
	if password != "" {
		if len(password) < 8 || len(password) > 128 {
			logFatalAdminPassword()
		}
		return password
	}
	filename := envOr("ADMIN_PASSWORD_FILE", filepath.Join("data", "admin.password"))
	filename = resolveConfigPath(filename)
	if data, err := os.ReadFile(filename); err == nil {
		password = strings.TrimSpace(string(data))
		if len(password) >= 8 && len(password) <= 128 {
			fmt.Printf("ADMIN_PASSWORD is unset; virtual admin password: %s\n", password)
			return password
		}
	}
	bytes := make([]byte, 24)
	if _, err := rand.Read(bytes); err != nil {
		panic("cannot generate virtual admin password")
	}
	password = base64.RawURLEncoding.EncodeToString(bytes)
	if err := os.MkdirAll(filepath.Dir(filename), 0700); err != nil {
		panic("cannot create virtual admin password directory")
	}
	if err := os.WriteFile(filename, []byte(password+"\n"), 0600); err != nil {
		if data, readErr := os.ReadFile(filename); readErr == nil {
			password = strings.TrimSpace(string(data))
		} else {
			panic("cannot save virtual admin password")
		}
	}
	fmt.Printf("ADMIN_PASSWORD is unset; generated virtual admin password: %s\n", password)
	return password
}

func logFatalAdminPassword() {
	panic("ADMIN_PASSWORD must contain 8 to 128 characters")
}

func requireAdmin(r *http.Request) (user, *apiError) {
	current, err := authenticatedAdmin(r)
	if err != nil {
		return user{}, err
	}
	if current.Role != "admin" && current.Role != "superadmin" {
		return user{}, &apiError{http.StatusForbidden, "只有管理员可以使用后台"}
	}
	return current, nil
}

func adminLogin(w http.ResponseWriter, r *http.Request) {
	var req authRequest
	if err := decodeJSON(w, r, 16*1024, &req); err != nil {
		writeError(w, err)
		return
	}
	_, key, validationErr := validateUsername(req.Username)
	if validationErr != nil {
		writeError(w, validationErr)
		return
	}
	if validationErr = validatePassword(req.Password); validationErr != nil {
		writeError(w, validationErr)
		return
	}

	var current user
	var sessionUserID any
	if key == "admin" {
		if subtle.ConstantTimeCompare([]byte(req.Password), []byte(adminPassword)) != 1 {
			writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "账号或密码不正确"})
			return
		}
		current = user{ID: "admin", Username: "admin", Role: "superadmin"}
	} else {
		var salt, stored string
		var disabled int
		err := db.QueryRow("SELECT id,username,password_salt,password_hash,role,disabled FROM users WHERE deleted_at=0 AND username_key=?", key).Scan(&current.ID, &current.Username, &salt, &stored, &current.Role, &disabled)
		if errors.Is(err, sql.ErrNoRows) {
			writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "账号或密码不正确"})
			return
		}
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "登录失败，请稍后重试"})
			return
		}
		if disabled != 0 {
			writeJSON(w, http.StatusForbidden, map[string]string{"error": "账号已被管理员禁用"})
			return
		}
		computed, digestErr := passwordDigest(req.Password, salt)
		if digestErr != nil || subtle.ConstantTimeCompare([]byte(computed), []byte(stored)) != 1 {
			writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "账号或密码不正确"})
			return
		}
		if current.Role != "admin" {
			writeJSON(w, http.StatusForbidden, map[string]string{"error": "这个账号没有后台权限"})
			return
		}
		sessionUserID = current.ID
	}
	token, err := createAdminSession(sessionUserID)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "登录失败，请稍后重试"})
		return
	}
	setNamedSessionCookie(w, r, adminSessionCookieName, "/api/admin", token)
	writeJSON(w, http.StatusOK, authResponse{User: current})
}

func refreshAdminSession(w http.ResponseWriter, r *http.Request) {
	current, authErr := authenticatedAdmin(r)
	if authErr != nil {
		clearNamedSessionCookie(w, r, adminSessionCookieName, "/api/admin")
		writeError(w, authErr)
		return
	}
	cookie, err := r.Cookie(adminSessionCookieName)
	if err != nil {
		clearNamedSessionCookie(w, r, adminSessionCookieName, "/api/admin")
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "后台登录已失效，请重新登录"})
		return
	}
	hash := sha256.Sum256([]byte(cookie.Value))
	_, err = db.Exec("UPDATE admin_sessions SET expires_at=? WHERE token_hash=? AND deleted_at=0", time.Now().Add(sessionTTL).UnixMilli(), hex.EncodeToString(hash[:]))
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "后台登录状态刷新失败，请稍后重试"})
		return
	}
	setNamedSessionCookie(w, r, adminSessionCookieName, "/api/admin", cookie.Value)
	writeJSON(w, http.StatusOK, authResponse{User: current})
}

func logoutAdmin(w http.ResponseWriter, r *http.Request) {
	if cookie, err := r.Cookie(adminSessionCookieName); err == nil && len(cookie.Value) >= 40 {
		hash := sha256.Sum256([]byte(cookie.Value))
		_, _ = db.Exec("UPDATE admin_sessions SET deleted_at=1 WHERE token_hash=?", hex.EncodeToString(hash[:]))
	}
	clearNamedSessionCookie(w, r, adminSessionCookieName, "/api/admin")
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func authenticatedAdmin(r *http.Request) (user, *apiError) {
	cookie, err := r.Cookie(adminSessionCookieName)
	if err != nil || len(cookie.Value) < 40 {
		return user{}, &apiError{http.StatusUnauthorized, "后台登录已失效，请重新登录"}
	}
	hash := sha256.Sum256([]byte(cookie.Value))
	var userID sql.NullString
	var expires int64
	err = db.QueryRow("SELECT user_id,expires_at FROM admin_sessions WHERE deleted_at=0 AND token_hash=?", hex.EncodeToString(hash[:])).Scan(&userID, &expires)
	if err != nil || expires <= time.Now().UnixMilli() {
		return user{}, &apiError{http.StatusUnauthorized, "后台登录已失效，请重新登录"}
	}
	if !userID.Valid {
		return user{ID: "admin", Username: "admin", Role: "superadmin"}, nil
	}
	var current user
	var disabled int
	err = db.QueryRow("SELECT id,username,role,disabled FROM users WHERE deleted_at=0 AND id=?", userID.String).Scan(&current.ID, &current.Username, &current.Role, &disabled)
	if err != nil || disabled != 0 || current.Role != "admin" {
		return user{}, &apiError{http.StatusUnauthorized, "后台登录已失效，请重新登录"}
	}
	return current, nil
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
		}
		writeJSON(w, 200, map[string]bool{"ok": true})
		return
	}
	writeJSON(w, http.StatusNotFound, map[string]string{"error": "后台接口不存在"})
}

func listInvites(w http.ResponseWriter) {
	rows, err := db.Query("SELECT code,created_at,expires_at,max_uses,used_count,revoked FROM invite_codes WHERE deleted_at=0 ORDER BY created_at DESC")
	if err != nil {
		writeJSON(w, 500, map[string]string{"error": "读取邀请码失败"})
		return
	}
	defer rows.Close()
	items := make([]inviteRecord, 0)
	for rows.Next() {
		var item inviteRecord
		var revoked int
		if err = rows.Scan(&item.Code, &item.CreatedAt, &item.ExpiresAt, &item.MaxUses, &item.UsedCount, &revoked); err != nil {
			writeJSON(w, 500, map[string]string{"error": "读取邀请码失败"})
			return
		}
		item.Revoked = revoked != 0
		items = append(items, item)
	}
	writeJSON(w, 200, map[string]any{"invites": items})
}

func createInvite(w http.ResponseWriter, r *http.Request, current user) {
	var request inviteRequest
	if err := decodeJSON(w, r, 4096, &request); err != nil {
		writeError(w, err)
		return
	}
	maxUses := 1
	if request.MaxUses != nil {
		maxUses = *request.MaxUses
	}
	if maxUses < 0 || maxUses > 10000 || request.ExpiresInHours < 0 || request.ExpiresInHours > 87600 {
		writeJSON(w, 400, map[string]string{"error": "邀请码次数或有效期超出范围"})
		return
	}
	bytes := make([]byte, 18)
	if _, err := rand.Read(bytes); err != nil {
		writeJSON(w, 500, map[string]string{"error": "生成邀请码失败"})
		return
	}
	code := base64.RawURLEncoding.EncodeToString(bytes)
	now := time.Now()
	expires := int64(0)
	if request.ExpiresInHours > 0 {
		expires = now.Add(time.Duration(request.ExpiresInHours) * time.Hour).UnixMilli()
	}
	_, err := db.Exec("INSERT INTO invite_codes(code,created_by,created_at,expires_at,max_uses,used_count,revoked) VALUES(?,?,?,?,?,0,0)", code, current.ID, now.UnixMilli(), expires, maxUses)
	if err != nil {
		writeJSON(w, 500, map[string]string{"error": "保存邀请码失败"})
		return
	}
	writeJSON(w, 201, inviteRecord{Code: code, CreatedAt: now.UnixMilli(), ExpiresAt: expires, MaxUses: maxUses})
}

func deleteRevokedInvite(w http.ResponseWriter, code string) {
	code, err := url.PathUnescape(code)
	if err != nil {
		writeJSON(w, 400, map[string]string{"error": "邀请码格式错误"})
		return
	}
	result, err := db.Exec("UPDATE invite_codes SET deleted_at=1 WHERE deleted_at=0 AND code=? AND (revoked=1 OR (expires_at>0 AND expires_at<=?) OR (max_uses>0 AND used_count>=max_uses))", code, time.Now().UnixMilli())
	if err != nil {
		writeJSON(w, 500, map[string]string{"error": "删除邀请码失败"})
		return
	}
	count, _ := result.RowsAffected()
	if count == 0 {
		writeJSON(w, 404, map[string]string{"error": "邀请码不存在或仍然有效"})
		return
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func revokeInvite(w http.ResponseWriter, r *http.Request, code string) {
	code, err := url.PathUnescape(code)
	if err != nil {
		writeJSON(w, 400, map[string]string{"error": "邀请码格式错误"})
		return
	}
	result, err := db.Exec("UPDATE invite_codes SET revoked=1 WHERE deleted_at=0 AND code=?", code)
	if err != nil {
		writeJSON(w, 500, map[string]string{"error": "撤销邀请码失败"})
		return
	}
	count, _ := result.RowsAffected()
	if count == 0 {
		writeJSON(w, 404, map[string]string{"error": "邀请码不存在"})
		return
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func readBroadcastAnnotations() ([]json.RawMessage, int64, string, error) {
	var raw, updatedBy string
	var updatedAt int64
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
	return annotations, updatedAt, updatedBy, nil
}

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
	query := `INSERT INTO broadcast_maps(id,annotations_json,updated_at,updated_by) VALUES(1,?,?,?) ON CONFLICT(id) DO UPDATE SET annotations_json=excluded.annotations_json,updated_at=excluded.updated_at,updated_by=excluded.updated_by,deleted_at=0`
	if dbDriver == "mysql" {
		query = `INSERT INTO broadcast_maps(id,annotations_json,updated_at,updated_by) VALUES(1,?,?,?) ON DUPLICATE KEY UPDATE annotations_json=VALUES(annotations_json),updated_at=VALUES(updated_at),updated_by=VALUES(updated_by),deleted_at=0`
	}
	_, err = db.Exec(query, string(raw), time.Now().UnixMilli(), current.ID)
	if err != nil {
		writeJSON(w, 500, map[string]string{"error": "保存广播标注失败"})
		return
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}
