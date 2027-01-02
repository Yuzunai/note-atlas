package noteatlas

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
	"net/http"
	"os"
	"path/filepath"
	"time"
)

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

// 签发时只携带头像引用，图片仍由受会话保护的接口提供。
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
	claims := tokenClaims{id, name, role, avatar, "note-atlas-identity", "note-atlas", time.Now().Add(sessionTTL).Unix(), base64.RawURLEncoding.EncodeToString(nonce)}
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

// 先验证令牌签名和有效期，账号禁用与退出状态由会话查询确认。
func verifyIdentityToken(token string) bool {
	return validIdentityTokenUntil(token, time.Now())
}

func validIdentityTokenUntil(token string, until time.Time) bool {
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
	if json.Unmarshal(payload, &claims) != nil || claims.Subject == "" || claims.Expires <= until.Unix() {
		return false
	}
	// 旧会话在原有效期内仍可使用，签发方和受众必须成对匹配。
	return (claims.Issuer == "note-atlas-identity" && claims.Audience == "note-atlas") ||
		(claims.Issuer == "fieldmap-identity" && claims.Audience == "fieldmap")
}
