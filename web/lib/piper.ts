/**
 * Piper TTS integration layer.
 *
 * This repository ships the *Python* implementation of Piper
 * (installed via `pip install piper-tts`). There is no standalone `.exe`;
 * the engine is invoked as:
 *
 *     python -m piper -m <full-path-to-model.onnx> -f <out.wav> -- "<text>"
 *
 * Voices are defined centrally in lib/voices.ts. A request sends a voice `id`;
 * this module looks up the matching `.onnx` filename, builds its absolute path
 * inside MODELS_DIR, and injects that as `--model`. Piper auto-loads the
 * matching `<model>.onnx.json` config next to it.
 *
 * It deliberately avoids a shell so that user text can never be interpreted as
 * shell syntax (no command injection).
 */

import { spawn } from "node:child_process";
import { access, mkdir, readdir } from "node:fs/promises";
import { constants as FS } from "node:fs";
import path from "node:path";

import {
  VOICES,
  getDefaultVoice,
  getVoiceById,
  type VoiceConfig,
} from "./voices";
import {
  SYNTH_PARAMS,
  MAX_TEXT_CHARS,
  defaultSynthesisParams,
  type SynthesisParams,
} from "./synthesis";

// --- Configuration (overridable via .env.local) ---------------------------

/** Project root = the `web/` directory (process.cwd() when running Next.js). */
const PROJECT_ROOT = process.cwd();

/** Command used to launch Python (e.g. "python", "python3", or an abs path). */
export const PIPER_PYTHON = process.env.PIPER_PYTHON?.trim() || "python";

/** Absolute path to the directory holding <voice>.onnx + <voice>.onnx.json. */
export const MODELS_DIR = path.resolve(
  PROJECT_ROOT,
  process.env.PIPER_MODELS_DIR?.trim() || "piper-models",
);

/**
 * Reject input longer than this many characters. Defaults to the shared
 * MAX_TEXT_CHARS (5000) so the client counter and server cap stay in sync.
 */
export const MAX_CHARS = Number(process.env.PIPER_MAX_CHARS) || MAX_TEXT_CHARS;

/**
 * Kill the Piper process if it runs longer than this (ms). At 5000 chars a
 * `medium` voice takes ~15s and a `high` voice ~2 min, so the default is 180s
 * to give high-quality voices headroom at the max length.
 */
export const TIMEOUT_MS = Number(process.env.PIPER_TIMEOUT_MS) || 180_000;

/**
 * Absolute path to the directory where generated WAV files are written.
 *
 * NOTE: We deliberately do NOT use `public/` here. In a production build
 * (`next start`), Next.js only serves files that existed in `public/` at
 * build time — files written there at runtime return 404. Instead we write to
 * a plain server directory and stream the bytes back via GET /api/audio/[name].
 */
export const AUDIO_DIR = path.resolve(PROJECT_ROOT, "generated-audio");

// --- Errors ----------------------------------------------------------------

/** Thrown for problems the caller can turn into a meaningful HTTP status. */
export class PiperError extends Error {
  constructor(
    message: string,
    /** HTTP status to return to the client. */
    public readonly status: number = 500,
  ) {
    super(message);
    this.name = "PiperError";
  }
}

// --- Voice resolution ------------------------------------------------------

/**
 * Filenames are constrained to a safe character set. The config is authored by
 * us (not the client), but this guards against a typo'd entry ever producing a
 * path that escapes MODELS_DIR.
 */
const MODEL_FILENAME_RE = /^[A-Za-z0-9_.-]+\.onnx$/;

export interface ResolvedVoice {
  /** The voice config that was selected. */
  config: VoiceConfig;
  /** Absolute path to its .onnx model inside MODELS_DIR. */
  modelPath: string;
}

/**
 * Report which configured voices actually have their model file on disk.
 * Used by GET /api/voices so the UI only offers usable voices.
 */
export async function listInstalledVoiceIds(): Promise<Set<string>> {
  let entries: string[];
  try {
    entries = await readdir(MODELS_DIR);
  } catch {
    return new Set(); // Directory missing => nothing installed.
  }
  const onDisk = new Set(entries);

  const installed = new Set<string>();
  for (const v of VOICES) {
    if (onDisk.has(v.modelFilename)) installed.add(v.id);
  }
  return installed;
}

/**
 * Resolve a requested voice id to a concrete model path:
 *  1. Look the id up in the central config (fallback to default if missing).
 *  2. Validate the configured filename shape.
 *  3. Confirm the .onnx file exists in MODELS_DIR.
 */
async function resolveVoice(requestedId?: string): Promise<ResolvedVoice> {
  // 1) Config lookup with default fallback.
  const config = getVoiceById(requestedId) ?? getDefaultVoice();

  // 2) Filename sanity / traversal guard.
  if (!MODEL_FILENAME_RE.test(config.modelFilename)) {
    throw new PiperError(
      `Misconfigured voice "${config.id}": invalid model filename ` +
        `"${config.modelFilename}".`,
      500,
    );
  }

  const modelPath = path.resolve(MODELS_DIR, config.modelFilename);
  const relative = path.relative(MODELS_DIR, modelPath);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new PiperError(
      `Misconfigured voice "${config.id}": filename escapes models dir.`,
      500,
    );
  }

  // 3) Existence check — clear message if the model isn't on the server.
  try {
    await access(modelPath, FS.R_OK);
  } catch {
    throw new PiperError(
      `Voice model file not found on server: "${config.modelFilename}". ` +
        `Download it with: python -m piper.download_voices ` +
        `${config.modelFilename.replace(/\.onnx$/, "")} --data-dir piper-models`,
      404,
    );
  }

  return { config, modelPath };
}

export interface SynthesisResult {
  /** API URL the browser can use, e.g. "/api/audio/169...-ab12.wav". */
  url: string;
  /** Bare filename, e.g. "169...-ab12.wav". */
  fileName: string;
  /** Absolute path on disk. */
  filePath: string;
  /** Id of the voice actually used. */
  voiceId: string;
  /** Display name of the voice actually used. */
  voiceName: string;
  /** Synthesis parameters actually used (after validation). */
  params: SynthesisParams;
}

/**
 * Synthesize `text` into a unique WAV file inside AUDIO_DIR and return its API
 * URL. Spawns `python -m piper` without a shell.
 *
 * The text is fed to Piper via STDIN, not as a CLI argument. This sidesteps
 * operating-system command-line length limits (Windows caps a command line at
 * ~8 KB), so the full 5000-character input is always delivered safely. Piper
 * reads stdin line-by-line when no positional text and no --input-file is given.
 *
 * `params` are the validated synthesis settings (speed/expressiveness/rhythm).
 * Callers should pass an already-sanitized object; if omitted, defaults apply.
 */
export async function synthesize(
  text: string,
  requestedVoiceId?: string,
  params: SynthesisParams = defaultSynthesisParams(),
): Promise<SynthesisResult> {
  const trimmed = text?.trim() ?? "";
  if (!trimmed) {
    throw new PiperError("Text is required.", 400);
  }
  if (trimmed.length > MAX_CHARS) {
    throw new PiperError(
      `Text is too long (${trimmed.length} chars). Max is ${MAX_CHARS}.`,
      400,
    );
  }

  const { config, modelPath } = await resolveVoice(requestedVoiceId);

  // Ensure the output directory exists (first run, or after a clean checkout).
  await mkdir(AUDIO_DIR, { recursive: true });

  // Unique, collision-proof filename: timestamp + random suffix.
  const fileName = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}.wav`;
  const filePath = path.join(AUDIO_DIR, fileName);

  // Synthesis flags. Each value is a number from validated params, converted to
  // a string for argv. (e.g. ["--length_scale", "1", "--noise_scale", "0.667"])
  const paramArgs = [
    SYNTH_PARAMS.length_scale.flag,
    String(params.length_scale),
    SYNTH_PARAMS.noise_scale.flag,
    String(params.noise_scale),
    SYNTH_PARAMS.noise_w.flag,
    String(params.noise_w),
  ];

  // Build argv. The full model path goes to -m so Piper loads exactly this
  // voice (and its sibling .onnx.json). No positional text argument: Piper
  // reads the text from stdin (fed in runPiper), which avoids OS arg-length
  // limits and keeps user input out of the command line entirely.
  const args = [
    "-m",
    "piper",
    "-m",
    modelPath,
    "-f",
    filePath,
    ...paramArgs,
  ];

  // Collapse newlines to spaces: Piper treats each stdin line as a separate
  // utterance and writes only the last to -f, so a multi-line paste would
  // otherwise lose all but the final line.
  const stdinText = trimmed.replace(/\r?\n+/g, " ");

  await runPiper(args, stdinText);

  return {
    url: `/api/audio/${fileName}`,
    fileName,
    filePath,
    voiceId: config.id,
    voiceName: config.displayName,
    params,
  };
}

// --- Process runner --------------------------------------------------------

/**
 * Spawn `python <args>` without a shell, write `input` to its stdin, capture
 * stderr for diagnostics, and enforce a timeout. Resolves on exit code 0,
 * rejects with a PiperError otherwise.
 */
function runPiper(args: string[], input: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(PIPER_PYTHON, args, {
      cwd: PROJECT_ROOT,
      // No shell: arguments are passed as a raw argv array (injection-safe).
      shell: false,
      windowsHide: true,
    });

    let stderr = "";
    let settled = false;

    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };

    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      finish(() =>
        reject(
          new PiperError(
            `Piper timed out after ${TIMEOUT_MS}ms. The text may be too long, ` +
              `or the model is slow to load.`,
            504,
          ),
        ),
      );
    }, TIMEOUT_MS);

    child.stderr.on("data", (chunk: Buffer) => {
      // Piper logs progress to stderr; keep the tail for error messages.
      stderr += chunk.toString();
      if (stderr.length > 8000) stderr = stderr.slice(-8000);
    });

    // Feed the text to Piper via stdin, then close the stream so Piper knows
    // input is complete and begins synthesis. A trailing newline ensures the
    // final line is processed. Guard the stdin stream's own errors (e.g. EPIPE
    // if the child died early) so they surface as a PiperError, not an
    // unhandled exception that crashes the process.
    child.stdin.on("error", (err: NodeJS.ErrnoException) => {
      finish(() =>
        reject(
          new PiperError(`Failed writing text to Piper: ${err.message}.`, 500),
        ),
      );
    });
    child.stdin.end(input + "\n", "utf-8");

    // Fires when the binary can't be launched at all (e.g. python not found).
    child.on("error", (err: NodeJS.ErrnoException) => {
      const hint =
        err.code === "ENOENT"
          ? ` Could not launch "${PIPER_PYTHON}". Is Python installed and on ` +
            `PATH, or set PIPER_PYTHON in .env.local to its full path?`
          : "";
      finish(() =>
        reject(new PiperError(`Failed to start Piper: ${err.message}.${hint}`, 500)),
      );
    });

    child.on("close", (code: number | null) => {
      if (code === 0) {
        finish(resolve);
      } else {
        const detail = stderr.trim().split("\n").slice(-5).join("\n");
        finish(() =>
          reject(
            new PiperError(
              `Piper exited with code ${code}.` +
                (detail ? `\n${detail}` : ""),
              500,
            ),
          ),
        );
      }
    });
  });
}
