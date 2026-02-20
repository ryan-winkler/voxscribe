# AGENTS.md

Instructions for AI coding agents working on this repository.

## Project Overview

VoxScribe is a Go web application that provides a browser UI and OpenAI-compatible API proxy for local Whisper speech-to-text. It acts as a frontend for [whisper-fastapi](https://github.com/heimoshuiyu/whisper-fastapi).

## Tech Stack

- **Language**: Go (1.21+)
- **HTTP**: `net/http` (stdlib only, no frameworks)
- **Frontend**: Vanilla HTML/CSS/JS (embedded via `go:embed`)
- **Config**: Environment variables only
- **Dependencies**: Zero external Go dependencies

## Project Structure

```
voxscribe/
├── cmd/voxscribe/
│   ├── main.go          # Entry point, HTTP server, routing
│   └── web/             # Embedded static files
│       ├── index.html   # Single-page app
│       ├── style.css    # Dark theme, responsive
│       └── app.js       # Recording, upload, transcription
├── internal/
│   ├── config/config.go # Env var configuration
│   ├── proxy/proxy.go   # OpenAI API proxy to Whisper backend
│   └── vault/vault.go   # Optional Obsidian vault autosave
├── Dockerfile           # Multi-stage build
├── README.md            # User documentation
└── AGENTS.md            # This file
```

## Build Commands

```bash
# Build binary
go build -o voxscribe ./cmd/voxscribe

# Run tests
go test ./...

# Run locally (requires whisper-fastapi on :5000)
go run ./cmd/voxscribe

# Build Docker image
docker build -t voxscribe .
```

## Key Design Decisions

1. **Zero Go dependencies** — stdlib only for maintainability
2. **Embedded web files** — single binary deployment, no static file management
3. **Proxy pattern** — VoxScribe doesn't run Whisper, it proxies to a backend. This keeps the binary small and the model management separate.
4. **Env var config** — no config files, no secrets on disk
5. **Optional auth** — `VOXSCRIBE_AUTH_TOKEN` enables Bearer token auth on API endpoints

## API Contracts

- `POST /v1/audio/transcriptions` — OpenAI Whisper-compatible (multipart/form-data)
- `POST /v1/audio/translations` — OpenAI Whisper-compatible
- `POST /api/vault/save` — `{"text": "...", "language": "en"}`
- `GET /healthz` — Health check JSON
- `GET /api/config` — Non-sensitive config (vault enabled, auth required, etc.)

## Security Rules

- **Never commit secrets** to this repository
- **Never log request bodies** (they contain audio data)
- **Always validate Content-Type** on API endpoints
- **Keep upload limit** at 100MB max
