package noteatlas

import (
	"crypto/rand"
	"encoding/base64"
	"net/http"
	"net/url"
	"time"
)

type inviteRequest struct {
	MaxUses        *int `json:"maxUses"`
	ExpiresInHours int  `json:"expiresInHours"`
}

type inviteRecord struct {
	Code      string `json:"code"`
	CreatedAt int64  `json:"createdAt"`
	ExpiresAt int64  `json:"expiresAt"`
	MaxUses   int    `json:"maxUses"`
	UsedCount int    `json:"usedCount"`
	Revoked   bool   `json:"revoked"`
}

func listInvites(w http.ResponseWriter) {
	rows, err := db.Query("SELECT code,created_at,expires_at,max_uses,used_count,revoked FROM invite_codes WHERE deleted_at=0 ORDER BY created_at DESC")
	if err != nil {
		writeJSON(w, 500, map[string]string{"error": "读取邀请码失败"})
		return
	}
	defer rows.Close()
	items := make([]inviteRecord, 0)
	for rows.Next() {
		var item inviteRecord
		var revoked int
		if err = rows.Scan(&item.Code, &item.CreatedAt, &item.ExpiresAt, &item.MaxUses, &item.UsedCount, &revoked); err != nil {
			writeJSON(w, 500, map[string]string{"error": "读取邀请码失败"})
			return
		}
		item.Revoked = revoked != 0
		items = append(items, item)
	}
	writeJSON(w, 200, map[string]any{"invites": items})
}

func createInvite(w http.ResponseWriter, r *http.Request, current user) {
	var request inviteRequest
	if err := decodeJSON(w, r, 4096, &request); err != nil {
		writeError(w, err)
		return
	}
	maxUses := 1
	if request.MaxUses != nil {
		maxUses = *request.MaxUses
	}
	if maxUses < 0 || maxUses > 10000 || request.ExpiresInHours < 0 || request.ExpiresInHours > 87600 {
		writeJSON(w, 400, map[string]string{"error": "邀请码次数或有效期超出范围"})
		return
	}
	bytes := make([]byte, 18)
	if _, err := rand.Read(bytes); err != nil {
		writeJSON(w, 500, map[string]string{"error": "生成邀请码失败"})
		return
	}
	code := base64.RawURLEncoding.EncodeToString(bytes)
	now := time.Now()
	expires := int64(0)
	if request.ExpiresInHours > 0 {
		expires = now.Add(time.Duration(request.ExpiresInHours) * time.Hour).UnixMilli()
	}
	_, err := db.Exec("INSERT INTO invite_codes(code,created_by,created_at,expires_at,max_uses,used_count,revoked) VALUES(?,?,?,?,?,0,0)", code, current.ID, now.UnixMilli(), expires, maxUses)
	if err != nil {
		writeJSON(w, 500, map[string]string{"error": "保存邀请码失败"})
		return
	}
	writeJSON(w, 201, inviteRecord{Code: code, CreatedAt: now.UnixMilli(), ExpiresAt: expires, MaxUses: maxUses})
}

// 失效邀请码仍保留记录，通过删除时间从有效列表中移除。
func deleteRevokedInvite(w http.ResponseWriter, code string) {
	code, err := url.PathUnescape(code)
	if err != nil {
		writeJSON(w, 400, map[string]string{"error": "邀请码格式错误"})
		return
	}
	result, err := db.Exec("UPDATE invite_codes SET deleted_at=1 WHERE deleted_at=0 AND code=? AND (revoked=1 OR (expires_at>0 AND expires_at<=?) OR (max_uses>0 AND used_count>=max_uses))", code, time.Now().UnixMilli())
	if err != nil {
		writeJSON(w, 500, map[string]string{"error": "删除邀请码失败"})
		return
	}
	count, _ := result.RowsAffected()
	if count == 0 {
		writeJSON(w, 404, map[string]string{"error": "邀请码不存在或仍然有效"})
		return
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func revokeInvite(w http.ResponseWriter, r *http.Request, code string) {
	code, err := url.PathUnescape(code)
	if err != nil {
		writeJSON(w, 400, map[string]string{"error": "邀请码格式错误"})
		return
	}
	result, err := db.Exec("UPDATE invite_codes SET revoked=1 WHERE deleted_at=0 AND code=?", code)
	if err != nil {
		writeJSON(w, 500, map[string]string{"error": "撤销邀请码失败"})
		return
	}
	count, _ := result.RowsAffected()
	if count == 0 {
		writeJSON(w, 404, map[string]string{"error": "邀请码不存在"})
		return
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}
