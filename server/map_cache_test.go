package noteatlas

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/redis/go-redis/v9"
)

func TestBroadcastCache(t *testing.T) {
	database, err := migrationSQLite(filepath.Join(t.TempDir(), "test.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	previousDB, previousDriver, previousRedis := db, dbDriver, redisClient
	db, dbDriver, redisClient = database, "sqlite", nil
	t.Cleanup(func() {
		db, dbDriver, redisClient = previousDB, previousDriver, previousRedis
		database.Close()
	})
	admin := user{ID: "u", Role: "admin"}
	// 模拟同一毫秒内连续写入或系统时钟回拨。
	version := time.Now().Add(time.Hour).UnixMilli()
	if _, err = db.Exec("INSERT INTO broadcast_maps(id,annotations_json,updated_at) VALUES(1,'[]',?)", version); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(`INSERT INTO user_maps(user_id,annotations_json,updated_at) VALUES('u','[{"id":"private"},{"id":"shared"}]',1)`); err != nil {
		t.Fatal(err)
	}
	checkPublic := func(expected string, updated int64) {
		t.Helper()
		w := httptest.NewRecorder()
		handleAPI(w, httptest.NewRequest(http.MethodGet, "/api/public-map", nil))
		var response mapResponse
		if err := json.Unmarshal(w.Body.Bytes(), &response); err != nil || w.Code != 200 ||
			response.BroadcastUpdatedAt != updated || strings.Contains(w.Body.String(), "private") {
			t.Fatalf("public map: %d %s", w.Code, w.Body.String())
		}
		raw, err := json.Marshal(response.BroadcastAnnotations)
		if err != nil || string(raw) != expected {
			t.Fatalf("broadcast: %s, want %s", raw, expected)
		}
	}
	save := func(body string, write func(http.ResponseWriter, *http.Request, user)) {
		t.Helper()
		w := httptest.NewRecorder()
		r := httptest.NewRequest(http.MethodPut, "/api/broadcast", strings.NewReader(body))
		write(w, r, admin)
		if w.Code != 200 {
			t.Fatalf("save: %d %s", w.Code, w.Body.String())
		}
	}
	save(`{"annotations":[{"id":"shared"}]}`, writeBroadcastAnnotations)
	checkPublic(`[{"id":"shared"}]`, version+1)
	addr := os.Getenv("REDIS_TEST_ADDR")
	if addr == "" {
		t.Skip("REDIS_TEST_ADDR 未设置")
	}
	client := redis.NewClient(&redis.Options{Addr: addr, MaxRetries: -1, ContextTimeoutEnabled: true})
	redisClient = client
	ctx := context.Background()
	key := broadcastCacheKey(version + 1)
	t.Cleanup(func() {
		client.Del(ctx, key, broadcastCacheKey(version+2), broadcastCacheKey(version+3))
		client.Close()
	})
	checkPublic(`[{"id":"shared"}]`, version+1)
	if ttl, err := client.TTL(ctx, key).Result(); err != nil || ttl <= 0 {
		t.Fatalf("cache TTL: %v, %v", ttl, err)
	}
	if _, err := db.Exec("UPDATE broadcast_maps SET annotations_json='invalid' WHERE id=1"); err != nil {
		t.Fatal(err)
	}
	checkPublic(`[{"id":"shared"}]`, version+1)
	w := httptest.NewRecorder()
	readMap(w, admin, nil)
	var response mapResponse
	if err := json.Unmarshal(w.Body.Bytes(), &response); err != nil || w.Code != 200 ||
		len(response.Annotations) != 2 || len(response.BroadcastAnnotations) != 1 {
		t.Fatalf("sync: %d %s", w.Code, w.Body.String())
	}
	save(`{"annotations":[{"id":"shared"},{"id":"other"}]}`, writeBroadcastAnnotations)
	// 模拟旧请求在新广播提交后才完成回填。
	cacheBroadcast(version+1, `[{"id":"shared"}]`)
	checkPublic(`[{"id":"shared"},{"id":"other"}]`, version+2)
	save(`{"annotations":[{"id":"private"}]}`, writeMap)
	checkPublic(`[{"id":"other"}]`, version+3)
	if err := client.Set(ctx, broadcastCacheKey(version+3), "invalid", time.Minute).Err(); err != nil {
		t.Fatal(err)
	}
	checkPublic(`[{"id":"other"}]`, version+3)
	redisClient = redis.NewClient(&redis.Options{Addr: addr})
	redisClient.Close()
	checkPublic(`[{"id":"other"}]`, version+3)
}
