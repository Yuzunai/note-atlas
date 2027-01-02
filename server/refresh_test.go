package noteatlas

import (
	"context"
	"crypto/rand"
	"crypto/rsa"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/redis/go-redis/v9"
)

func TestRefreshCredentials(t *testing.T) {
	oldDB, oldMode, oldKey, oldRedis := db, identityMode, signingKey, redisClient
	identityMode, redisClient = true, nil
	var err error
	db, err = migrationSQLite(filepath.Join(t.TempDir(), "identity.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		db.Close()
		db, identityMode, signingKey, redisClient = oldDB, oldMode, oldKey, oldRedis
	})
	signingKey, err = rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec("INSERT INTO users(id,username,username_key,password_salt,password_hash,created_at) VALUES('u','tester','tester','salt','hash',1)"); err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	var cache *redis.Client
	if addr := os.Getenv("REDIS_TEST_ADDR"); addr != "" {
		cache = redis.NewClient(&redis.Options{Addr: addr, MaxRetries: -1})
		redisClient = cache
		t.Cleanup(func() { cache.Close() })
	}
	post := func(handler http.HandlerFunc, pair credentials, status int) credentials {
		t.Helper()
		r := httptest.NewRequest(http.MethodPost, "https://example.com/api/auth/refresh", nil)
		if pair.access != "" {
			r.AddCookie(&http.Cookie{Name: sessionCookieName, Value: pair.access})
		}
		if pair.refresh != "" {
			r.AddCookie(&http.Cookie{Name: refreshCookieName, Value: pair.refresh})
		}
		w := httptest.NewRecorder()
		handler(w, r)
		if w.Code != status {
			t.Fatalf("status %d want %d: %s", w.Code, status, w.Body.String())
		}
		var result credentials
		for _, c := range w.Result().Cookies() {
			if !c.HttpOnly || !c.Secure || c.SameSite != http.SameSiteLaxMode {
				t.Fatalf("unsafe cookie %s", c.Name)
			}
			switch c.Name {
			case sessionCookieName:
				result.access = c.Value
			case refreshCookieName:
				result.refresh = c.Value
			}
		}
		return result
	}
	pair, err := createSession("u")
	if err != nil {
		t.Fatal(err)
	}
	key := refreshKey(tokenDigest(pair.refresh))
	if cache != nil {
		t.Cleanup(func() { cache.Del(ctx, key) })
		if hash, err := cache.Get(ctx, key).Result(); err != nil || hash != tokenDigest(pair.access) {
			t.Fatal("refresh cache missing or incorrect")
		}
		if ttl, err := cache.TTL(ctx, key).Result(); err != nil || ttl <= 0 || ttl > sessionTTL {
			t.Fatalf("refresh TTL: %s, %v", ttl, err)
		}
		cache.Del(ctx, key)
	}
	post(refreshSession, credentials{access: pair.access}, 401)
	post(refreshSession, credentials{refresh: "invalid"}, 401)
	post(refreshAdminSession, pair, 403)
	renewed := post(refreshSession, credentials{refresh: pair.refresh}, 200)
	if renewed.access == pair.access || !verifyIdentityToken(renewed.access) || renewed.refresh != pair.refresh {
		t.Fatal("refresh failed to issue new access token")
	}
	if cache != nil {
		if hash, err := cache.Get(ctx, key).Result(); err != nil || hash != tokenDigest(renewed.access) {
			t.Fatal("cache miss not repopulated")
		}
		// 缓存损坏和 Redis 断线时仍必须核对数据库。
		cache.Set(ctx, key, tokenDigest(pair.access), time.Minute)
		post(refreshSession, renewed, 200)
		closed := redis.NewClient(&redis.Options{Addr: "127.0.0.1:1"})
		closed.Close()
		redisClient = closed
		post(refreshSession, renewed, 200)
		redisClient = cache
	}
	post(logout, renewed, 200)
	if cache != nil {
		if count, err := cache.Exists(ctx, key).Result(); err != nil || count != 0 {
			t.Fatal("logout did not invalidate cached refresh")
		}
		cache.Set(ctx, key, tokenDigest(renewed.access), time.Minute)
	}
	post(refreshSession, renewed, 401)
	admin, err := createAdminSession(nil)
	if err != nil {
		t.Fatal(err)
	}
	post(refreshSession, admin, 401)
	post(refreshAdminSession, admin, 200)
	post(logout, credentials{refresh: admin.refresh}, 200)
	post(refreshAdminSession, admin, 401)
	legacy, err := signSession("u", "tester", "user")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec("INSERT INTO sessions(token_hash,user_id,created_at,expires_at) VALUES(?,?,?,?)", tokenDigest(legacy), "u", time.Now().UnixMilli(), time.Now().Add(time.Hour).UnixMilli()); err != nil {
		t.Fatal(err)
	}
	upgraded := post(refreshSession, credentials{access: legacy}, 200)
	if upgraded.refresh == "" {
		t.Fatal("legacy session not upgraded")
	}
	if _, err := db.Exec("UPDATE users SET disabled=1 WHERE id='u'"); err != nil {
		t.Fatal(err)
	}
	post(refreshSession, upgraded, 401)
}
