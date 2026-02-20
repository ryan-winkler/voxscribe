// VoxScribe — Browser client
// Handles recording, file upload, transcription, settings, and auto-actions.

(function () {
    'use strict';

    // --- DOM refs ---
    const recordBtn = document.getElementById('recordBtn');
    const micIcon = document.getElementById('micIcon');
    const stopIcon = document.getElementById('stopIcon');
    const timer = document.getElementById('timer');
    const waveform = document.getElementById('waveform');
    const uploadZone = document.getElementById('uploadZone');
    const fileInput = document.getElementById('fileInput');
    const browseBtn = document.getElementById('browseBtn');
    const transcriptionText = document.getElementById('transcriptionText');
    const placeholder = document.getElementById('placeholder');
    const processing = document.getElementById('processing');
    const copyBtn = document.getElementById('copyBtn');
    const saveBtn = document.getElementById('saveBtn');
    const downloadBtn = document.getElementById('downloadBtn');
    const downloadFormat = document.getElementById('downloadFormat');
    const clearBtn = document.getElementById('clearBtn');
    const languageSelect = document.getElementById('languageSelect');
    const backendStatus = document.getElementById('backendStatus');
    const settingsBtn = document.getElementById('settingsBtn');
    const settingsModal = document.getElementById('settingsModal');
    const closeSettings = document.getElementById('closeSettings');
    const saveSettings = document.getElementById('saveSettings');
    const resetSettings = document.getElementById('resetSettings');

    // --- Local settings (persisted to localStorage + server) ---
    const defaults = {
        vault_dir: '',
        download_dir: '',
        language: 'en',
        model: 'large-v3',
        auto_save: false,
        auto_copy: true,
        prompt: '',
        vad_filter: false,
        whisper_url: '',
        ollama_url: ''
    };

    let settings = { ...defaults };

    // --- State ---
    let mediaRecorder = null;
    let audioChunks = [];
    let isRecording = false;
    let timerInterval = null;
    let startTime = 0;
    let audioContext = null;
    let analyser = null;
    let animationId = null;
    let currentTranscription = '';

    // --- Init ---
    loadSettings();
    checkHealth();
    setInterval(checkHealth, 30000);

    // --- Settings: load from localStorage then sync from server ---
    function loadSettings() {
        // Load local first (instant)
        const stored = localStorage.getItem('voxscribe_prefs');
        if (stored) {
            try { Object.assign(settings, JSON.parse(stored)); } catch { }
        }
        applySettings();

        // Then sync from server
        fetch('/api/settings').then(r => r.json()).then(data => {
            Object.assign(settings, data);
            applySettings();
        }).catch(() => { });
    }

    function applySettings() {
        languageSelect.value = settings.language || 'en';
        // Populate modal fields
        el('settVaultDir').value = settings.vault_dir || '';
        el('settDownloadDir').value = settings.download_dir || '';
        el('settLanguage').value = settings.language || 'en';
        el('settModel').value = settings.model || 'large-v3';
        el('settAutoCopy').checked = settings.auto_copy !== false;
        el('settAutoSave').checked = !!settings.auto_save;
        el('settPrompt').value = settings.prompt || '';
        el('settVAD').checked = !!settings.vad_filter;
        el('settWhisperURL').value = settings.whisper_url || '';
        el('settOllamaURL').value = settings.ollama_url || '';
    }

    function saveSettingsToServer() {
        // Gather from modal
        settings.vault_dir = el('settVaultDir').value.trim();
        settings.download_dir = el('settDownloadDir').value.trim();
        settings.language = el('settLanguage').value;
        settings.model = el('settModel').value;
        settings.auto_copy = el('settAutoCopy').checked;
        settings.auto_save = el('settAutoSave').checked;
        settings.prompt = el('settPrompt').value.trim();
        settings.vad_filter = el('settVAD').checked;
        settings.whisper_url = el('settWhisperURL').value.trim();
        settings.ollama_url = el('settOllamaURL').value.trim();

        // Apply language to main dropdown
        languageSelect.value = settings.language;

        // Save locally
        localStorage.setItem('voxscribe_prefs', JSON.stringify(settings));

        // Save to server
        fetch('/api/settings', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                vault_dir: settings.vault_dir,
                download_dir: settings.download_dir,
                language: settings.language,
                model: settings.model,
                auto_save: settings.auto_save,
                auto_copy: settings.auto_copy,
                prompt: settings.prompt,
                vad_filter: settings.vad_filter,
                whisper_url: settings.whisper_url,
                ollama_url: settings.ollama_url
            })
        }).then(() => {
            flashButton(saveSettings, 'Saved!', 'success');
        }).catch(err => {
            console.error('Settings save failed:', err);
            flashButton(saveSettings, 'Error', 'danger');
        });
    }

    function el(id) { return document.getElementById(id); }

    // --- Settings modal ---
    settingsBtn.addEventListener('click', () => {
        applySettings();
        settingsModal.classList.remove('hidden');
    });
    closeSettings.addEventListener('click', () => settingsModal.classList.add('hidden'));
    settingsModal.addEventListener('click', (e) => {
        if (e.target === settingsModal) settingsModal.classList.add('hidden');
    });
    saveSettings.addEventListener('click', () => {
        saveSettingsToServer();
        setTimeout(() => settingsModal.classList.add('hidden'), 600);
    });
    resetSettings.addEventListener('click', () => {
        settings = { ...defaults };
        applySettings();
    });

    // Sync language dropdown → settings
    languageSelect.addEventListener('change', () => {
        settings.language = languageSelect.value;
        localStorage.setItem('voxscribe_prefs', JSON.stringify(settings));
    });

    // --- Backend health check ---
    async function checkHealth() {
        try {
            const res = await fetch('/healthz');
            const data = await res.json();
            backendStatus.className = 'status-dot ' + (data.whisper === 'connected' ? 'connected' : 'error');
            backendStatus.title = `Whisper: ${data.whisper} | Vault: ${data.vault ? 'enabled' : 'disabled'} | TLS: ${data.tls ? 'on' : 'off'}`;
        } catch {
            backendStatus.className = 'status-dot error';
            backendStatus.title = 'Backend unreachable';
        }
    }

    // --- Recording ---
    recordBtn.addEventListener('click', toggleRecording);

    async function toggleRecording() {
        if (isRecording) {
            stopRecording();
        } else {
            await startRecording();
        }
    }

    async function startRecording() {
        try {
            const stream = await navigator.mediaDevices.getUserMedia({
                audio: {
                    channelCount: 1,
                    sampleRate: 16000,
                    echoCancellation: true,
                    noiseSuppression: true
                }
            });

            audioContext = new (window.AudioContext || window.webkitAudioContext)();
            const source = audioContext.createMediaStreamSource(stream);
            analyser = audioContext.createAnalyser();
            analyser.fftSize = 256;
            source.connect(analyser);
            drawWaveform();

            mediaRecorder = new MediaRecorder(stream, {
                mimeType: MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
                    ? 'audio/webm;codecs=opus' : 'audio/webm'
            });

            audioChunks = [];
            mediaRecorder.ondataavailable = (e) => {
                if (e.data.size > 0) audioChunks.push(e.data);
            };

            mediaRecorder.onstop = () => {
                stream.getTracks().forEach(t => t.stop());
                const blob = new Blob(audioChunks, { type: mediaRecorder.mimeType });
                transcribeAudio(blob);
            };

            mediaRecorder.start(250);
            isRecording = true;

            recordBtn.classList.add('recording');
            micIcon.classList.add('hidden');
            stopIcon.classList.remove('hidden');
            startTime = Date.now();
            timerInterval = setInterval(updateTimer, 100);

        } catch (err) {
            console.error('Microphone access denied:', err);
            if (location.protocol === 'http:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') {
                alert('⚠️ Microphone blocked — HTTPS required\n\nChrome blocks mic access on non-HTTPS origins.\n\nFix options:\n1. Use http://localhost:8090 instead\n2. Enable VOXSCRIBE_ENABLE_TLS=true\n3. Add this URL to chrome://flags/#unsafely-treat-insecure-origin-as-secure');
            } else {
                alert('Microphone access is required for recording.\nPlease allow microphone access and try again.');
            }
        }
    }

    function stopRecording() {
        if (mediaRecorder && mediaRecorder.state !== 'inactive') {
            mediaRecorder.stop();
        }
        isRecording = false;

        recordBtn.classList.remove('recording');
        micIcon.classList.remove('hidden');
        stopIcon.classList.add('hidden');
        clearInterval(timerInterval);

        if (animationId) cancelAnimationFrame(animationId);
        if (audioContext) audioContext.close();

        const ctx = waveform.getContext('2d');
        ctx.clearRect(0, 0, waveform.width, waveform.height);
    }

    function updateTimer() {
        const elapsed = Math.floor((Date.now() - startTime) / 1000);
        const mins = String(Math.floor(elapsed / 60)).padStart(2, '0');
        const secs = String(elapsed % 60).padStart(2, '0');
        timer.textContent = `${mins}:${secs}`;
    }

    // --- Waveform visualization ---
    function drawWaveform() {
        if (!analyser) return;

        const ctx = waveform.getContext('2d');
        const bufferLength = analyser.frequencyBinCount;
        const dataArray = new Uint8Array(bufferLength);
        const width = waveform.width;
        const height = waveform.height;

        function draw() {
            animationId = requestAnimationFrame(draw);
            analyser.getByteTimeDomainData(dataArray);

            ctx.fillStyle = 'rgba(15, 23, 41, 0.3)';
            ctx.fillRect(0, 0, width, height);

            ctx.lineWidth = 2;
            ctx.strokeStyle = '#6366f1';
            ctx.beginPath();

            const sliceWidth = width / bufferLength;
            let x = 0;

            for (let i = 0; i < bufferLength; i++) {
                const v = dataArray[i] / 128.0;
                const y = (v * height) / 2;
                if (i === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
                x += sliceWidth;
            }

            ctx.lineTo(width, height / 2);
            ctx.stroke();
        }

        draw();
    }

    // --- File upload ---
    browseBtn.addEventListener('click', (e) => { e.preventDefault(); fileInput.click(); });
    fileInput.addEventListener('change', (e) => {
        if (e.target.files[0]) transcribeAudio(e.target.files[0]);
    });

    uploadZone.addEventListener('click', () => fileInput.click());
    uploadZone.addEventListener('dragover', (e) => { e.preventDefault(); uploadZone.classList.add('dragover'); });
    uploadZone.addEventListener('dragleave', () => uploadZone.classList.remove('dragover'));
    uploadZone.addEventListener('drop', (e) => {
        e.preventDefault();
        uploadZone.classList.remove('dragover');
        if (e.dataTransfer.files[0]) transcribeAudio(e.dataTransfer.files[0]);
    });

    // --- Transcription ---
    async function transcribeAudio(audioBlob) {
        showProcessing(true);

        const formData = new FormData();
        formData.append('file', audioBlob, 'recording.webm');
        formData.append('response_format', 'json');

        const lang = languageSelect.value;
        if (lang && lang !== 'und') formData.append('language', lang);
        if (settings.prompt) formData.append('prompt', settings.prompt);
        if (settings.vad_filter) formData.append('vad_filter', 'true');

        try {
            const res = await fetch('/v1/audio/transcriptions', {
                method: 'POST',
                body: formData
            });

            if (!res.ok) throw new Error(`Transcription failed: ${res.status}`);

            const data = await res.json();
            const text = data.text || data.segments?.map(s => s.text).join(' ') || '';

            if (text.trim()) {
                appendTranscription(text.trim());

                // Auto-actions
                if (settings.auto_copy) {
                    navigator.clipboard.writeText(text.trim()).catch(() => { });
                }
                if (settings.auto_save && settings.vault_dir) {
                    fetch('/api/vault/save', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ text: text.trim(), language: lang })
                    }).catch(() => { });
                }
            } else {
                appendTranscription('(No speech detected)');
            }

        } catch (err) {
            console.error('Transcription error:', err);
            appendTranscription(`⚠️ Error: ${err.message}`);
        } finally {
            showProcessing(false);
        }
    }

    function appendTranscription(text) {
        placeholder.classList.add('hidden');
        const time = new Date().toLocaleTimeString();
        const entry = document.createElement('div');
        entry.className = 'entry';
        entry.innerHTML = `<span style="color:var(--text-muted);font-size:12px;font-family:var(--mono)">${time}</span>\n${text}\n`;
        transcriptionText.appendChild(entry);
        transcriptionText.scrollTop = transcriptionText.scrollHeight;
        currentTranscription += (currentTranscription ? '\n\n' : '') + text;
    }

    function showProcessing(show) {
        processing.classList.toggle('active', show);
        recordBtn.disabled = show;
    }

    // --- Actions ---
    copyBtn.addEventListener('click', async () => {
        if (!currentTranscription) return;
        await navigator.clipboard.writeText(currentTranscription);
        flashButton(copyBtn, 'Copied!', 'success');
    });

    saveBtn.addEventListener('click', async () => {
        if (!currentTranscription) return;
        try {
            const res = await fetch('/api/vault/save', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ text: currentTranscription, language: languageSelect.value })
            });
            if (res.ok) {
                flashButton(saveBtn, 'Saved!', 'success');
            } else {
                const data = await res.json();
                alert(data.error || 'Save failed — check vault directory in Preferences');
            }
        } catch (err) {
            alert('Save failed: ' + err.message);
        }
    });

    downloadBtn.addEventListener('click', () => {
        if (!currentTranscription) return;
        const format = downloadFormat.value;
        const blob = new Blob([currentTranscription], { type: 'text/plain' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `transcription-${new Date().toISOString().slice(0, 16)}.${format}`;
        a.click();
        URL.revokeObjectURL(url);
    });

    clearBtn.addEventListener('click', () => {
        transcriptionText.innerHTML = '';
        placeholder.classList.remove('hidden');
        currentTranscription = '';
        timer.textContent = '00:00';
    });

    // --- Keyboard shortcuts ---
    document.addEventListener('keydown', (e) => {
        const inInput = e.target.closest('input, select, textarea, button');

        // Space — toggle recording (when not in input)
        if (e.code === 'Space' && !inInput) {
            e.preventDefault();
            toggleRecording();
        }

        // Escape — close modal
        if (e.code === 'Escape') {
            settingsModal.classList.add('hidden');
        }

        // Comma — open preferences (when not in input)
        if (e.key === ',' && !inInput) {
            e.preventDefault();
            applySettings();
            settingsModal.classList.remove('hidden');
        }

        // Ctrl+C — copy transcription (when not in input)
        if (e.ctrlKey && e.key === 'c' && !inInput && currentTranscription) {
            e.preventDefault();
            navigator.clipboard.writeText(currentTranscription);
            flashButton(copyBtn, 'Copied!', 'success');
        }

        // Ctrl+S — save to vault (when not in input)
        if (e.ctrlKey && e.key === 's' && !inInput) {
            e.preventDefault();
            if (currentTranscription) saveBtn.click();
        }
    });

    // --- AI send buttons ---
    const aiPromptPrefix = 'The following is a speech-to-text transcription. Please review, correct any errors, improve formatting, and respond:\n\n';

    // Ollama — local LLM refine
    el('sendOllama').addEventListener('click', async () => {
        if (!currentTranscription) return;
        const btn = el('sendOllama');
        flashButton(btn, 'Sending...', 'success');

        try {
            const ollamaUrl = settings.ollama_url || 'http://127.0.0.1:11434';
            const res = await fetch(ollamaUrl + '/api/generate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    model: 'llama3.2',
                    prompt: aiPromptPrefix + currentTranscription,
                    stream: false
                })
            });
            const data = await res.json();
            if (data.response) appendTranscription('🦙 Ollama:\n' + data.response);
        } catch (err) {
            alert('Ollama not reachable. Is it running at ' + (settings.ollama_url || 'http://127.0.0.1:11434') + '?');
        }
    });

    // ZeroClaw — local AI agent
    el('sendZeroClaw').addEventListener('click', async () => {
        if (!currentTranscription) return;
        const btn = el('sendZeroClaw');
        try {
            const res = await fetch('http://127.0.0.1:3000/api/message', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ message: aiPromptPrefix + currentTranscription })
            });
            if (res.ok) {
                const data = await res.json();
                appendTranscription('🤖 ZeroClaw:\n' + (data.response || data.message || JSON.stringify(data)));
            } else {
                throw new Error('ZeroClaw returned ' + res.status);
            }
        } catch (err) {
            // Fallback: copy to clipboard and open ZeroClaw
            await navigator.clipboard.writeText(currentTranscription);
            flashButton(btn, 'Copied — paste in ZeroClaw', 'success');
        }
    });

    // Cloud AI buttons — copy + open in browser
    function sendToCloudAI(name, url) {
        if (!currentTranscription) return;
        navigator.clipboard.writeText(aiPromptPrefix + currentTranscription).then(() => {
            window.open(url, '_blank');
        });
    }

    el('sendGemini').addEventListener('click', () =>
        sendToCloudAI('Gemini', 'https://gemini.google.com/app'));

    el('sendClaude').addEventListener('click', () =>
        sendToCloudAI('Claude', 'https://claude.ai/new'));

    el('sendChatGPT').addEventListener('click', () =>
        sendToCloudAI('ChatGPT', 'https://chatgpt.com'));

    // --- Helpers ---
    function flashButton(btn, text, cls) {
        btn.classList.add(cls);
        const svgEl = btn.querySelector('svg');
        const origHTML = btn.innerHTML;
        btn.innerHTML = (svgEl ? svgEl.outerHTML : '') + ' ' + text;
        setTimeout(() => { btn.classList.remove(cls); btn.innerHTML = origHTML; }, 2000);
    }

})();
