// VoxScribe — Local speech-to-text UI and OpenAI-compatible API proxy.
package main

import (
	"embed"
	"encoding/json"
	"fmt"
	"io/fs"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/ryan-winkler/voxscribe/internal/config"
	"github.com/ryan-winkler/voxscribe/internal/proxy"
	localtls "github.com/ryan-winkler/voxscribe/internal/tls"
	"github.com/ryan-winkler/voxscribe/internal/vault"
)

//go:embed all:web
var webFS embed.FS

// runtimeSettings holds settings that can be changed via the UI at runtime.
type runtimeSettings struct {
	mu          sync.RWMutex
	VaultDir    string `json:"vault_dir"`
	DownloadDir string `json:"download_dir"`
	Language    string `json:"language"`
	Model       string `json:"model"`
	AutoSave    bool   `json:"auto_save"`
	AutoCopy    bool   `json:"auto_copy"`
	Prompt      string `json:"prompt"`
	VadFilter   bool   `json:"vad_filter"`
	WhisperURL  string `json:"whisper_url"`
	OllamaURL   string `json:"ollama_url"`
}

func main() {
	logger := slog.New(slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{Level: slog.LevelInfo}))
	cfg := config.Load()

	// Initialize runtime settings from config
	settings := &runtimeSettings{
		VaultDir:    cfg.VaultDir,
		DownloadDir: envOrDefault("VOXSCRIBE_DOWNLOAD_DIR", ""),
		Language:    envOrDefault("VOXSCRIBE_LANGUAGE", "en"),
		Model:       envOrDefault("VOXSCRIBE_MODEL", "large-v3"),
		AutoSave:    cfg.VaultDir != "",
		AutoCopy:    true,
		Prompt:      envOrDefault("VOXSCRIBE_PROMPT", ""),
		VadFilter:   false,
		WhisperURL:  cfg.WhisperURL,
		OllamaURL:   cfg.OllamaURL,
	}

	// Initialize components
	whisperProxy := proxy.New(cfg.WhisperURL, logger)

	mux := http.NewServeMux()

	// --- Auth middleware ---
	withAuth := func(next http.HandlerFunc) http.HandlerFunc {
		if cfg.AuthToken == "" {
			return next
		}
		return func(w http.ResponseWriter, r *http.Request) {
			token := r.Header.Get("Authorization")
			if token != "Bearer "+cfg.AuthToken {
				http.Error(w, `{"error": "unauthorized"}`, http.StatusUnauthorized)
				return
			}
			next(w, r)
		}
	}

	// --- Security headers middleware ---
	secure := func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("X-Content-Type-Options", "nosniff")
			w.Header().Set("X-Frame-Options", "DENY")
			w.Header().Set("Referrer-Policy", "strict-origin-when-cross-origin")
			w.Header().Set("Permissions-Policy", "microphone=(self)")
			next.ServeHTTP(w, r)
		})
	}

	// --- API routes (OpenAI-compatible) ---
	mux.HandleFunc("/v1/audio/transcriptions", withAuth(whisperProxy.Transcribe))
	mux.HandleFunc("/v1/audio/translations", withAuth(whisperProxy.Translate))

	// --- Vault save endpoint ---
	mux.HandleFunc("/api/vault/save", withAuth(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			http.Error(w, `{"error": "method not allowed"}`, http.StatusMethodNotAllowed)
			return
		}

		var req struct {
			Text     string `json:"text"`
			Language string `json:"language"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			http.Error(w, `{"error": "invalid request body"}`, http.StatusBadRequest)
			return
		}

		settings.mu.RLock()
		dir := settings.VaultDir
		settings.mu.RUnlock()

		saver := vault.New(dir, logger)
		if saver == nil {
			http.Error(w, `{"error": "vault directory not configured — set it in Settings"}`, http.StatusNotImplemented)
			return
		}

		file, err := saver.Save(req.Text, req.Language)
		if err != nil {
			logger.Error("vault save failed", "error", err)
			http.Error(w, `{"error": "save failed"}`, http.StatusInternalServerError)
			return
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]string{"file": file, "status": "saved"})
	}))

	// --- Settings API ---
	mux.HandleFunc("/api/settings", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")

		switch r.Method {
		case http.MethodGet:
			settings.mu.RLock()
			json.NewEncoder(w).Encode(settings)
			settings.mu.RUnlock()

		case http.MethodPut:
			var update runtimeSettings
			if err := json.NewDecoder(r.Body).Decode(&update); err != nil {
				http.Error(w, `{"error": "invalid request body"}`, http.StatusBadRequest)
				return
			}

			settings.mu.Lock()
			if update.VaultDir != "" {
				settings.VaultDir = update.VaultDir
			}
			if update.DownloadDir != "" {
				settings.DownloadDir = update.DownloadDir
			}
			if update.Language != "" {
				settings.Language = update.Language
			}
			if update.Model != "" {
				settings.Model = update.Model
			}
			settings.AutoSave = update.AutoSave
			settings.AutoCopy = update.AutoCopy
			settings.Prompt = update.Prompt
			settings.VadFilter = update.VadFilter
			if update.WhisperURL != "" {
				settings.WhisperURL = update.WhisperURL
				whisperProxy = proxy.New(update.WhisperURL, logger)
			}
			if update.OllamaURL != "" {
				settings.OllamaURL = update.OllamaURL
			}
			settings.mu.Unlock()

			logger.Info("settings updated",
				"vault_dir", settings.VaultDir,
				"language", settings.Language,
				"auto_save", settings.AutoSave,
			)

			json.NewEncoder(w).Encode(map[string]string{"status": "saved"})

		default:
			http.Error(w, `{"error": "method not allowed"}`, http.StatusMethodNotAllowed)
		}
	})

	// --- Health check ---
	mux.HandleFunc("/healthz", func(w http.ResponseWriter, r *http.Request) {
		status := map[string]any{
			"status":    "ok",
			"timestamp": time.Now().UTC().Format(time.RFC3339),
			"version":   "0.1.0",
			"whisper":   "unknown",
			"ollama":    "disabled",
			"vault":     settings.VaultDir != "",
			"tls":       cfg.EnableTLS,
		}

		if err := whisperProxy.Health(); err != nil {
			status["whisper"] = "unreachable"
		} else {
			status["whisper"] = "connected"
		}

		if cfg.EnableOllama {
			status["ollama"] = "enabled"
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(status)
	})

	// --- Config endpoint (non-sensitive) ---
	mux.HandleFunc("/api/config", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]any{
			"vault_enabled":  settings.VaultDir != "",
			"ollama_enabled": cfg.EnableOllama,
			"auth_required":  cfg.AuthToken != "",
			"tls_enabled":    cfg.EnableTLS,
		})
	})

	// --- Static web UI ---
	webSub, err := fs.Sub(webFS, "web")
	if err != nil {
		logger.Error("failed to load embedded web files", "error", err)
		os.Exit(1)
	}
	mux.Handle("/", http.FileServer(http.FS(webSub)))

	// --- Start server ---
	server := &http.Server{
		Addr:         cfg.ListenAddr(),
		Handler:      secure(mux),
		ReadTimeout:  120 * time.Second,
		WriteTimeout: 120 * time.Second,
		IdleTimeout:  60 * time.Second,
	}

	proto := "http"

	if cfg.EnableTLS {
		// Auto-generate self-signed TLS certificate
		certDir := filepath.Join(os.Getenv("HOME"), ".config", "voxscribe", "tls")
		hostnames := []string{"localhost", "voxscribe.local"}

		// Add custom hostnames from env
		if extra := os.Getenv("VOXSCRIBE_TLS_HOSTNAMES"); extra != "" {
			for _, h := range strings.Split(extra, ",") {
				hostnames = append(hostnames, strings.TrimSpace(h))
			}
		}

		tlsConfig, err := localtls.GenerateOrLoad(certDir, hostnames, logger)
		if err != nil {
			logger.Error("TLS setup failed, falling back to HTTP", "error", err)
		} else {
			server.TLSConfig = tlsConfig
			proto = "https"
		}
	}

	logger.Info("VoxScribe starting",
		"addr", cfg.ListenAddr(),
		"proto", proto,
		"whisper", cfg.WhisperURL,
		"vault", settings.VaultDir,
		"ollama", cfg.EnableOllama,
		"auth", cfg.AuthToken != "",
	)

	fmt.Fprintf(os.Stderr, "\n  🎙️  VoxScribe v0.1.0\n  → %s://%s\n  → API: %s://%s/v1/audio/transcriptions\n  → Health: %s://%s/healthz\n\n", proto, cfg.ListenAddr(), proto, cfg.ListenAddr(), proto, cfg.ListenAddr())

	if proto == "https" {
		// TLS certs are in the TLSConfig, use empty string paths
		if err := server.ListenAndServeTLS("", ""); err != nil {
			logger.Error("server failed", "error", err)
			os.Exit(1)
		}
	} else {
		if err := server.ListenAndServe(); err != nil {
			logger.Error("server failed", "error", err)
			os.Exit(1)
		}
	}
}

func envOrDefault(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}
