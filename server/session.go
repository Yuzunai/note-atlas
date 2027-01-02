package noteatlas

import (
	"database/sql"
	"net/http"
	"strings"
	"time"
)

const sessionTTL = 30 * 24 * time.Hour
const sessionCookieName = "note_atlas_session"
const legacySessionCookieName = "fieldmap_session"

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
	clearNamedSessionCookie(w, r, refreshCookieName, "/api")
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

func createSession(userID string) (credentials, error) {
	var name, role string
	if err := db.QueryRow("SELECT username,role FROM users WHERE id=? AND deleted_at=0", userID).Scan(&name, &role); err != nil {
		return credentials{}, err
	}
	return issueCredentials("sessions", userID, user{ID: userID, Username: name, Role: role})
}

func createAdminSession(userID any) (credentials, error) {
	return issueCredentials("admin_sessions", userID, user{ID: "admin", Username: "admin", Role: "superadmin"})
}

func issueCredentials(table string, sessionUserID any, current user) (credentials, error) {
	token, err := signSession(current.ID, current.Username, current.Role)
	if err != nil {
		return credentials{}, err
	}
	refresh, err := newRefreshToken()
	if err != nil {
		return credentials{}, err
	}
	now := time.Now()
	expires := now.Add(sessionTTL).UnixMilli()
	accessHash, refreshHash := tokenDigest(token), tokenDigest(refresh)
	_, err = db.Exec("INSERT INTO "+table+"(token_hash,user_id,expires_at,created_at,refresh_hash) VALUES(?,?,?,?,?)", accessHash, sessionUserID, expires, now.UnixMilli(), refreshHash)
	if err != nil {
		return credentials{}, err
	}
	cacheRefresh(refreshHash, accessHash, expires)
	return credentials{token, refresh}, nil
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
	if !verifyIdentityToken(token) {
		return user{}, &apiError{http.StatusUnauthorized, "登录已失效，请重新登录"}
	}
	tokenHash := tokenDigest(token)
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
	token, _ := requestSessionToken(r)
	var refreshHash string
	if cookie, err := r.Cookie(refreshCookieName); err == nil && cookie.Value != "" {
		refreshHash = tokenDigest(cookie.Value)
	}
	if token != "" || refreshHash != "" {
		for _, table := range []string{"sessions", "admin_sessions"} {
			var key string
			err := db.QueryRow("UPDATE "+table+" SET deleted_at=? WHERE (token_hash=? OR (refresh_hash<>'' AND refresh_hash=?)) AND deleted_at=0 RETURNING refresh_hash", time.Now().UnixMilli(), tokenDigest(token), refreshHash).Scan(&key)
			if err != nil && err != sql.ErrNoRows {
				writeJSON(w, 500, map[string]string{"error": "退出失败，请稍后重试"})
				return
			}
			evictRefresh(key)
		}
	}
	clearSessionCookie(w, r)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}
