# VoxScribe

Local, private speech-to-text with a clean web UI. Powered by [Whisper](https://github.com/openai/whisper).

No cloud. No telemetry. Your audio never leaves your network.

## Features

- **Record** — One-click browser recording with live waveform visualization
- **Upload** — Drag-and-drop any audio or video file (wav, mp3, mp4, m4a, ogg, flac, webm)
- **Transcribe** — Whisper large-v3 running on your hardware
- **OpenAI-compatible API** — Drop-in replacement for `POST /v1/audio/transcriptions`
- **Home Assistant** — Wyoming protocol integration for local voice pipelines
- **Vault autosave** — Optional save to Obsidian-compatible daily markdown files
- **Secure by default** — Optional auth token, security headers, no exposed secrets
- **Keyboard shortcut** — Press Space to toggle recording

## Quick Start

### Binary

```bash
# Build
go build -o voxscribe ./cmd/voxscribe

# Run (with Whisper backend on :5000)
./voxscribe

# Open http://localhost:8090
```

### Docker / Podman

```bash
# Build image
docker build -t voxscribe .

# Run with whisper-fastapi backend
docker run -d \
  -p 8090:8090 \
  -e VOXSCRIBE_WHISPER_URL=http://whisper:5000 \
  voxscribe
```

### Compose (full stack)

```yaml
services:
  voxscribe:
    build: .
    ports:
      - "8090:8090"
    environment:
      - VOXSCRIBE_WHISPER_URL=http://whisper:5000
      - VOXSCRIBE_VAULT_DIR=/vault/Dictation
    volumes:
      - ./vault:/vault:z

  whisper:
    image: ghcr.io/heimoshuiyu/whisper-fastapi:latest
    ports:
      - "5000:5000"
      - "10300:10300"
    command: >
      python whisper_fastapi.py
      --host 0.0.0.0 --port 5000
      --model large-v3 --device cpu --compute_type int8
      --wyoming-uri tcp://0.0.0.0:10300
```

## Configuration

All configuration is via environment variables. No config files with secrets.

| Variable | Default | Description |
|---|---|---|
| `VOXSCRIBE_PORT` | `8090` | HTTP server port |
| `VOXSCRIBE_HOST` | `0.0.0.0` | Bind address |
| `VOXSCRIBE_WHISPER_URL` | `http://127.0.0.1:5000` | Whisper backend URL |
| `VOXSCRIBE_OLLAMA_URL` | `http://127.0.0.1:11434` | Ollama URL (for post-processing) |
| `VOXSCRIBE_AUTH_TOKEN` | *(empty)* | Bearer token for API auth (optional) |
| `VOXSCRIBE_VAULT_DIR` | *(empty)* | Directory for autosaving transcriptions |
| `VOXSCRIBE_ENABLE_OLLAMA` | `false` | Enable Ollama integration |

## API

### Transcribe Audio

```bash
curl -X POST http://localhost:8090/v1/audio/transcriptions \
  -F "file=@recording.wav" \
  -F "response_format=json" \
  -F "language=en"
```

**Response:**

```json
{
  "text": "Hello, this is a transcription.",
  "segments": [...]
}
```

### Health Check

```bash
curl http://localhost:8090/healthz
```

```json
{
  "status": "ok",
  "whisper": "connected",
  "vault": true,
  "ollama": "disabled",
  "version": "0.1.0"
}
```

## Home Assistant Integration

VoxScribe works with Home Assistant's local voice pipeline via the [Wyoming protocol](https://www.home-assistant.io/integrations/wyoming/).

The Whisper backend (whisper-fastapi) speaks Wyoming natively on port `10300`. In Home Assistant:

1. Go to **Settings → Integrations → Add Integration**
2. Search for **Wyoming Protocol**
3. Enter host: `<your-server-ip>` and port: `10300`

This enables local, fully private speech-to-text for HA's Assist feature.

## Architecture

```
┌─────────────────────────────────────┐
│        VoxScribe (Go :8090)         │
│                                     │
│  ┌──────────┐  ┌──────────────────┐ │
│  │  Web UI   │  │ OpenAI-compat   │ │
│  │ (embedded)│  │   API proxy     │ │
│  └─────┬─────┘  └───────┬────────┘ │
│        │                │          │
│        │   ┌────────────┴───┐      │
│        │   │  Vault Saver   │      │
│        │   │  (optional)    │      │
│        │   └────────────────┘      │
└────────┼────────────┼──────────────┘
         │            │
         ▼            ▼
┌──────────────────────────────┐
│   whisper-fastapi (:5000)    │
│   + Wyoming protocol (:10300)│
│   + Whisper large-v3 model   │
└──────────────────────────────┘
```

## Security

- **No secrets on disk** — all config via environment variables
- **Optional auth** — set `VOXSCRIBE_AUTH_TOKEN` to require Bearer token
- **Security headers** — X-Content-Type-Options, X-Frame-Options, Referrer-Policy, Permissions-Policy
- **Upload limits** — 100MB max file size
- **Microphone permission** — requested only when recording starts

## License

MIT License. See [LICENSE](LICENSE).
