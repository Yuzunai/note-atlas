package noteatlas

import (
	"crypto/rsa"
	"crypto/x509"
	"encoding/pem"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"sync"
	"time"
)

var identityMode bool
var signingKey *rsa.PrivateKey
var publicKeyMu sync.Mutex
var cachedPublicKey *rsa.PublicKey

// RunIdentity 使用独立的 SQLite 身份库，对外提供账号接口，对内提供公钥和会话检查。
func RunIdentity() {
	identityMode = true
	databasePath := os.Getenv("DATABASE_PATH")
	configDir = loadDotEnv()
	if databasePath == "" {
		databasePath = filepath.Join(configDir, "data", "identity.sqlite")
	}
	_ = os.Setenv("DATABASE_DRIVER", "sqlite")
	_ = os.Setenv("DATABASE_PATH", databasePath)
	if err := loadSigningKey(); err != nil {
		log.Fatal(err)
	}
	adminPassword = loadAdminPassword()
	if err := openDatabase(); err != nil {
		log.Fatal(err)
	}
	defer db.Close()
	mux := http.NewServeMux()
	mux.HandleFunc("/healthz", healthCheck)
	mux.HandleFunc("/internal/public-key", func(w http.ResponseWriter, r *http.Request) {
		raw, err := x509.MarshalPKIXPublicKey(&signingKey.PublicKey)
		if err != nil {
			http.Error(w, "key error", 500)
			return
		}
		w.Header().Set("Content-Type", "application/x-pem-file")
		_, _ = w.Write(pem.EncodeToMemory(&pem.Block{Type: "PUBLIC KEY", Bytes: raw}))
	})
	mux.HandleFunc("/internal/session", func(w http.ResponseWriter, r *http.Request) {
		token, ok := requestSessionToken(r)
		if !ok || !verifyIdentityToken(token) {
			writeJSON(w, 401, map[string]string{"error": "登录已失效"})
			return
		}
		current, err := authenticatedUser(r)
		if err != nil {
			writeError(w, err)
			return
		}
		writeJSON(w, 200, current)
	})
	mux.HandleFunc("/api/admin", handleAdminServer)
	mux.HandleFunc("/api/admin/", handleAdminServer)
	mux.HandleFunc("/api/auth/", handleAPI)
	mux.HandleFunc("/api/avatar", handleAPI)
	port := envOr("PORT", "8083")
	log.Printf("NoteAtlas identity listening on %s", port)
	log.Fatal((&http.Server{Addr: ":" + port, Handler: mux, ReadHeaderTimeout: 10 * time.Second}).ListenAndServe())
}
