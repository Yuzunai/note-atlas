package noteatlas

import (
	"os"
	"time"

	"github.com/redis/go-redis/v9"
)

var redisClient *redis.Client

func initRedis() {
	addr := os.Getenv("REDIS_ADDR")
	if addr == "" {
		return
	}
	redisClient = redis.NewClient(&redis.Options{
		Addr: addr, Password: os.Getenv("REDIS_PASSWORD"),
		DialTimeout: 300 * time.Millisecond, ReadTimeout: 200 * time.Millisecond,
		WriteTimeout: 200 * time.Millisecond, PoolTimeout: 300 * time.Millisecond,
		MaxRetries: -1, ContextTimeoutEnabled: true,
	})
}
