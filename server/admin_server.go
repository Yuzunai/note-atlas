package fieldmap

import (
	"log"
	"net/http"
	"time"
)

func RunAdmin() {
	configDir = loadDotEnv()
	adminPassword = loadAdminPassword()
	if err := openDatabase(); err != nil {
		log.Fatal(err)
	}
	defer db.Close()
	mux := http.NewServeMux()
	mux.HandleFunc("/healthz", healthCheck)
	mux.HandleFunc("/api/admin/", handleAdminServer)
	mux.HandleFunc("/api/admin", handleAdminServer)
	port := envOr("PORT", "8082")
	server := &http.Server{Addr: ":" + port, Handler: mux, ReadHeaderTimeout: 10 * time.Second, IdleTimeout: 60 * time.Second}
	log.Printf("FieldMap admin backend listening on %s", port)
	log.Fatal(server.ListenAndServe())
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
