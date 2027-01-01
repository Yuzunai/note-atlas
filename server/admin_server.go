package noteatlas

import (
	"log"
	"net/http"
	"time"
)

func RunAdmin() {
	configDir = loadDotEnv()
	mux := http.NewServeMux()
	mux.HandleFunc("/healthz", healthCheck)
	mux.HandleFunc("/api/admin", identityProxy)
	mux.HandleFunc("/api/admin/", identityProxy)
	log.Fatal((&http.Server{Addr: ":" + envOr("PORT", "8082"), Handler: mux, ReadHeaderTimeout: 10 * time.Second}).ListenAndServe())
}

func handleAdminServer(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if r.Method == http.MethodPost {
		switch r.URL.Path {
		case "/api/admin/auth/login":
			adminLogin(w, r)
			return
		case "/api/admin/auth/refresh":
			refreshAdminSession(w, r)
			return
		case "/api/admin/auth/logout":
			logoutAdmin(w, r)
			return
		}
	}
	current, err := requireAdmin(r)
	if err != nil {
		writeError(w, err)
		return
	}
	handleAdminAPI(w, r, current)
}
