package fieldmap

import (
	"bytes"
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"errors"
	"io"
	"log"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"path/filepath"
	"sync"
	"time"
)

var identityMode bool
var signingKey *rsa.PrivateKey
var publicKeyMu sync.Mutex
var cachedPublicKey *rsa.PublicKey

type tokenClaims struct {
	Subject  string `json:"sub"`
	Username string `json:"username"`
	Role     string `json:"role"`
	Avatar   string `json:"avatar,omitempty"`
	Issuer   string `json:"iss"`
	Audience string `json:"aud"`
	Expires  int64  `json:"exp"`
	ID       string `json:"jti"`
}

func loadSigningKey() error {
	filename := envOr("IDENTITY_KEY_FILE", "./data/identity-signing.pem")
	if err := os.MkdirAll(filepath.Dir(filename), 0700); err != nil {
		return err
	}
	data, err := os.ReadFile(filename)
	if errors.Is(err, os.ErrNotExist) {
		key, genErr := rsa.GenerateKey(rand.Reader, 3072)
		if genErr != nil {
			return genErr
		}
		data = pem.EncodeToMemory(&pem.Block{Type: "RSA PRIVATE KEY", Bytes: x509.MarshalPKCS1PrivateKey(key)})
		f, createErr := os.OpenFile(filename, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
		if createErr != nil {
			return createErr
		}
		_, err = f.Write(data)
		closeErr := f.Close()
		if err != nil {
			return err
		}
		if closeErr != nil {
			return closeErr
		}
	} else if err != nil {
		return err
	}
	block, _ := pem.Decode(data)
	if block == nil {
		return errors.New("invalid identity key")
	}
	signingKey, err = x509.ParsePKCS1PrivateKey(block.Bytes)
	if err != nil || signingKey.N.BitLen() < 2048 {
		return errors.New("invalid RSA signing key")
	}
	return nil
}

func signSession(id, name, role string) (string, error) {
	if signingKey == nil {
		return "", errors.New("identity signing key unavailable")
	}
	nonce := make([]byte, 24)
	if _, err := rand.Read(nonce); err != nil {
		return "", err
	}
	avatar := ""
	if id != "admin" {
		var exists int
		if err := db.QueryRow("SELECT CASE WHEN avatar_data IS NOT NULL AND avatar_data<>'' THEN 1 ELSE 0 END FROM users WHERE id=?", id).Scan(&exists); err == nil && exists != 0 {
			avatar = "/api/avatar"
		}
	}
	claims := tokenClaims{id, name, role, avatar, "fieldmap-identity", "fieldmap", time.Now().Add(sessionTTL).Unix(), base64.RawURLEncoding.EncodeToString(nonce)}
	payload, err := json.Marshal(claims)
	if err != nil {
		return "", err
	}
	enc := base64.RawURLEncoding
	message := enc.EncodeToString([]byte(`{"alg":"RS256","typ":"JWT"}`)) + "." + enc.EncodeToString(payload)
	hash := sha256.Sum256([]byte(message))
	signature, err := rsa.SignPKCS1v15(rand.Reader, signingKey, crypto.SHA256, hash[:])
	if err != nil {
		return "", err
	}
	return message + "." + enc.EncodeToString(signature), nil
}

func identityURL() string { return envOr("IDENTITY_URL", "http://127.0.0.1:8083") }
func identityProxy(w http.ResponseWriter, r *http.Request) {
	target, err := url.Parse(identityURL())
	if err != nil {
		http.Error(w, "identity unavailable", 503)
		return
	}
	proxy := httputil.NewSingleHostReverseProxy(target)
	proxy.ErrorHandler = func(w http.ResponseWriter, r *http.Request, err error) {
		writeJSON(w, 503, map[string]string{"error": "身份服务暂不可用"})
	}
	proxy.ServeHTTP(w, r)
}

func verifyIdentityToken(token string) bool {
	publicKeyMu.Lock()
	key := cachedPublicKey
	if identityMode && signingKey != nil {
		key = &signingKey.PublicKey
	}
	publicKeyMu.Unlock()
	if key == nil {
		client := &http.Client{Timeout: 4 * time.Second}
		resp, err := client.Get(identityURL() + "/internal/public-key")
		if err != nil {
			return false
		}
		defer resp.Body.Close()
		if resp.StatusCode != 200 {
			return false
		}
		raw, err := io.ReadAll(io.LimitReader(resp.Body, 16384))
		if err != nil {
			return false
		}
		block, _ := pem.Decode(raw)
		if block == nil {
			return false
		}
		parsed, err := x509.ParsePKIXPublicKey(block.Bytes)
		if err != nil {
			return false
		}
		var ok bool
		key, ok = parsed.(*rsa.PublicKey)
		if !ok || key.N.BitLen() < 2048 {
			return false
		}
		publicKeyMu.Lock()
		cachedPublicKey = key
		publicKeyMu.Unlock()
	}
	parts := bytes.Split([]byte(token), []byte("."))
	if len(parts) != 3 {
		return false
	}
	enc := base64.RawURLEncoding
	header, err := enc.DecodeString(string(parts[0]))
	if err != nil {
		return false
	}
	var h struct {
		Alg string `json:"alg"`
	}
	if json.Unmarshal(header, &h) != nil || h.Alg != "RS256" {
		return false
	}
	signature, err := enc.DecodeString(string(parts[2]))
	if err != nil {
		return false
	}
	hash := sha256.Sum256(bytes.Join(parts[:2], []byte(".")))
	if rsa.VerifyPKCS1v15(key, crypto.SHA256, hash[:], signature) != nil {
		return false
	}
	payload, err := enc.DecodeString(string(parts[1]))
	if err != nil {
		return false
	}
	var claims tokenClaims
	return json.Unmarshal(payload, &claims) == nil && claims.Issuer == "fieldmap-identity" && claims.Audience == "fieldmap" && claims.Subject != "" && claims.Expires > time.Now().Unix()
}

func remoteIdentity(token string) (user, *apiError) {
	denied := &apiError{http.StatusUnauthorized, "登录已失效，请重新登录"}
	if !verifyIdentityToken(token) {
		return user{}, denied
	}
	req, err := http.NewRequest(http.MethodGet, identityURL()+"/internal/session", nil)
	if err != nil {
		return user{}, denied
	}
	req.Header.Set("Authorization", "Bearer "+token)
	resp, err := (&http.Client{Timeout: 4 * time.Second}).Do(req)
	if err != nil {
		return user{}, &apiError{503, "身份服务暂不可用"}
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return user{}, denied
	}
	var result user
	if json.NewDecoder(io.LimitReader(resp.Body, 8192)).Decode(&result) != nil {
		return user{}, denied
	}
	return result, nil
}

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
