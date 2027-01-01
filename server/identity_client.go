package noteatlas

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httputil"
	"net/url"
	"time"
)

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

// 本地验签后再查询身份服务，获取当前有效的角色和会话状态。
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
