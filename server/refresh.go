package noteatlas

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"net/http"
	"time"
)

const refreshCookieName = "note_atlas_refresh"

type credentials struct {
	access, refresh string
}

func tokenDigest(token string) string {
	hash := sha256.Sum256([]byte(token))
	return hex.EncodeToString(hash[:])
}

func newRefreshToken() (string, error) {
	var secret [32]byte
	if _, err := rand.Read(secret[:]); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(secret[:]), nil
}

func refreshKey(digest string) string {
	return "note-atlas:refresh:" + digest
}

// Redis 只保存摘要之间的映射。每次续期仍核对持久会话、账号状态和权限。
func cacheRefresh(digest, sessionHash string, expires int64) {
	if redisClient == nil || digest == "" {
		return
	}
	ttl := time.Until(time.UnixMilli(expires))
	if ttl <= 0 {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 100*time.Millisecond)
	defer cancel()
	redisClient.Set(ctx, refreshKey(digest), sessionHash, ttl)
}

func cachedSessionHash(digest string) string {
	if redisClient == nil || digest == "" {
		return ""
	}
	ctx, cancel := context.WithTimeout(context.Background(), 100*time.Millisecond)
	defer cancel()
	hash, err := redisClient.Get(ctx, refreshKey(digest)).Result()
	if err != nil || len(hash) != 64 {
		return ""
	}
	return hash
}

func evictRefresh(digests ...string) {
	if redisClient == nil {
		return
	}
	var keys []string
	for _, digest := range digests {
		if digest != "" {
			keys = append(keys, refreshKey(digest))
		}
	}
	if len(keys) != 0 {
		ctx, cancel := context.WithTimeout(context.Background(), 100*time.Millisecond)
		defer cancel()
		redisClient.Del(ctx, keys...)
	}
}

func evictUserRefresh(userID string) {
	if redisClient == nil {
		return
	}
	rows, err := db.Query("SELECT refresh_hash FROM sessions WHERE user_id=? AND deleted_at<>0 AND refresh_hash<>'' AND expires_at>?", userID, time.Now().UnixMilli())
	if err != nil {
		return
	}
	defer rows.Close()
	var digests []string
	for rows.Next() {
		var digest string
		if rows.Scan(&digest) == nil {
			digests = append(digests, digest)
		}
	}
	evictRefresh(digests...)
}

func setCredentials(w http.ResponseWriter, r *http.Request, pair credentials) {
	setSessionCookie(w, r, pair.access)
	setNamedSessionCookie(w, r, refreshCookieName, "/api", pair.refresh)
}

func refreshSession(w http.ResponseWriter, r *http.Request) {
	renewSession(w, r, false)
}

func refreshAdminSession(w http.ResponseWriter, r *http.Request) {
	renewSession(w, r, true)
}

func renewSession(w http.ResponseWriter, r *http.Request, admin bool) {
	access, _ := requestSessionToken(r)
	var refresh string
	if cookie, err := r.Cookie(refreshCookieName); err == nil {
		refresh = cookie.Value
	}
	denied := func() {
		if !admin {
			clearSessionCookie(w, r)
		}
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "登录已失效，请重新登录"})
	}
	if refresh == "" && access == "" {
		denied()
		return
	}
	var current user
	var storedHash, refreshHash string
	table := "sessions"
	if refresh == "" {
		// 升级前只有会话 Cookie，首次成功刷新时补发独立凭证。
		storedHash = tokenDigest(access)
	} else {
		refreshHash = tokenDigest(refresh)
		storedHash = cachedSessionHash(refreshHash)
	}
	lookup := func(hash string) error {
		where := "s.refresh_hash=?"
		args := []any{refreshHash}
		if hash != "" {
			where += " AND s.token_hash=?"
			args = append(args, hash)
		}
		args = append(args, time.Now().UnixMilli())
		err := db.QueryRow("SELECT u.id,u.username,u.role,s.token_hash FROM sessions s JOIN users u ON u.id=s.user_id WHERE "+where+" AND s.expires_at>? AND s.deleted_at=0 AND u.disabled=0 AND u.deleted_at=0", args...).Scan(&current.ID, &current.Username, &current.Role, &storedHash)
		if admin && errors.Is(err, sql.ErrNoRows) {
			err = db.QueryRow("SELECT s.token_hash FROM admin_sessions s WHERE "+where+" AND s.expires_at>? AND s.deleted_at=0 AND s.user_id IS NULL", args...).Scan(&storedHash)
			if err == nil {
				table = "admin_sessions"
				current = user{ID: "admin", Username: "admin", Role: "superadmin"}
			}
		}
		return err
	}
	err := lookup(storedHash)
	if errors.Is(err, sql.ErrNoRows) && refresh != "" && storedHash != "" {
		// 旧缓存可能指向已更新的 JWT，按刷新摘要重新查找。
		err = lookup("")
	}
	if errors.Is(err, sql.ErrNoRows) {
		evictRefresh(refreshHash)
		denied()
		return
	}
	if err != nil {
		writeJSON(w, 500, map[string]string{"error": "登录状态刷新失败，请稍后重试"})
		return
	}
	if admin && current.Role != "admin" && current.Role != "superadmin" {
		writeJSON(w, 403, map[string]string{"error": "需要管理员权限"})
		return
	}
	if refresh == "" {
		if !verifyIdentityToken(access) {
			denied()
			return
		}
		refresh, err = newRefreshToken()
	} else if access != "" && tokenDigest(access) != storedHash && verifyIdentityToken(access) {
		denied()
		return
	}
	// 定时刷新间隔为 12 小时，提前一天更新即将到期的访问令牌。
	if err == nil && !validIdentityTokenUntil(access, time.Now().Add(24*time.Hour)) {
		access, err = signSession(current.ID, current.Username, current.Role)
	}
	if err != nil {
		writeJSON(w, 500, map[string]string{"error": "登录状态刷新失败，请稍后重试"})
		return
	}
	expires := time.Now().Add(sessionTTL).UnixMilli()
	newHash, newRefreshHash := tokenDigest(access), tokenDigest(refresh)
	result, err := db.Exec("UPDATE "+table+" SET token_hash=?,refresh_hash=?,expires_at=? WHERE token_hash=? AND refresh_hash=? AND deleted_at=0 AND expires_at>?", newHash, newRefreshHash, expires, storedHash, refreshHash, time.Now().UnixMilli())
	if err != nil {
		writeJSON(w, 500, map[string]string{"error": "登录状态刷新失败，请稍后重试"})
		return
	}
	if count, err := result.RowsAffected(); err != nil || count != 1 {
		writeJSON(w, http.StatusConflict, map[string]string{"error": "会话已变化，请重试"})
		return
	}
	cacheRefresh(newRefreshHash, newHash, expires)
	setCredentials(w, r, credentials{access, refresh})
	writeJSON(w, 200, authResponse{User: current})
}
