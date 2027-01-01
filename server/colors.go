package noteatlas

import (
	"encoding/json"
	"net/http"
	"regexp"
	"time"
)

type colorSettings struct {
	Palette      []string `json:"palette"`
	DefaultColor string   `json:"defaultColor"`
}

var colorPattern = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)

func writeColorSettings(w http.ResponseWriter, r *http.Request, current user) {
	var settings colorSettings
	if err := decodeJSON(w, r, 4096, &settings); err != nil {
		writeError(w, err)
		return
	}
	valid := len(settings.Palette) == 8 && colorPattern.MatchString(settings.DefaultColor)
	for _, color := range settings.Palette {
		valid = valid && colorPattern.MatchString(color)
	}
	if !valid {
		writeJSON(w, 400, map[string]string{"error": "颜色设置格式不正确"})
		return
	}
	raw, err := json.Marshal(settings)
	if err != nil {
		writeJSON(w, 500, map[string]string{"error": "保存颜色设置失败"})
		return
	}
	updated := time.Now().UnixMilli()
	query := `INSERT INTO user_maps(user_id,annotations_json,updated_at,color_settings,color_updated_at) VALUES(?,'[]',0,?,?)
        ON CONFLICT(user_id) DO UPDATE SET color_settings=excluded.color_settings,color_updated_at=excluded.color_updated_at`
	if dbDriver == "mysql" {
		query = `INSERT INTO user_maps(user_id,annotations_json,updated_at,color_settings,color_updated_at) VALUES(?,'[]',0,?,?)
            ON DUPLICATE KEY UPDATE color_settings=VALUES(color_settings),color_updated_at=VALUES(color_updated_at)`
	}
	if _, err = db.Exec(query, current.ID, string(raw), updated); err != nil {
		writeJSON(w, 500, map[string]string{"error": "保存颜色设置失败"})
		return
	}
	writeJSON(w, 200, map[string]int64{"colorUpdatedAt": updated})
}
