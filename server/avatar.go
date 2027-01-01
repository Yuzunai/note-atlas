package noteatlas

import (
	"bytes"
	"database/sql"
	"encoding/base64"
	"image/png"
	"net/http"
	"strings"
)

func handleAvatar(w http.ResponseWriter, r *http.Request, current user) {
	if r.Method == http.MethodGet {
		var avatar sql.NullString
		if err := db.QueryRow("SELECT avatar_data FROM users WHERE id=? AND deleted_at=0", current.ID).Scan(&avatar); err != nil {
			writeJSON(w, 500, map[string]string{"error": "读取头像失败"})
			return
		}
		writeJSON(w, 200, map[string]string{"avatar": avatar.String})
		return
	}
	var req struct {
		Avatar string `json:"avatar"`
	}
	if err := decodeJSON(w, r, 1024*1024, &req); err != nil {
		writeError(w, err)
		return
	}
	if req.Avatar != "" {
		const prefix = "data:image/png;base64,"
		if !strings.HasPrefix(req.Avatar, prefix) {
			writeJSON(w, 400, map[string]string{"error": "头像格式不正确"})
			return
		}
		data, err := base64.StdEncoding.DecodeString(strings.TrimPrefix(req.Avatar, prefix))
		if err != nil || len(data) > 512*1024 {
			writeJSON(w, 400, map[string]string{"error": "头像格式不正确"})
			return
		}
		config, err := png.DecodeConfig(bytes.NewReader(data))
		if err != nil || config.Width < 1 || config.Height < 1 || config.Width > 512 || config.Height > 512 {
			writeJSON(w, 400, map[string]string{"error": "头像尺寸不正确"})
			return
		}
		if _, err = png.Decode(bytes.NewReader(data)); err != nil {
			writeJSON(w, 400, map[string]string{"error": "头像格式不正确"})
			return
		}
	}
	if _, err := db.Exec("UPDATE users SET avatar_data=? WHERE id=? AND deleted_at=0", req.Avatar, current.ID); err != nil {
		writeJSON(w, 500, map[string]string{"error": "保存头像失败"})
		return
	}
	var saved sql.NullString
	if err := db.QueryRow("SELECT avatar_data FROM users WHERE id=? AND deleted_at=0", current.ID).Scan(&saved); err != nil || saved.String != req.Avatar {
		writeJSON(w, 500, map[string]string{"error": "确认头像保存失败"})
		return
	}
	writeJSON(w, 200, map[string]string{"avatar": saved.String})
}
