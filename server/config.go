package noteatlas

import (
	"os"
	"path/filepath"
	"strings"
)

// 从当前目录或上级目录加载配置，返回解析相对路径时使用的基准目录。
func loadDotEnv() string {
	filename := ""
	for _, candidate := range []string{".env", filepath.Join("..", ".env")} {
		if _, err := os.Stat(candidate); err == nil {
			filename = candidate
			break
		}
	}
	if filename == "" {
		cwd, _ := os.Getwd()
		return cwd
	}
	content, err := os.ReadFile(filename)
	if err != nil {
		cwd, _ := os.Getwd()
		return cwd
	}
	for _, line := range strings.Split(string(content), "\n") {
		line = strings.TrimSpace(line)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		key, value, ok := strings.Cut(line, "=")
		if !ok {
			continue
		}
		key = strings.TrimSpace(key)
		value = strings.TrimSpace(value)
		if len(value) >= 2 && ((value[0] == '"' && value[len(value)-1] == '"') || (value[0] == '\'' && value[len(value)-1] == '\'')) {
			value = value[1 : len(value)-1]
		}
		if _, exists := os.LookupEnv(key); !exists {
			_ = os.Setenv(key, value)
		}
	}
	directory, err := filepath.Abs(filepath.Dir(filename))
	if err != nil {
		cwd, _ := os.Getwd()
		return cwd
	}
	return directory
}

func envOr(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}

func resolveConfigPath(filename string) string {
	if filepath.IsAbs(filename) {
		return filename
	}
	return filepath.Join(configDir, filename)
}
