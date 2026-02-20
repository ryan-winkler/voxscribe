# AGENTS.md

Instructions for AI coding agents working on this repository.

## Project Overview

VoxScribe is a Go web application providing a browser-based speech-to-text UI and OpenAI-compatible API proxy. It acts as a frontend gateway for [whisper-fastapi](https://github.com/heimoshuiyu/whisper-fastapi) / [faster-whisper](https://github.com/SYSTRAN/faster-whisper).

**VoxScribe does NOT bundle a Whisper model.** It proxies requests to a separate transcription backend, keeping the binary small (9.5MB) and model management independent.

## Tech Stack

- **Language**: Go (1.21+)
- **HTTP**: `net/http` (stdlib only, no frameworks)
- **TLS**: Auto-generated self-signed ECDSA P256 certificates
- **Frontend**: Vanilla HTML/CSS/JS (embedded via `go:embed`)
- **Config**: Environment variables only — no config files, no secrets on disk
- **Dependencies**: Zero external Go dependencies

## Project Structure

```
voxscribe/
├── cmd/voxscribe/
│   ├── main.go              # Server, routes, settings API, TLS, auth
│   └── web/                 # Embedded static files (go:embed)
│       ├── index.html       # SPA: recording UI, preferences modal, AI actions
│       ├── style.css        # Dark theme, responsive, modal, toggles, AI pills
│       └── app.js           # Recording, upload, transcription, settings, AI forwarding
├── internal/
│   ├── config/config.go     # Env var configuration loader
│   ├── proxy/proxy.go       # OpenAI API proxy to Whisper backend
│   ├── tls/tls.go           # Self-signed TLS certificate generator
│   └── vault/vault.go       # Obsidian vault autosave (daily markdown files)
├── Dockerfile               # Multi-stage build (3.6MB final image)
├── README.md                # User documentation
├── AGENTS.md                # This file
└── LICENSE                  # MIT
```

## Build Commands

```bash
go build -o voxscribe ./cmd/voxscribe   # Build binary
go test ./...                            # Run tests
go run ./cmd/voxscribe                   # Run locally (needs whisper-fastapi on :5000)
docker build -t voxscribe .              # Build Docker image
```

## API Reference (OpenAI-compatible)

### `POST /v1/audio/transcriptions`

OpenAI Whisper-compatible transcription endpoint. Accepts multipart/form-data.

| Field | Type | Required | Description |
|---|---|---|---|
| `file` | file | ✅ | Audio/video file (wav, mp3, mp4, m4a, ogg, flac, webm) |
| `response_format` | string | ❌ | `json` (default), `text`, `srt`, `vtt`, `verbose_json` |
| `language` | string | ❌ | ISO 639-1 code (e.g., `en`, `fr`, `de`). Auto-detect if omitted. |
| `prompt` | string | ❌ | Initial prompt to guide recognition (names, jargon, context) |
| `vad_filter` | string | ❌ | `true` to enable VAD (skip silence for faster processing) |
| `temperature` | float | ❌ | Sampling temperature (0.0-1.0) |

**Response** (`response_format=json`):
```json
{"text": "Transcribed text appears here."}
```

**Response** (`response_format=verbose_json`):
```json
{
  "text": "Full text",
  "segments": [{"start": 0.0, "end": 2.5, "text": "segment"}],
  "language": "en",
  "duration": 12.3
}
```

### `POST /v1/audio/translations`

Same as transcriptions but translates to English. Same request/response format.

### `GET /api/settings`

Returns current runtime settings.

```json
{
  "vault_dir": "/path/to/vault/Dictation",
  "download_dir": "",
  "language": "en",
  "model": "large-v3",
  "auto_save": true,
  "auto_copy": true,
  "prompt": "",
  "vad_filter": false,
  "whisper_url": "http://127.0.0.1:5000",
  "ollama_url": "http://127.0.0.1:11434"
}
```

### `PUT /api/settings`

Update runtime settings. All fields optional — only provided fields are updated.

```json
{
  "vault_dir": "/new/path",
  "language": "fr",
  "auto_copy": false,
  "prompt": "Meeting about Kubernetes"
}
```

### `POST /api/vault/save`

Save text to Obsidian vault (daily markdown file with timestamp).

```json
{"text": "Text to save", "language": "en"}
```

**Response**: `{"file": "2026-02-20.md", "status": "saved"}`

### `GET /healthz`

Health check endpoint. Returns backend connectivity status.

```json
{
  "status": "ok",
  "version": "0.1.0",
  "timestamp": "2026-02-20T12:00:00Z",
  "whisper": "connected",
  "vault": true,
  "ollama": "enabled",
  "tls": false
}
```

### `GET /api/config`

Non-sensitive configuration for frontend initialization.

```json
{
  "vault_enabled": true,
  "ollama_enabled": true,
  "auth_required": false,
  "tls_enabled": false
}
```

## UI Components

### Header
- **Logo** — "VoxScribe LOCAL" branding
- **Status dot** — Green (connected), red (error), shows whisper/vault/TLS status on hover
- **Language dropdown** — Default transcription language (en, auto-detect, ga, pt, es, fr, de, it, ja, zh, ko)
- **Settings gear** — Opens Preferences modal

### Recording Zone
- **Waveform canvas** — Real-time audio visualization (AnalyserNode FFT)
- **Record button** — Mic icon when idle, stop icon when recording. Toggles with `Space` key.
- **Timer** — MM:SS elapsed time during recording

### Upload Zone
- **Drag-and-drop zone** — Accepts audio/video files
- **Browse button** — Opens file picker
- Supports: wav, mp3, mp4, m4a, ogg, flac, webm

### Transcription Section
- **Copy** — Copies all transcription text to clipboard (`Ctrl+C`)
- **Vault** — Saves to Obsidian vault via `/api/vault/save` (`Ctrl+S`)
- **Format selector** — .txt, .srt, .vtt
- **Download** — Downloads transcription in selected format
- **Clear** — Clears transcription text and resets timer

### AI Send Row ("Send to →")
- **🦙 Ollama** — Sends to local Ollama LLM for refinement (inline response)
- **🤖 ZeroClaw** — Sends to ZeroClaw AI agent API, falls back to clipboard
- **✨ Gemini** — Copies with review prompt, opens gemini.google.com
- **🧠 Claude** — Copies with review prompt, opens claude.ai
- **💬 ChatGPT** — Copies with review prompt, opens chatgpt.com

### Preferences Modal (⚙️)
- **📁 Storage**: Vault directory, download directory
- **🎙️ Transcription**: Default language, initial prompt, model selection, VAD toggle
- **⚡ Behaviour**: Auto-copy to clipboard, auto-save to vault
- **🔌 Connections**: Whisper backend URL, Ollama URL
- **Persistence**: Saved to localStorage (instant) + server API (persistent across sessions)

### Footer
- Keyboard shortcut reference: `Space` `Ctrl+C` `Ctrl+S` `,` 
- Version and status link

## Keyboard Shortcuts

| Key | Action | Context |
|---|---|---|
| `Space` | Toggle recording | When not in an input field |
| `Ctrl+C` | Copy transcription | When not in an input field |
| `Ctrl+S` | Save to vault | When not in an input field |
| `,` | Open Preferences | When not in an input field |
| `Escape` | Close modal | Always |

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `VOXSCRIBE_PORT` | `8090` | HTTP server port |
| `VOXSCRIBE_HOST` | `0.0.0.0` | Bind address |
| `VOXSCRIBE_WHISPER_URL` | `http://127.0.0.1:5000` | Whisper backend URL |
| `VOXSCRIBE_OLLAMA_URL` | `http://127.0.0.1:11434` | Ollama URL |
| `VOXSCRIBE_AUTH_TOKEN` | *(empty)* | Bearer token for API auth |
| `VOXSCRIBE_VAULT_DIR` | *(empty)* | Obsidian vault path for autosave |
| `VOXSCRIBE_ENABLE_OLLAMA` | `false` | Enable Ollama integration |
| `VOXSCRIBE_ENABLE_TLS` | `false` | Auto-generate self-signed TLS cert |
| `VOXSCRIBE_TLS_HOSTNAMES` | *(empty)* | Comma-separated extra TLS SANs |
| `VOXSCRIBE_DOWNLOAD_DIR` | *(empty)* | Default download directory |
| `VOXSCRIBE_LANGUAGE` | `en` | Default transcription language |
| `VOXSCRIBE_MODEL` | `large-v3` | Default Whisper model |
| `VOXSCRIBE_PROMPT` | *(empty)* | Default initial prompt |

## Security Rules

1. **Never commit secrets** — all config via environment variables
2. **Never log request bodies** — they contain audio data
3. **Never expose internal IPs or hostnames** in public code
4. **Always validate Content-Type** on API endpoints
5. **Keep upload limit** at 100MB max
6. **Security headers applied**: `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`
7. **Optional auth**: When `VOXSCRIBE_AUTH_TOKEN` is set, all API endpoints require `Authorization: Bearer <token>`

## Key Design Decisions

1. **Zero Go dependencies** — stdlib only for maintainability and security
2. **Embedded web files** — single binary deployment via `go:embed`
3. **Proxy pattern** — VoxScribe doesn't run Whisper, it proxies to a backend
4. **Env var config** — no config files, no secrets on disk
5. **Runtime settings** — changeable via UI without restarting the server
6. **Auto-generated TLS** — solves browser mic permissions on local network domains
7. **AI forwarding** — local (Ollama, ZeroClaw) and cloud (Gemini, Claude, ChatGPT) in the same UI
