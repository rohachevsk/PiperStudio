# Piper TTS Web App

A local text-to-speech web app. Type text in the browser, the Next.js backend
runs the **Piper** TTS engine on your machine, and you get audio you can play
and download. Nothing is sent to the cloud.

> **Important — this is the _Python_ Piper, not a standalone `.exe`.**
> The parent folder (`piper1-gpl`) is the source for the pip package
> `piper-tts`. The engine is invoked as `python -m piper`, which this app
> calls via Node's `child_process`. There is no `piper.exe` to download.

---

## 1. Prerequisites

| Tool    | Version used here | Check                |
| ------- | ----------------- | -------------------- |
| Node.js | 18+ (tested 24)   | `node --version`     |
| npm     | 9+ (tested 11)    | `npm --version`      |
| Python  | 3.9+ (tested 3.14)| `python --version`   |

---

## 2. Install the Piper engine (Python)

`piper-tts` ships as a prebuilt wheel, so this is just pip:

```sh
pip install piper-tts
```

Verify it imports / runs:

```sh
python -m piper --help
```

> On Windows, if `python` isn't found, use the full path (e.g.
> `C:\Python314\python.exe`) and set `PIPER_PYTHON` in `.env.local` (see step 5).
> On Linux/macOS the command is usually `python3`.

---

## 3. Download a voice

A voice is **two files**: a `<voice>.onnx` model and a `<voice>.onnx.json`
config. Browse/listen to voices here:

- Samples: https://rhasspy.github.io/piper-samples/
- Files: https://huggingface.co/rhasspy/piper-voices/tree/main

Download straight into this app's `piper-models/` directory:

```sh
# from the web/ folder
python -m piper.download_voices en_US-lessac-medium --data-dir piper-models
```

You can install more than one; each adds two files and shows up in the UI's
voice selector automatically. To remove a voice, delete its two files.

> Manual alternative: download the `.onnx` and `.onnx.json` from Hugging Face
> and drop both into `piper-models/`. The file stem (e.g. `en_US-lessac-medium`)
> is the voice name.

---

## 4. Folder structure

```
web/
├── app/
│   ├── api/
│   │   ├── audio/[name]/route.ts   # GET — streams a generated WAV back
│   │   ├── tts/route.ts            # POST { text, voice? } — runs Piper
│   │   └── voices/route.ts         # GET  — lists installed voices
│   ├── globals.css                 # Tailwind v4 entry
│   ├── layout.tsx
│   └── page.tsx                    # the whole UI (client component)
├── lib/
│   └── piper.ts                    # spawns `python -m piper` safely
├── piper-models/                   # <-- put <voice>.onnx + .onnx.json here
│   ├── en_US-lessac-medium.onnx
│   └── en_US-lessac-medium.onnx.json
├── generated-audio/                # <-- WAVs written at runtime (gitignored)
├── .env.example                    # copy to .env.local to override defaults
├── next.config.js
├── package.json
├── postcss.config.js
├── tailwind (via @tailwindcss/postcss)
└── tsconfig.json
```

Why `generated-audio/` and not `public/audio/`? In a production build
(`next start`), Next.js only serves files that were in `public/` **at build
time**. Files written there at runtime 404. So generated clips live in
`generated-audio/` and are streamed back through `/api/audio/[name]`, which
behaves identically in `dev` and `start` and also blocks path traversal.

---

## 5. Configuration (optional)

Defaults work out of the box. To override, copy `.env.example` to `.env.local`:

```sh
cp .env.example .env.local
```

| Variable             | Default               | Meaning                                   |
| -------------------- | --------------------- | ----------------------------------------- |
| `PIPER_PYTHON`       | `python`              | How to launch Python (`python3`, abs path)|
| `PIPER_MODELS_DIR`   | `piper-models`        | Where the voice files live                |
| `PIPER_DEFAULT_VOICE`| `en_US-lessac-medium` | Voice used when none is selected          |
| `PIPER_MAX_CHARS`    | `2000`                | Max characters per request                |
| `PIPER_TIMEOUT_MS`   | `60000`               | Kill Piper if a job runs longer than this |

---

## 6. Run

```sh
npm install
npm run dev          # http://localhost:3000
```

Production:

```sh
npm run build
npm start
```

---

## 7. API reference

### `POST /api/tts`

```jsonc
// request
{ "text": "Hello world", "voice": "en_US-lessac-medium" /* optional */ }

// 200 response
{ "url": "/api/audio/1780038596326-bd6b5a09.wav",
  "fileName": "1780038596326-bd6b5a09.wav",
  "voice": "en_US-lessac-medium" }
```

Errors return `{ "error": "..." }` with an appropriate status: `400` (empty /
too long / unknown or invalid voice / bad JSON), `500` (Piper failed / no
voices installed), `504` (timeout).

### `GET /api/voices`

```json
{ "voices": ["en_US-lessac-medium"], "default": "en_US-lessac-medium" }
```

### `GET /api/audio/[name]`

Streams a generated WAV (`audio/wav`). Validates the filename and confirms the
resolved path stays inside `generated-audio/`.

---

## 8. Notes & limits

- **Cold start per request.** The CLI reloads the model on every call, so the
  first word of audio takes ~1–2s. For high throughput, the Piper HTTP server
  (`python -m piper.http_server`) keeps the model warm; this app uses the CLI
  for simplicity and zero extra moving parts.
- **History is session-only.** The UI keeps a list in React state; it clears on
  refresh. The WAV files themselves remain in `generated-audio/` until you
  delete them — add a cleanup job if you generate a lot.
- **No auth.** This is a local single-user app and the API has no
  authentication. Do not expose it to the public internet as-is; anyone who can
  reach it can run synthesis (CPU cost) and read any clip filename they know.
