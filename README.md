# VoxScribe

**Local, private speech-to-text with a clean web UI.** Powered by [Whisper](https://github.com/openai/whisper).

No cloud. No telemetry. No subscription. Your audio never leaves your network.

---

## How it works

VoxScribe is a **Go web frontend** that proxies to a [faster-whisper](https://github.com/SYSTRAN/faster-whisper) transcription backend. It does NOT bundle a Whisper model — it's a lightweight gateway (9.5MB binary) that handles the browser UI, API compatibility, and integrations.

```
You (browser/API) → VoxScribe (Go :8090) → faster-whisper backend (:5000) → transcription
                              ↓
                    Obsidian vault autosave
                    AI assistant forwarding
                    Clipboard + auto-type
```

The backend ([whisper-fastapi](https://github.com/heimoshuiyu/whisper-fastapi)) loads the Whisper model into memory and handles the actual speech-to-text inference. This separation keeps VoxScribe lean and lets you swap backends, scale separately, or run on different machines.

## Features

- 🎙️ **One-click recording** — Browser-based with live waveform visualization
- 📁 **File upload** — Drag-and-drop any audio or video file
- ⌨️ **Auto-type** — Transcription typed directly into your focused app (like Whispr Flow)
- 📋 **Clipboard** — One-click copy to clipboard
- 💾 **Vault autosave** — Automatic save to Obsidian-compatible daily markdown files
- 🔌 **OpenAI-compatible API** — Drop-in replacement for `/v1/audio/transcriptions`
- 🏠 **Home Assistant** — Wyoming protocol for local voice pipelines
- 🔒 **Secure by default** — Optional auth token, TLS, security headers
- ⚙️ **Preferences** — Runtime settings panel (vault path, language, model, VAD, connections)
- 🤖 **AI forwarding** — Send transcriptions to Ollama, ZeroClaw, Gemini, Claude, or ChatGPT
- ⌨️ **Keyboard shortcuts** — Space (record), Ctrl+C (copy), Ctrl+S (save), comma (preferences)
- 🖥️ **Bazzite / Steam Deck native** — Static Go binary, no Python, no Node, no runtime deps

---

## Integrations

### 🔊 faster-whisper (transcription engine)

[faster-whisper](https://github.com/SYSTRAN/faster-whisper) is a CTranslate2-optimized reimplementation of OpenAI's Whisper model. It runs locally on your CPU or NVIDIA GPU and provides:
- 4x faster transcription than the original Whisper
- Lower memory usage via INT8/FP16 quantization
- Support for `tiny` through `large-v3` models

VoxScribe communicates with faster-whisper via [whisper-fastapi](https://github.com/heimoshuiyu/whisper-fastapi), which wraps it in an HTTP API and Wyoming protocol server.

**Relationship**: VoxScribe sends audio → whisper-fastapi → faster-whisper → text back to VoxScribe.

### 🏠 Home Assistant (voice pipeline)

Home Assistant can use your local Whisper instance for its [Assist voice pipeline](https://www.home-assistant.io/voice_control/) via the [Wyoming protocol](https://www.home-assistant.io/integrations/wyoming/). This gives you **fully private, local speech-to-text** for voice commands — no cloud, no subscription.

**Setup**: Settings → Integrations → Add → Wyoming Protocol → your-server-ip:10300

### 🦙 Ollama (local LLM post-processing)

[Ollama](https://ollama.com) runs LLMs locally. VoxScribe can send transcriptions to Ollama for:
- Fixing punctuation and grammar
- Removing filler words
- Summarizing long recordings
- Extracting action items from meetings

Click the **🦙 Ollama** button in the transcription section, and the result appears inline.

### 🤖 ZeroClaw (AI agent)

ZeroClaw is a personal AI agent that can receive transcriptions via its HTTP API. VoxScribe's **🤖 ZeroClaw** button sends the transcription directly to ZeroClaw for processing. If ZeroClaw isn't running, it falls back to copying to clipboard.

### 📝 Obsidian (vault autosave)

When `VOXSCRIBE_VAULT_DIR` is set, every transcription is automatically saved to a daily markdown file with YAML frontmatter and timestamps. These files are compatible with Obsidian and any markdown-based knowledge management tool.

### ✨ Cloud AI assistants

The **Gemini**, **Claude**, and **ChatGPT** buttons copy the transcription with a review prompt to your clipboard and open the respective AI assistant in a new tab. Paste and go.

---

## Installation

### Prerequisites

You need a Whisper-compatible backend. We recommend [whisper-fastapi](https://github.com/heimoshuiyu/whisper-fastapi):

```bash
# Install faster-whisper (the engine)
pip install faster-whisper

# Clone whisper-fastapi
git clone https://github.com/heimoshuiyu/whisper-fastapi.git
cd whisper-fastapi
pip install -r requirements.txt

# Start the backend (downloads ~3GB model on first run)
python whisper_fastapi.py --host 0.0.0.0 --port 5000 \
  --model large-v3 --device cpu --compute_type int8 \
  --wyoming-uri tcp://0.0.0.0:10300
```

> **GPU users (NVIDIA):** Use `--device cuda --compute_type float16` for 10x faster transcription.
>
> **AMD GPU users:** Use `--device cpu --compute_type int8`. ROCm support for faster-whisper is experimental.

### Option A: Pre-built binary (recommended)

```bash
# Download the latest release
curl -L https://github.com/ryan-winkler/voxscribe/releases/latest/download/voxscribe-linux-amd64 -o voxscribe
chmod +x voxscribe

# Run it
./voxscribe
# Open http://localhost:8090
```

### Option B: Build from source

```bash
# Requires Go 1.21+
git clone https://github.com/ryan-winkler/voxscribe.git
cd voxscribe
go build -o voxscribe ./cmd/voxscribe
./voxscribe
```

### Option C: Docker / Podman

```bash
docker build -t voxscribe .
docker run -d -p 8090:8090 \
  -e VOXSCRIBE_WHISPER_URL=http://host.docker.internal:5000 \
  voxscribe
```

### Option D: Docker Compose (full stack)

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
      - "10300:10300"  # Wyoming protocol for Home Assistant
    command: >
      python whisper_fastapi.py
      --host 0.0.0.0 --port 5000
      --model large-v3 --device cpu --compute_type int8
      --wyoming-uri tcp://0.0.0.0:10300
```

### Option E: systemd service (Linux desktop)

```bash
# Copy binary
cp voxscribe ~/.local/bin/

# Create service file
cat > ~/.config/systemd/user/voxscribe.service << 'EOF'
[Unit]
Description=VoxScribe — Local speech-to-text UI
After=network.target

[Service]
Type=simple
ExecStart=%h/.local/bin/voxscribe
Environment=VOXSCRIBE_WHISPER_URL=http://127.0.0.1:5000
Environment=VOXSCRIBE_VAULT_DIR=%h/Documents/Vault/Dictation
Restart=on-failure
RestartSec=5

[Install]
WantedBy=default.target
EOF

# Enable and start
systemctl --user daemon-reload
systemctl --user enable --now voxscribe.service
```

---

## Configuration

All configuration is via environment variables. No config files, no secrets on disk.

| Variable | Default | Description |
|---|---|---|
| `VOXSCRIBE_PORT` | `8090` | HTTP server port |
| `VOXSCRIBE_HOST` | `0.0.0.0` | Bind address |
| `VOXSCRIBE_WHISPER_URL` | `http://127.0.0.1:5000` | Whisper backend URL |
| `VOXSCRIBE_OLLAMA_URL` | `http://127.0.0.1:11434` | Ollama URL for LLM post-processing |
| `VOXSCRIBE_AUTH_TOKEN` | *(empty)* | Bearer token for API auth (optional) |
| `VOXSCRIBE_VAULT_DIR` | *(empty)* | Directory for autosaving transcriptions |
| `VOXSCRIBE_ENABLE_OLLAMA` | `false` | Enable Ollama LLM integration |

---

## Usage

### Web UI

1. Open `http://localhost:8090`
2. Click the **microphone button** or press **Space** to start recording
3. Speak clearly into your microphone
4. Click the button again (or press Space) to stop
5. Your transcription appears below
6. Use **Copy**, **Vault** (save to Obsidian), or **Download** (.txt, .srt, .vtt)

### System-wide auto-type (like Whispr Flow)

VoxScribe includes a system-wide dictation script that records audio, transcribes it, and **types the result directly into your focused application** — just like Whispr Flow Pro.

**Setup (Linux / Wayland / KDE):**

```bash
# Install wtype for Wayland typing simulation
# Bazzite/Fedora:
brew install wtype  # or: sudo dnf install wtype

# Bind to a keyboard shortcut (e.g., Meta+D)
# KDE: System Settings → Shortcuts → Custom Shortcuts → Add
# Command: ~/.local/bin/dictation-toggle.sh
```

**How it works:**
1. Press your hotkey (e.g., **Meta+D**) — recording starts
2. Speak naturally
3. Press the hotkey again — recording stops, audio is transcribed
4. The transcription is **automatically typed** into whatever app has focus
5. Also copied to clipboard and saved to your vault

### API usage (OpenAI-compatible)

```bash
# Transcribe a file
curl -X POST http://localhost:8090/v1/audio/transcriptions \
  -F "file=@meeting.mp3" \
  -F "response_format=json" \
  -F "language=en"

# With auth token
curl -X POST http://localhost:8090/v1/audio/transcriptions \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -F "file=@recording.wav"

# Get plain text
curl -X POST http://localhost:8090/v1/audio/transcriptions \
  -F "file=@audio.wav" \
  -F "response_format=text"

# Get SRT subtitles
curl -X POST http://localhost:8090/v1/audio/transcriptions \
  -F "file=@video.mp4" \
  -F "response_format=srt"
```

### CLI transcription

```bash
# Transcribe any audio or video file
~/.local/bin/transcribe-file.sh recording.mp4
# → Copies to clipboard + saves to vault
```

---

## Use Cases

### 🎙️ Meeting transcription (Zoom / Google Meet / Teams)

Record your meeting audio and transcribe it locally — no cloud, no privacy concerns.

**Option A: Record system audio**
```bash
# Record all system audio (what you hear) using PipeWire
pw-record --target $(pactl get-default-sink).monitor meeting.wav
# Stop with Ctrl+C, then transcribe:
transcribe-file.sh meeting.wav
```

**Option B: Virtual audio device**
```bash
# Create a virtual sink that captures everything
pactl load-module module-null-sink sink_name=recording sink_properties=device.description="Recording"
pactl load-module module-loopback source=$(pactl get-default-sink).monitor sink=recording
# Record from it
pw-record --target recording.monitor meeting.wav
```

**Option C: OBS Studio**
Use OBS to record the meeting, then drag the video file into VoxScribe.

### 🎮 Steam Deck / Gaming PC

VoxScribe runs as a static binary — perfect for Steam Deck (SteamOS is also Arch-based immutable).

```bash
# On Steam Deck (Desktop Mode):
chmod +x voxscribe
./voxscribe &
# Open http://localhost:8090 in a browser

# For in-game voice notes:
# Bind a Steam Input shortcut to the dictation toggle script
```

### 📝 Obsidian / note-taking

Set `VOXSCRIBE_VAULT_DIR` to your Obsidian vault and transcriptions auto-save as daily notes:

```
~/Documents/Vault/Dictation/2026-02-20.md
```

Each entry includes a timestamp:
```markdown
## 14:30:22

Your transcribed text appears here.

---
```

### 🤖 ZeroClaw / AI agent integration

VoxScribe exposes an OpenAI-compatible API, so any AI agent that supports whisper can use it:

```bash
# ZeroClaw can call VoxScribe's API for audio processing
curl -X POST http://localhost:8090/v1/audio/transcriptions \
  -F "file=@voice-memo.wav" \
  -F "response_format=json"
```

### 🏠 Home Assistant voice pipeline

The Whisper backend speaks the [Wyoming protocol](https://www.home-assistant.io/integrations/wyoming/) for local STT:

1. In HA: **Settings → Integrations → Add → Wyoming Protocol**
2. Host: your server IP, Port: `10300`
3. Now HA Assist uses your local Whisper for speech-to-text

---

## Improving accuracy

### Initial prompts

Pass `prompt` to guide transcription for domain-specific vocabulary:

```bash
curl -X POST http://localhost:8090/v1/audio/transcriptions \
  -F "file=@recording.wav" \
  -F "prompt=This is a discussion about Kubernetes, Prometheus, and Grafana."
```

Common prompt patterns:
- **Technical jargon**: `"Discussion about React, TypeScript, and Next.js deployment"`
- **Names/brands**: `"Meeting with John regarding the Acme Corp proposal"`
- **Accents/dialect**: `"Irish English speaker discussing local planning"`

### Model selection

| Model | Size | Speed | Accuracy | Best for |
|---|---|---|---|---|
| `tiny` | 75MB | Instant | Basic | Quick drafts |
| `base` | 142MB | Very fast | Good | Daily dictation |
| `small` | 466MB | Fast | Better | Note-taking |
| `medium` | 1.5GB | Moderate | Great | Meetings |
| `large-v3` | 3GB | Slower | Best | Interviews, precision work |

Change the model in your whisper-fastapi startup: `--model small`

### Language hints

Setting the language explicitly improves accuracy vs. auto-detect:

```bash
curl -X POST http://localhost:8090/v1/audio/transcriptions \
  -F "file=@recording.wav" \
  -F "language=en"
```

### Post-processing with Ollama

If Ollama is enabled, you can refine transcriptions with an LLM:
- Fix punctuation and formatting
- Remove filler words ("um", "uh", "like")
- Summarize long recordings
- Extract action items from meetings

---

## Security

### Recommendations

1. **Enable auth for LAN access**: Set `VOXSCRIBE_AUTH_TOKEN` if exposed beyond localhost
2. **Use HTTPS** in production: Put VoxScribe behind a reverse proxy (Caddy, nginx) with TLS
3. **Firewall rules**: Only expose ports 8090, 5000, 10300 to trusted networks
4. **No secrets on disk**: All config via environment variables
5. **Microphone isolation**: The `Permissions-Policy: microphone=(self)` header restricts mic access to VoxScribe's own origin

### What VoxScribe does NOT do

- ❌ Send audio to any cloud service
- ❌ Store recordings (audio is discarded after transcription)
- ❌ Log transcription content
- ❌ Phone home or collect telemetry
- ❌ Require an internet connection (after model download)

### Security headers applied

- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy: microphone=(self)`

---

## Troubleshooting

### Microphone not working (Chrome / Chromium)

**Problem**: Chrome requires HTTPS for microphone access. On local network domains (like `.home.arpa` or `.local`), the browser blocks `getUserMedia()`.

**Solutions:**

1. **Use localhost** (recommended): Access VoxScribe at `http://localhost:8090` — Chrome always allows mic on localhost.

2. **Chrome flag** (per-browser): Navigate to `chrome://flags/#unsafely-treat-insecure-origin-as-secure`, add your URL (e.g., `http://voxscribe.home.arpa:8090`), and restart Chrome.

3. **Self-signed TLS** (advanced): Put VoxScribe behind Caddy for automatic HTTPS:
   ```bash
   # Caddyfile
   voxscribe.home.arpa {
     tls internal
     reverse_proxy localhost:8090
   }
   ```

4. **Firefox**: Firefox has more relaxed permissions for local network addresses. Use Firefox if Chrome is problematic.

### No transcription output

- Check backend status: `curl http://localhost:8090/healthz`
- Check whisper-fastapi logs: `journalctl --user -u whisper-fastapi -n 20`
- Verify the backend is running: `curl http://localhost:5000/docs`
- Check VoxScribe logs: `journalctl --user -u voxscribe -n 20`

### Slow transcription

- **Model too large?** Try `--model small` or `--model base` for faster results
- **CPU bottleneck?** Whisper large-v3 on CPU takes ~30-60s for a 5-min recording. NVIDIA GPU with CUDA is 5-10x faster
- **Memory pressure?** large-v3 needs ~3GB RAM. Check with `free -h`

### Audio quality issues

- Use a dedicated microphone (not laptop built-in)
- Reduce background noise
- Speak clearly and at normal pace
- Use `language=en` instead of auto-detect for English content

### Steam Deck specific

- Run in Desktop Mode
- The built-in mic works but external USB mics give better results
- If audio permission is denied, check PipeWire status: `systemctl --user status pipewire`

### systemd service won't start

```bash
# Check status
systemctl --user status voxscribe
systemctl --user status whisper-fastapi

# View logs
journalctl --user -u voxscribe -f
journalctl --user -u whisper-fastapi -f

# Restart
systemctl --user restart whisper-fastapi voxscribe
```

---

## Professional audio setup (RØDECaster Pro 2)

VoxScribe works excellently with the RØDECaster Pro 2 (or any USB audio interface).

### PipeWire configuration

The RØDECaster appears as a PipeWire source automatically. VoxScribe's dictation script **auto-detects** it:

```bash
# Check your audio sources
pactl list short sources
# Look for: alsa_input.usb-R__DE_RODECaster_Pro_II_*
```

### Optimal settings

| Setting | Value | Why |
|---|---|---|
| Sample rate | 48kHz (device) → 16kHz (whisper) | Downsampled automatically |
| Channels | Stereo (device) → Mono (whisper) | Downmixed automatically |
| Bit depth | 32-bit (device) → 16-bit (whisper) | Converted automatically |
| Fader | Channel 1 at 0dB | Consistent input level |
| Processing | Aphex off for dictation | Cleaner signal for STT |

### RØDECaster-specific tips

- Use **Channel 1** (SM7B or other mic) for dictation — set as default in PipeWire
- Turn off **Aphex** processing for cleaner STT input (compression/EQ can confuse the model)
- If recording meetings, use the **USB output** to capture all channels mixed
- The 32-bit/48kHz native format is automatically downsampled by PipeWire — no manual conversion needed

### Other USB audio interfaces

Any class-compliant USB audio interface works. PipeWire handles all format conversion automatically. Tested with:
- RØDECaster Pro 2
- Focusrite Scarlett series
- UGREEN USB adapters
- Built-in laptop mics

---

## Latency and performance

### Transcription speed benchmarks

| Hardware | Model | 1 min audio | 5 min audio | 30 min audio |
|---|---|---|---|---|
| CPU (Ryzen 7 / i7) | large-v3 | ~15s | ~60s | ~6 min |
| CPU (Ryzen 7 / i7) | small | ~3s | ~12s | ~1 min |
| CPU (Ryzen 7 / i7) | base | ~1s | ~5s | ~30s |
| NVIDIA RTX 3060+ | large-v3 | ~3s | ~10s | ~1 min |
| NVIDIA RTX 4090 | large-v3 | ~1s | ~4s | ~20s |

### Reducing latency

1. **Use a smaller model** for real-time dictation:
   ```bash
   # Start whisper-fastapi with a faster model
   python whisper_fastapi.py --model small --compute_type int8
   ```

2. **Enable VAD (Voice Activity Detection)**: Skips silence, speeds up processing:
   ```bash
   curl -X POST http://localhost:8090/v1/audio/transcriptions \
     -F "file=@recording.wav" \
     -F "vad_filter=true"
   ```

3. **Keep the model loaded**: VoxScribe's whisper-fastapi backend keeps the model in memory. First transcription is slower (model loading), subsequent ones are fast.

4. **CPU threads**: Increase CPU parallelism:
   ```bash
   python whisper_fastapi.py --threads 8  # Match your core count
   ```

5. **For live dictation** (sub-5-second): Use `--model base` with `--compute_type int8`. This gives near-instant results on modern CPUs.

### Memory usage

| Model | RAM (approx) |
|---|---|
| tiny | ~150MB |
| base | ~300MB |
| small | ~500MB |
| medium | ~1.5GB |
| large-v3 | ~3GB |

VoxScribe itself uses ~15MB RAM (Go binary). The Whisper model is the main memory consumer.

---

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

---

## License

MIT License. See [LICENSE](LICENSE).
