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
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"golang.org/x/crypto/scrypt"
)

const sessionTTL = 30 * 24 * time.Hour
const sessionCookieName = "fieldmap_session"
const adminSessionCookieName = "fieldmap_admin_session"

var (
	usernamePattern  = regexp.MustCompile(`^[\p{L}\p{N}_.-]{3,32}$`)
	db               *sql.DB
	amapKey          string
	amapSecurityCode string
	configDir        string
	adminPassword    string
)

type user struct {
	ID       string `json:"id"`
	Username string `json:"username"`
	Role     string `json:"role"`
}
type apiError struct {
	status  int
	message string
}
type authRequest struct {
	Username       string `json:"username"`
	Password       string `json:"password"`
	InvitationCode string `json:"invitationCode"`
}
type authResponse struct {
	User user `json:"user"`
}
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

func RunMain() {
	configDir = loadDotEnv()
	if len(os.Args) > 1 && os.Args[1] == "migrate" {
		if err := migrate(os.Args[2:]); err != nil {
			log.Fatal(err)
		}
		return
	}
	amapKey = os.Getenv("AMAP_KEY")
	amapSecurityCode = os.Getenv("AMAP_SECURITY_CODE")
	if err := openDatabase(); err != nil {
		log.Fatal(err)
	}
	defer db.Close()
	port := envOr("PORT", "8080")
	mux := http.NewServeMux()
	mux.HandleFunc("/healthz", healthCheck)
	mux.HandleFunc("/api/", handleAPI)
	mux.HandleFunc("/_AMapService/", handleAMapProxy)
	mux.HandleFunc("/", serveApp)
	server := &http.Server{Addr: ":" + port, Handler: mux, ReadHeaderTimeout: 10 * time.Second, IdleTimeout: 60 * time.Second}
	log.Printf("FieldMap Go backend listening on %s", port)
	log.Fatal(server.ListenAndServe())
}

func loadDotEnv() string {
	filename := ""
	for _, candidate := range []string{".env", filepath.Join("..", ".env")} {
		if _, err := os.Stat(candidate); err == nil {
			filename = candidate
			break
		}
	}
	if filename == "" {
		cwd, _ := os.Getwd()
		return cwd
	}
	content, err := os.ReadFile(filename)
	if err != nil {
		cwd, _ := os.Getwd()
		return cwd
	}
	for _, line := range strings.Split(string(content), "\n") {
		line = strings.TrimSpace(line)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		key, value, ok := strings.Cut(line, "=")
		if !ok {
			continue
		}
		key = strings.TrimSpace(key)
		value = strings.TrimSpace(value)
		if len(value) >= 2 && ((value[0] == '"' && value[len(value)-1] == '"') || (value[0] == '\'' && value[len(value)-1] == '\'')) {
			value = value[1 : len(value)-1]
		}
		if _, exists := os.LookupEnv(key); !exists {
			_ = os.Setenv(key, value)
		}
	}
	directory, err := filepath.Abs(filepath.Dir(filename))
	if err != nil {
		cwd, _ := os.Getwd()
		return cwd
	}
	return directory
}
func envOr(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}
func resolveConfigPath(filename string) string {
	if filepath.IsAbs(filename) {
		return filename
	}
	return filepath.Join(configDir, filename)
}

func healthCheck(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.NotFound(w, r)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func handleAPI(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if r.URL.Path == "/api/amap-config" && r.Method == http.MethodGet {
		if amapKey == "" {
			writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "AMAP_KEY is not configured"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]string{"key": amapKey})
		return
	}
	if r.URL.Path == "/api/public-map" && r.Method == http.MethodGet {
		annotations, updatedAt, _, err := readBroadcastAnnotations()
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "读取公开标注失败"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"broadcastAnnotations": annotations, "broadcastUpdatedAt": updatedAt})
		return
	}
	if r.URL.Path == "/api/broadcast" && r.Method == http.MethodPut {
		current, err := authenticatedUser(r)
		if err != nil {
			writeError(w, err)
			return
		}
		if current.Role != "admin" {
			writeJSON(w, http.StatusForbidden, map[string]string{"error": "需要管理员权限"})
			return
		}
		writeBroadcastAnnotations(w, r, current)
		return
	}
	switch r.URL.Path {
	case "/api/auth/register":
		if r.Method == http.MethodPost {
			register(w, r)
			return
		}
	case "/api/auth/login":
		if r.Method == http.MethodPost {
			login(w, r)
			return
		}
	case "/api/auth/refresh":
		if r.Method == http.MethodPost {
			refreshSession(w, r)
			return
		}
	case "/api/auth/logout":
		if r.Method == http.MethodPost {
			logout(w, r)
			return
		}
	case "/api/auth/password":
		if r.Method == http.MethodPost {
			changePassword(w, r)
			return
		}
	case "/api/auth/me", "/api/sync", "/api/color-settings", "/api/avatar":
		current, err := authenticatedUser(r)
		if err != nil {
			writeError(w, err)
			return
		}
		switch r.URL.Path {
		case "/api/avatar":
			if r.Method == http.MethodGet || r.Method == http.MethodPut {
				handleAvatar(w, r, current)
				return
			}
		case "/api/color-settings":
			if r.Method == http.MethodPut {
				writeColorSettings(w, r, current)
				return
			}
		case "/api/auth/me":
			if r.Method == http.MethodGet {
				writeJSON(w, http.StatusOK, map[string]user{"user": current})
				return
			}
		case "/api/sync":
			if r.Method == http.MethodGet {
				readMap(w, current)
				return
			}
			if r.Method == http.MethodPut {
				writeMap(w, r, current)
				return
			}
		}
	}
	writeJSON(w, http.StatusNotFound, map[string]string{"error": "接口不存在"})
}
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
	setSessionCookie(w, r, result)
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
	setSessionCookie(w, r, token)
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
	clearSessionCookie(w, r)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func refreshSession(w http.ResponseWriter, r *http.Request) {
	current, authErr := authenticatedUser(r)
	if authErr != nil {
		clearSessionCookie(w, r)
		writeError(w, authErr)
		return
	}
	token, ok := requestSessionToken(r)
	if !ok {
		clearSessionCookie(w, r)
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "登录已失效，请重新登录"})
		return
	}
	hash := sha256.Sum256([]byte(token))
	_, err := db.Exec("UPDATE sessions SET expires_at=? WHERE token_hash=? AND deleted_at=0", time.Now().Add(sessionTTL).UnixMilli(), hex.EncodeToString(hash[:]))
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "登录状态刷新失败，请稍后重试"})
		return
	}
	setSessionCookie(w, r, token)
	writeJSON(w, http.StatusOK, authResponse{User: current})
}

func setSessionCookie(w http.ResponseWriter, r *http.Request, token string) {
	setNamedSessionCookie(w, r, sessionCookieName, "/", token)
}

func setNamedSessionCookie(w http.ResponseWriter, r *http.Request, name, cookiePath, token string) {
	secure := r.TLS != nil || strings.EqualFold(r.Header.Get("X-Forwarded-Proto"), "https")
	http.SetCookie(w, &http.Cookie{
		Name:     name,
		Value:    token,
		Path:     cookiePath,
		Expires:  time.Now().Add(sessionTTL),
		MaxAge:   int(sessionTTL.Seconds()),
		HttpOnly: true,
		Secure:   secure,
		SameSite: http.SameSiteLaxMode,
	})
}

func clearSessionCookie(w http.ResponseWriter, r *http.Request) {
	clearNamedSessionCookie(w, r, sessionCookieName, "/")
}

func clearNamedSessionCookie(w http.ResponseWriter, r *http.Request, name, cookiePath string) {
	secure := r.TLS != nil || strings.EqualFold(r.Header.Get("X-Forwarded-Proto"), "https")
	http.SetCookie(w, &http.Cookie{
		Name:     name,
		Value:    "",
		Path:     cookiePath,
		MaxAge:   -1,
		Expires:  time.Unix(0, 0),
		HttpOnly: true,
		Secure:   secure,
		SameSite: http.SameSiteLaxMode,
	})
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
func createSession(userID string) (string, error) {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	token := base64.RawURLEncoding.EncodeToString(b)
	hash := sha256.Sum256([]byte(token))
	now := time.Now()
	_, err := db.Exec("UPDATE sessions SET deleted_at=expires_at WHERE deleted_at=0 AND expires_at <= ?", now.UnixMilli())
	if err != nil {
		return "", err
	}
	_, err = db.Exec("INSERT INTO sessions(token_hash,user_id,expires_at,created_at) VALUES(?,?,?,?)", hex.EncodeToString(hash[:]), userID, now.Add(sessionTTL).UnixMilli(), now.UnixMilli())
	return token, err
}

func createAdminSession(userID any) (string, error) {
	bytes := make([]byte, 32)
	if _, err := rand.Read(bytes); err != nil {
		return "", err
	}
	token := base64.RawURLEncoding.EncodeToString(bytes)
	hash := sha256.Sum256([]byte(token))
	now := time.Now()
	_, err := db.Exec("UPDATE admin_sessions SET deleted_at=expires_at WHERE deleted_at=0 AND expires_at<=?", now.UnixMilli())
	if err != nil {
		return "", err
	}
	_, err = db.Exec("INSERT INTO admin_sessions(token_hash,user_id,expires_at,created_at) VALUES(?,?,?,?)", hex.EncodeToString(hash[:]), userID, now.Add(sessionTTL).UnixMilli(), now.UnixMilli())
	return token, err
}

func requestSessionToken(r *http.Request) (string, bool) {
	if cookie, err := r.Cookie(sessionCookieName); err == nil && len(cookie.Value) >= 40 {
		return cookie.Value, true
	}
	scheme, token, ok := strings.Cut(r.Header.Get("Authorization"), " ")
	token = strings.TrimSpace(token)
	if ok && strings.EqualFold(scheme, "Bearer") && len(token) >= 40 {
		return token, true
	}
	return "", false
}

func authenticatedUser(r *http.Request) (user, *apiError) {
	token, ok := requestSessionToken(r)
	if !ok {
		return user{}, &apiError{http.StatusUnauthorized, "登录已失效，请重新登录"}
	}
	hash := sha256.Sum256([]byte(token))
	tokenHash := hex.EncodeToString(hash[:])
	var result user
	var disabled int
	var expires int64
	err := db.QueryRow("SELECT users.id,users.username,users.role,users.disabled,sessions.expires_at FROM sessions JOIN users ON users.id=sessions.user_id WHERE sessions.token_hash=? AND sessions.deleted_at=0 AND users.deleted_at=0", tokenHash).Scan(&result.ID, &result.Username, &result.Role, &disabled, &expires)
	if err != nil || expires <= time.Now().UnixMilli() || disabled != 0 {
		return user{}, &apiError{http.StatusUnauthorized, "登录已失效，请重新登录"}
	}
	return result, nil
}
func logout(w http.ResponseWriter, r *http.Request) {
	if token, ok := requestSessionToken(r); ok {
		hash := sha256.Sum256([]byte(token))
		_, _ = db.Exec("UPDATE sessions SET deleted_at=1 WHERE token_hash=?", hex.EncodeToString(hash[:]))
	}
	clearSessionCookie(w, r)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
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
	var previous int64
	_ = db.QueryRow("SELECT updated_at FROM user_maps WHERE deleted_at=0 AND user_id=?", current.ID).Scan(&previous)
	updated := time.Now().UnixMilli()
	if updated <= previous {
		updated = previous + 1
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
	err = tx.QueryRow("SELECT annotations_json FROM user_maps WHERE user_id=? AND deleted_at=0", current.ID).Scan(&oldRaw)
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
		err = tx.QueryRow("SELECT annotations_json,updated_at FROM broadcast_maps WHERE id=1 AND deleted_at=0").Scan(&publicRaw, &publicTime)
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
	if err = tx.Commit(); err != nil {
		writeJSON(w, 500, map[string]string{"error": "同步保存失败"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]int64{"updatedAt": updated})
}
func decodeJSON(w http.ResponseWriter, r *http.Request, limit int64, dst any) *apiError {
	defer r.Body.Close()
	decoder := json.NewDecoder(io.LimitReader(r.Body, limit+1))
	if err := decoder.Decode(dst); err != nil {
		return &apiError{http.StatusBadRequest, "JSON 格式不正确"}
	}
	return nil
}
func writeError(w http.ResponseWriter, err *apiError) {
	writeJSON(w, err.status, map[string]string{"error": err.message})
}
func writeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(value)
}

func handleAMapProxy(w http.ResponseWriter, r *http.Request) {
	if amapSecurityCode == "" {
		http.Error(w, "AMAP_SECURITY_CODE is not configured", http.StatusServiceUnavailable)
		return
	}
	tail := strings.TrimPrefix(r.URL.Path, "/_AMapService/")
	base := "https://restapi.amap.com/" + tail
	if tail == "v4/map/styles" {
		base = "https://webapi.amap.com/v4/map/styles"
	}
	target, err := url.Parse(base)
	if err != nil {
		http.Error(w, "Invalid map path", 400)
		return
	}
	query := r.URL.Query()
	query.Set("jscode", amapSecurityCode)
	target.RawQuery = query.Encode()
	request, err := http.NewRequestWithContext(r.Context(), r.Method, target.String(), r.Body)
	if err != nil {
		http.Error(w, "Map request failed", 400)
		return
	}
	if contentType := r.Header.Get("Content-Type"); contentType != "" {
		request.Header.Set("Content-Type", contentType)
	}
	client := http.Client{Timeout: 60 * time.Second}
	response, err := client.Do(request)
	if err != nil {
		http.Error(w, "Map service proxy failed", http.StatusBadGateway)
		return
	}
	defer response.Body.Close()
	if contentType := response.Header.Get("Content-Type"); contentType != "" {
		w.Header().Set("Content-Type", contentType)
	}
	if cacheControl := response.Header.Get("Cache-Control"); cacheControl != "" {
		w.Header().Set("Cache-Control", cacheControl)
	} else {
		w.Header().Set("Cache-Control", "no-store")
	}
	w.WriteHeader(response.StatusCode)
	_, _ = io.Copy(w, response.Body)
}
func serveApp(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		http.NotFound(w, r)
		return
	}
	clean := path.Clean("/" + r.URL.Path)
	name := strings.TrimPrefix(clean, "/")
	if name == "" {
		name = "index.html"
	}
	staticDir := os.Getenv("STATIC_DIR")
	if staticDir == "" {
		staticDir = "dist"
		if _, err := os.Stat(resolveConfigPath(staticDir)); err != nil {
			parentStaticDir := filepath.Join("..", "dist")
			if _, parentErr := os.Stat(resolveConfigPath(parentStaticDir)); parentErr == nil {
				staticDir = parentStaticDir
			}
		}
	}
	serveStaticDirectory(w, r, resolveConfigPath(staticDir), "/")
}

func serveStaticDirectory(w http.ResponseWriter, r *http.Request, directory, prefix string) {
	root, err := filepath.Abs(directory)
	if err != nil {
		http.Error(w, "App unavailable", 500)
		return
	}
	name := strings.TrimPrefix(r.URL.Path, prefix)
	name = path.Clean("/" + name)
	name = strings.TrimPrefix(name, "/")
	if name == "" {
		name = "index.html"
	}
	candidate, err := filepath.Abs(filepath.Join(root, filepath.FromSlash(name)))
	if err != nil {
		http.NotFound(w, r)
		return
	}
	relative, err := filepath.Rel(root, candidate)
	if err != nil || strings.HasPrefix(relative, "..") {
		http.NotFound(w, r)
		return
	}
	if info, err := os.Stat(candidate); err != nil || info.IsDir() {
		candidate = filepath.Join(root, "index.html")
	}
	if ext := filepath.Ext(candidate); ext == ".html" {
		w.Header().Set("Cache-Control", "no-cache")
	} else {
		w.Header().Set("Cache-Control", "public, max-age=86400")
	}
	http.ServeFile(w, r, candidate)
}
