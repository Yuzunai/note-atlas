package noteatlas

import (
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"strings"
	"time"
)

const sessionTTL = 30 * 24 * time.Hour
const sessionCookieName = "note_atlas_session"
const legacySessionCookieName = "fieldmap_session"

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
	if _, err := r.Cookie(legacySessionCookieName); err == nil {
		clearNamedSessionCookie(w, r, legacySessionCookieName, "/")
	}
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
	clearNamedSessionCookie(w, r, legacySessionCookieName, "/")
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

func createSession(userID string) (string, error) {
	var name, role string
	if err := db.QueryRow("SELECT username,role FROM users WHERE id=? AND deleted_at=0", userID).Scan(&name, &role); err != nil {
		return "", err
	}
	token, err := signSession(userID, name, role)
	if err != nil {
		return "", err
	}
	hash := sha256.Sum256([]byte(token))
	now := time.Now()
	_, err = db.Exec("INSERT INTO sessions(token_hash,user_id,expires_at,created_at) VALUES(?,?,?,?)", hex.EncodeToString(hash[:]), userID, now.Add(sessionTTL).UnixMilli(), now.UnixMilli())
	return token, err
}

func createAdminSession(userID any) (string, error) {
	token, err := signSession("admin", "admin", "superadmin")
	if err != nil {
		return "", err
	}
	hash := sha256.Sum256([]byte(token))
	now := time.Now()
	_, err = db.Exec("INSERT INTO admin_sessions(token_hash,user_id,expires_at,created_at) VALUES(?,?,?,?)", hex.EncodeToString(hash[:]), userID, now.Add(sessionTTL).UnixMilli(), now.UnixMilli())
	return token, err
}

func requestSessionToken(r *http.Request) (string, bool) {
	for _, name := range []string{sessionCookieName, legacySessionCookieName} {
		if cookie, err := r.Cookie(name); err == nil && len(cookie.Value) >= 40 {
			return cookie.Value, true
		}
	}
	scheme, token, ok := strings.Cut(r.Header.Get("Authorization"), " ")
	token = strings.TrimSpace(token)
	if ok && strings.EqualFold(scheme, "Bearer") && len(token) >= 40 {
		return token, true
	}
	return "", false
}

// 身份进程直接检查会话，地图进程通过身份服务核对当前账号状态。
func authenticatedUser(r *http.Request) (user, *apiError) {
	token, ok := requestSessionToken(r)
	if !ok {
		return user{}, &apiError{http.StatusUnauthorized, "登录已失效，请重新登录"}
	}
	if !identityMode {
		return remoteIdentity(token)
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
