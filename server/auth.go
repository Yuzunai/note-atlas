package noteatlas

import (
	"crypto/rand"
	"crypto/subtle"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"golang.org/x/crypto/scrypt"
)

type user struct {
	ID       string `json:"id"`
	Username string `json:"username"`
	Role     string `json:"role"`
}

type authRequest struct {
	Username       string `json:"username"`
	Password       string `json:"password"`
	InvitationCode string `json:"invitationCode"`
}

type authResponse struct {
	User user `json:"user"`
}

// 邀请码使用次数和账号写入必须在同一事务内更新。
func register(w http.ResponseWriter, r *http.Request) {
	var req authRequest
	if err := decodeJSON(w, r, 16*1024, &req); err != nil {
		writeError(w, err)
		return
	}
	name, key, validationErr := validateUsername(req.Username)
	if validationErr != nil {
		writeError(w, validationErr)
		return
	}
	if key == "admin" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "注册失败，请检查填写的信息"})
		return
	}
	if strings.TrimSpace(req.InvitationCode) == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "注册需要有效的邀请码"})
		return
	}
	if validationErr = validatePassword(req.Password); validationErr != nil {
		writeError(w, validationErr)
		return
	}
	id, err := randomID()
	if err != nil {
		writeJSON(w, 500, map[string]string{"error": "注册失败，请稍后重试"})
		return
	}
	saltBytes := make([]byte, 16)
	if _, err = rand.Read(saltBytes); err != nil {
		writeJSON(w, 500, map[string]string{"error": "注册失败，请稍后重试"})
		return
	}
	salt := hex.EncodeToString(saltBytes)
	passwordHash, err := passwordDigest(req.Password, salt)
	if err != nil {
		writeJSON(w, 500, map[string]string{"error": "注册失败，请稍后重试"})
		return
	}
	tx, err := db.Begin()
	if err != nil {
		writeJSON(w, 500, map[string]string{"error": "注册失败，请稍后重试"})
		return
	}
	defer tx.Rollback()
	used, err := tx.Exec(`UPDATE invite_codes SET used_count=used_count+1
		WHERE code=? AND deleted_at=0 AND revoked=0 AND (expires_at=0 OR expires_at>?) AND (max_uses=0 OR used_count<max_uses)`, strings.TrimSpace(req.InvitationCode), time.Now().UnixMilli())
	if err != nil {
		writeJSON(w, 500, map[string]string{"error": "邀请码校验失败，请稍后重试"})
		return
	}
	uses, err := used.RowsAffected()
	if err != nil || uses != 1 {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "邀请码无效、已过期或已用完"})
		return
	}
	_, err = tx.Exec("INSERT INTO users (id, username, username_key, password_salt, password_hash, created_at, role, disabled) VALUES (?, ?, ?, ?, ?, ?, 'user', 0)", id, name, key, salt, passwordHash, time.Now().UnixMilli())
	if err != nil {
		writeJSON(w, http.StatusConflict, map[string]string{"error": "这个账号已经注册"})
		return
	}
	if err = tx.Commit(); err != nil {
		writeJSON(w, 500, map[string]string{"error": "注册失败，请稍后重试"})
		return
	}
	result, err := createSession(id)
	if err != nil {
		writeJSON(w, 500, map[string]string{"error": "注册成功但登录失败，请重新登录"})
		return
	}
	setCredentials(w, r, result)
	writeJSON(w, http.StatusCreated, authResponse{User: user{ID: id, Username: name, Role: "user"}})
}

func login(w http.ResponseWriter, r *http.Request) {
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
	if key == "admin" {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "账号或密码不正确"})
		return
	}
	var found user
	var salt, stored string
	var disabled int
	err := db.QueryRow("SELECT id, username, password_salt, password_hash, role, disabled FROM users WHERE deleted_at=0 AND username_key = ?", key).Scan(&found.ID, &found.Username, &salt, &stored, &found.Role, &disabled)
	if errors.Is(err, sql.ErrNoRows) {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "账号或密码不正确"})
		return
	}
	if err != nil {
		writeJSON(w, 500, map[string]string{"error": "登录失败，请稍后重试"})
		return
	}
	if disabled != 0 {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "账号已被管理员禁用"})
		return
	}
	computed, err := passwordDigest(req.Password, salt)
	if err != nil || subtle.ConstantTimeCompare([]byte(computed), []byte(stored)) != 1 {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "账号或密码不正确"})
		return
	}
	token, err := createSession(found.ID)
	if err != nil {
		writeJSON(w, 500, map[string]string{"error": "登录失败，请稍后重试"})
		return
	}
	setCredentials(w, r, token)
	writeJSON(w, http.StatusOK, authResponse{User: found})
}

func changePassword(w http.ResponseWriter, r *http.Request) {
	current, authErr := authenticatedUser(r)
	if authErr != nil {
		writeError(w, authErr)
		return
	}
	var req struct {
		CurrentPassword string `json:"currentPassword"`
		NewPassword     string `json:"newPassword"`
	}
	if err := decodeJSON(w, r, 16*1024, &req); err != nil {
		writeError(w, err)
		return
	}
	if err := validatePassword(req.NewPassword); err != nil {
		writeError(w, err)
		return
	}
	if req.CurrentPassword == req.NewPassword {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "新密码不能与原密码相同"})
		return
	}
	var salt, stored string
	if err := db.QueryRow("SELECT password_salt,password_hash FROM users WHERE id=? AND deleted_at=0 AND disabled=0", current.ID).Scan(&salt, &stored); err != nil {
		writeJSON(w, 500, map[string]string{"error": "读取账号失败"})
		return
	}
	computed, err := passwordDigest(req.CurrentPassword, salt)
	if err != nil || subtle.ConstantTimeCompare([]byte(computed), []byte(stored)) != 1 {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "原密码不正确"})
		return
	}
	newSalt, err := randomID()
	if err != nil {
		writeJSON(w, 500, map[string]string{"error": "修改密码失败"})
		return
	}
	newHash, err := passwordDigest(req.NewPassword, newSalt)
	if err != nil {
		writeJSON(w, 500, map[string]string{"error": "修改密码失败"})
		return
	}
	tx, err := db.Begin()
	if err != nil {
		writeJSON(w, 500, map[string]string{"error": "修改密码失败"})
		return
	}
	defer tx.Rollback()
	result, err := tx.Exec("UPDATE users SET password_salt=?,password_hash=? WHERE id=? AND password_hash=? AND deleted_at=0 AND disabled=0", newSalt, newHash, current.ID, stored)
	if err != nil {
		writeJSON(w, 500, map[string]string{"error": "修改密码失败"})
		return
	}
	if count, err := result.RowsAffected(); err != nil || count != 1 {
		writeJSON(w, http.StatusConflict, map[string]string{"error": "账号状态已变化，请重新登录"})
		return
	}
	for _, table := range []string{"sessions", "admin_sessions"} {
		if _, err = tx.Exec("UPDATE "+table+" SET deleted_at=? WHERE user_id=? AND deleted_at=0", time.Now().UnixMilli(), current.ID); err != nil {
			writeJSON(w, 500, map[string]string{"error": "修改密码失败"})
			return
		}
	}
	if err = tx.Commit(); err != nil {
		writeJSON(w, 500, map[string]string{"error": "修改密码失败"})
		return
	}
	evictUserRefresh(current.ID)
	clearSessionCookie(w, r)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func validateUsername(input string) (string, string, *apiError) {
	name := strings.TrimSpace(input)
	key := strings.ToLower(name)
	if !utf8.ValidString(name) || !usernamePattern.MatchString(name) {
		return "", "", &apiError{http.StatusBadRequest, "账号需为 3 到 32 位字母、数字、汉字或 . _ -"}
	}
	return name, key, nil
}

func validatePassword(value string) *apiError {
	if len(value) < 8 || len(value) > 128 {
		return &apiError{http.StatusBadRequest, "密码长度需为 8 到 128 位"}
	}
	return nil
}

func passwordDigest(password, salt string) (string, error) {
	bytes, err := scrypt.Key([]byte(password), []byte(salt), 1<<14, 8, 1, 64)
	if err != nil {
		return "", err
	}
	return hex.EncodeToString(bytes), nil
}

func randomID() (string, error) {
	var bytes [16]byte
	if _, err := rand.Read(bytes[:]); err != nil {
		return "", err
	}
	return fmt.Sprintf("%x-%x-%x-%x-%x", bytes[0:4], bytes[4:6], bytes[6:8], bytes[8:10], bytes[10:16]), nil
}
