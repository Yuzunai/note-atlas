package noteatlas

import (
	"database/sql"
	"log"
	"net/http"
	"os"
	"regexp"
	"strings"
	"time"
)

var (
	usernamePattern  = regexp.MustCompile(`^[\p{L}\p{N}_.-]{3,32}$`)
	db               *sql.DB
	amapKey          string
	amapSecurityCode string
	configDir        string
	adminPassword    string
)

// RunMain 启动地图服务。迁移命令复用同一套配置，但无需启动 HTTP 服务。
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
	if err := initializeAnnotationIndex(db); err != nil {
		log.Fatal(err)
	}
	initRedis()
	port := envOr("PORT", "8080")
	mux := http.NewServeMux()
	mux.HandleFunc("/healthz", healthCheck)
	mux.HandleFunc("/api/", handleAPI)
	mux.HandleFunc("/_AMapService/", handleAMapProxy)
	mux.HandleFunc("/", serveApp)
	server := &http.Server{Addr: ":" + port, Handler: mux, ReadHeaderTimeout: 10 * time.Second, IdleTimeout: 60 * time.Second}
	log.Printf("NoteAtlas Go backend listening on %s", port)
	log.Fatal(server.ListenAndServe())
}

func healthCheck(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.NotFound(w, r)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

// 地图和身份服务共用路由。只有身份进程直接访问账号和头像，其余进程转发请求。
func handleAPI(w http.ResponseWriter, r *http.Request) {
	if !identityMode && (strings.HasPrefix(r.URL.Path, "/api/auth/") || r.URL.Path == "/api/avatar") {
		identityProxy(w, r)
		return
	}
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
	if r.URL.Path == "/api/annotations" && r.Method == http.MethodGet {
		current, err := authenticatedUser(r)
		if err != nil {
			writeError(w, err)
			return
		}
		readAnnotationList(w, r, current)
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
