package noteatlas

import (
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

// 由服务端为高德请求补充安全密钥，避免将密钥下发给浏览器。
func handleAMapProxy(w http.ResponseWriter, r *http.Request) {
	if amapSecurityCode == "" {
		http.Error(w, "AMAP_SECURITY_CODE is not configured", http.StatusServiceUnavailable)
		return
	}
	tail := strings.TrimPrefix(r.URL.Path, "/_AMapService/")
	base := "https://restapi.amap.com/" + tail
	if tail == "v4/map/styles" {
		base = "https://webapi.amap.com/v4/map/styles"
	}
	target, err := url.Parse(base)
	if err != nil {
		http.Error(w, "Invalid map path", 400)
		return
	}
	query := r.URL.Query()
	query.Set("jscode", amapSecurityCode)
	target.RawQuery = query.Encode()
	request, err := http.NewRequestWithContext(r.Context(), r.Method, target.String(), r.Body)
	if err != nil {
		http.Error(w, "Map request failed", 400)
		return
	}
	if contentType := r.Header.Get("Content-Type"); contentType != "" {
		request.Header.Set("Content-Type", contentType)
	}
	client := http.Client{Timeout: 60 * time.Second}
	response, err := client.Do(request)
	if err != nil {
		http.Error(w, "Map service proxy failed", http.StatusBadGateway)
		return
	}
	defer response.Body.Close()
	if contentType := response.Header.Get("Content-Type"); contentType != "" {
		w.Header().Set("Content-Type", contentType)
	}
	if cacheControl := response.Header.Get("Cache-Control"); cacheControl != "" {
		w.Header().Set("Cache-Control", cacheControl)
	} else {
		w.Header().Set("Cache-Control", "no-store")
	}
	w.WriteHeader(response.StatusCode)
	_, _ = io.Copy(w, response.Body)
}
