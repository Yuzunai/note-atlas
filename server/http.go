package noteatlas

import (
	"encoding/json"
	"io"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strings"
)

type apiError struct {
	status  int
	message string
}

func decodeJSON(w http.ResponseWriter, r *http.Request, limit int64, dst any) *apiError {
	defer r.Body.Close()
	decoder := json.NewDecoder(io.LimitReader(r.Body, limit+1))
	if err := decoder.Decode(dst); err != nil {
		return &apiError{http.StatusBadRequest, "JSON 格式不正确"}
	}
	return nil
}

func writeError(w http.ResponseWriter, err *apiError) {
	writeJSON(w, err.status, map[string]string{"error": err.message})
}

func writeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(value)
}

// 开发时可使用独立的 Vite 服务，部署时由主应用提供构建产物。
func serveApp(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		http.NotFound(w, r)
		return
	}
	clean := path.Clean("/" + r.URL.Path)
	name := strings.TrimPrefix(clean, "/")
	if name == "" {
		name = "index.html"
	}
	staticDir := os.Getenv("STATIC_DIR")
	if staticDir == "" {
		staticDir = "dist"
		if _, err := os.Stat(resolveConfigPath(staticDir)); err != nil {
			parentStaticDir := filepath.Join("..", "dist")
			if _, parentErr := os.Stat(resolveConfigPath(parentStaticDir)); parentErr == nil {
				staticDir = parentStaticDir
			}
		}
	}
	serveStaticDirectory(w, r, resolveConfigPath(staticDir), "/")
}

func serveStaticDirectory(w http.ResponseWriter, r *http.Request, directory, prefix string) {
	root, err := filepath.Abs(directory)
	if err != nil {
		http.Error(w, "App unavailable", 500)
		return
	}
	name := strings.TrimPrefix(r.URL.Path, prefix)
	name = path.Clean("/" + name)
	name = strings.TrimPrefix(name, "/")
	if name == "" {
		name = "index.html"
	}
	candidate, err := filepath.Abs(filepath.Join(root, filepath.FromSlash(name)))
	if err != nil {
		http.NotFound(w, r)
		return
	}
	relative, err := filepath.Rel(root, candidate)
	if err != nil || strings.HasPrefix(relative, "..") {
		http.NotFound(w, r)
		return
	}
	if info, err := os.Stat(candidate); err != nil || info.IsDir() {
		candidate = filepath.Join(root, "index.html")
	}
	if ext := filepath.Ext(candidate); ext == ".html" {
		w.Header().Set("Cache-Control", "no-cache")
	} else {
		w.Header().Set("Cache-Control", "public, max-age=86400")
	}
	http.ServeFile(w, r, candidate)
}
