package noteatlas

import (
	"context"
	"encoding/json"
	"strconv"
	"time"
)

const broadcastCacheTimeout = 100 * time.Millisecond

// 只缓存公共标注。数据库版本变化后，旧键自动过期，迟到的回填也只能写入旧键。
func broadcastCacheKey(updatedAt int64) string {
	return "note-atlas:broadcast:" + dbDriver + ":" + strconv.FormatInt(updatedAt, 10)
}

func cachedBroadcast(updatedAt int64) []json.RawMessage {
	ctx, cancel := context.WithTimeout(context.Background(), broadcastCacheTimeout)
	defer cancel()
	raw, err := redisClient.Get(ctx, broadcastCacheKey(updatedAt)).Bytes()
	if err != nil {
		return nil
	}
	var annotations []json.RawMessage
	if err = json.Unmarshal(raw, &annotations); err != nil {
		return nil
	}
	return annotations
}

func cacheBroadcast(updatedAt int64, raw string) {
	ctx, cancel := context.WithTimeout(context.Background(), broadcastCacheTimeout)
	defer cancel()
	redisClient.Set(ctx, broadcastCacheKey(updatedAt), raw, 5*time.Minute)
}
