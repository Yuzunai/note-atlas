package noteatlas

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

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
	var token string
	var err error
	if sessionUserID != nil {
		token, err = createSession(current.ID)
	} else {
		token, err = createAdminSession(nil)
	}
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "登录失败，请稍后重试"})
		return
	}
	setSessionCookie(w, r, token)
	writeJSON(w, http.StatusOK, authResponse{User: current})
}

func refreshAdminSession(w http.ResponseWriter, r *http.Request) {
	current, err := authenticatedAdmin(r)
	if err != nil {
		writeError(w, err)
		return
	}
	token, _ := requestSessionToken(r)
	hash := sha256.Sum256([]byte(token))
	table := "sessions"
	if current.Role == "superadmin" {
		table = "admin_sessions"
	}
	if _, e := db.Exec("UPDATE "+table+" SET expires_at=? WHERE token_hash=? AND deleted_at=0", time.Now().Add(sessionTTL).UnixMilli(), hex.EncodeToString(hash[:])); e != nil {
		writeJSON(w, 500, map[string]string{"error": "刷新失败"})
		return
	}
	setSessionCookie(w, r, token)
	writeJSON(w, 200, authResponse{User: current})
}

func logoutAdmin(w http.ResponseWriter, r *http.Request) {
	if token, ok := requestSessionToken(r); ok {
		hash := sha256.Sum256([]byte(token))
		for _, table := range []string{"sessions", "admin_sessions"} {
			_, _ = db.Exec("UPDATE "+table+" SET deleted_at=1 WHERE token_hash=?", hex.EncodeToString(hash[:]))
		}
	}
	clearSessionCookie(w, r)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

// 普通管理员复用用户会话，虚拟顶级账号通过独立的后台会话表校验。
func authenticatedAdmin(r *http.Request) (user, *apiError) {
	if current, err := authenticatedUser(r); err == nil {
		if current.Role != "admin" {
			return user{}, &apiError{http.StatusForbidden, "需要管理员权限"}
		}
		return current, nil
	}
	token, ok := requestSessionToken(r)
	if !ok {
		return user{}, &apiError{http.StatusUnauthorized, "后台登录已失效，请重新登录"}
	}
	hash := sha256.Sum256([]byte(token))
	var expires int64
	err := db.QueryRow("SELECT expires_at FROM admin_sessions WHERE token_hash=? AND user_id IS NULL AND deleted_at=0", hex.EncodeToString(hash[:])).Scan(&expires)
	if err != nil || expires <= time.Now().UnixMilli() {
		return user{}, &apiError{http.StatusUnauthorized, "后台登录已失效，请重新登录"}
	}
	return user{ID: "admin", Username: "admin", Role: "superadmin"}, nil
}
