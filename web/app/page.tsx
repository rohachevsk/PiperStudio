"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  SYNTH_PARAMS,
  MAX_TEXT_CHARS,
  defaultSynthesisParams,
} from "@/lib/synthesis";

/** One generated clip, kept in React state for the current session only. */
interface HistoryItem {
  id: string;
  /** API URL of the WAV, e.g. "/api/audio/...-ab12.wav". */
  url: string;
  fileName: string;
  /** Id of the voice used. */
  voiceId: string;
  /** Display name of the voice used. */
  voiceName: string;
  /** First chunk of the source text, for display in the history list. */
  textPreview: string;
  createdAt: number;
}

/** A voice as returned by GET /api/voices. */
interface Voice {
  id: string;
  displayName: string;
  accent: string;
}

interface VoicesResponse {
  voices: Voice[];
  default: string;
}

interface TtsResponse {
  url: string;
  fileName: string;
  voiceId: string;
  voiceName: string;
}

export default function Home() {
  const [text, setText] = useState("");
  const [voices, setVoices] = useState<Voice[]>([]);
  const [voiceId, setVoiceId] = useState("");
  // Synthesis settings (speed / expressiveness / rhythm), seeded with defaults.
  const [params, setParams] = useState(defaultSynthesisParams());
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [current, setCurrent] = useState<HistoryItem | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);

  const audioRef = useRef<HTMLAudioElement | null>(null);

  /** Update a single synthesis param by name. */
  function setParam(name: keyof typeof params, value: number) {
    setParams((prev) => ({ ...prev, [name]: value }));
  }

  /** Reset all synthesis params back to Piper's defaults. */
  function resetParams() {
    setParams(defaultSynthesisParams());
  }

  // Group voices by accent for <optgroup>, preserving server order.
  const voiceGroups = useMemo(() => {
    const groups = new Map<string, Voice[]>();
    for (const v of voices) {
      const list = groups.get(v.accent) ?? [];
      list.push(v);
      groups.set(v.accent, list);
    }
    return [...groups.entries()];
  }, [voices]);

  // Load the list of installed voices once on mount.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/voices");
        if (!res.ok) return;
        const data = (await res.json()) as VoicesResponse;
        if (cancelled) return;
        setVoices(data.voices);
        setVoiceId(data.default || data.voices[0]?.id || "");
      } catch {
        // Non-fatal: the textarea still works; backend falls back to default.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Whenever a new clip becomes current, (re)load and play it.
  useEffect(() => {
    if (current && audioRef.current) {
      audioRef.current.load();
      // Autoplay can be blocked by the browser; ignore the rejection.
      void audioRef.current.play().catch(() => undefined);
    }
  }, [current]);

  async function handleGenerate() {
    const trimmed = text.trim();
    setError(null);

    if (!trimmed) {
      setError("Please enter some text first.");
      return;
    }
    if (trimmed.length > MAX_TEXT_CHARS) {
      setError(`Text is too long. Max is ${MAX_TEXT_CHARS} characters.`);
      return;
    }

    setIsGenerating(true);
    try {
      const res = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: trimmed,
          voice: voiceId || undefined,
          length_scale: params.length_scale,
          noise_scale: params.noise_scale,
          noise_w: params.noise_w,
        }),
      });

      const data = (await res.json()) as TtsResponse & { error?: string };

      if (!res.ok) {
        throw new Error(data.error || `Request failed (${res.status}).`);
      }

      const item: HistoryItem = {
        id: data.fileName,
        url: data.url,
        fileName: data.fileName,
        voiceId: data.voiceId,
        voiceName: data.voiceName,
        textPreview: trimmed.length > 90 ? `${trimmed.slice(0, 90)}…` : trimmed,
        createdAt: Date.now(),
      };

      setCurrent(item);
      setHistory((prev) => [item, ...prev]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setIsGenerating(false);
    }
  }

  /** Force a download of the given clip (anchor "download" attr). */
  function downloadItem(item: HistoryItem) {
    const a = document.createElement("a");
    a.href = item.url;
    a.download = item.fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  const charCount = text.length;
  const overLimit = charCount > MAX_TEXT_CHARS;
  const nearLimit = charCount > MAX_TEXT_CHARS * 0.9;
  const canGenerate = !isGenerating && !overLimit && text.trim().length > 0;

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 to-slate-100 dark:from-slate-950 dark:to-slate-900">
      <main className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 lg:py-14">
        {/* --- Header --- */}
        <header className="mb-10 flex flex-col items-center text-center">
          <span className="mb-3 inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-medium text-indigo-700 dark:border-indigo-900 dark:bg-indigo-950 dark:text-indigo-300">
            <span className="h-1.5 w-1.5 rounded-full bg-indigo-500" />
            Runs 100% locally
          </span>
          <h1 className="bg-gradient-to-br from-slate-900 to-slate-600 bg-clip-text text-4xl font-bold tracking-tight text-transparent dark:from-white dark:to-slate-400 sm:text-5xl">
            Piper Studio
          </h1>
          <p className="mt-3 max-w-md text-sm text-slate-500 dark:text-slate-400">
            Turn text into natural speech with local neural voices. Nothing
            leaves your machine.
          </p>
        </header>

        {/* --- Two-column workspace --- */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.1fr_0.9fr]">
          {/* ===== LEFT: input & settings ===== */}
          <div className="flex flex-col gap-6">
            <Card>
              {/* Text input */}
              <div className="flex flex-col gap-2">
                <label
                  htmlFor="text"
                  className="text-sm font-semibold text-slate-700 dark:text-slate-200"
                >
                  Your text
                </label>
                <textarea
                  id="text"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="Type or paste the text you want to hear…"
                  rows={8}
                  maxLength={MAX_TEXT_CHARS}
                  disabled={isGenerating}
                  className="w-full resize-y rounded-xl border border-slate-200 bg-slate-50/50 p-4 text-sm leading-relaxed text-slate-900 shadow-inner outline-none transition placeholder:text-slate-400 focus:border-indigo-400 focus:bg-white focus:ring-4 focus:ring-indigo-500/10 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950/50 dark:text-slate-100 dark:focus:border-indigo-500 dark:focus:bg-slate-950"
                />
                <div className="flex items-center justify-end">
                  <span
                    className={
                      "text-xs tabular-nums transition-colors " +
                      (overLimit
                        ? "font-semibold text-red-600 dark:text-red-400"
                        : nearLimit
                          ? "font-medium text-amber-600 dark:text-amber-400"
                          : "text-slate-400")
                    }
                  >
                    {charCount.toLocaleString()} /{" "}
                    {MAX_TEXT_CHARS.toLocaleString()}
                  </span>
                </div>
              </div>

              {/* Voice selector (grouped by accent) */}
              <div className="flex flex-col gap-2">
                <label
                  htmlFor="voice"
                  className="text-sm font-semibold text-slate-700 dark:text-slate-200"
                >
                  Voice
                </label>
                <div className="relative">
                  <select
                    id="voice"
                    value={voiceId}
                    onChange={(e) => setVoiceId(e.target.value)}
                    disabled={isGenerating || voices.length === 0}
                    className="w-full appearance-none rounded-xl border border-slate-200 bg-slate-50 p-3 pr-10 text-sm text-slate-900 outline-none transition focus:border-indigo-400 focus:bg-white focus:ring-4 focus:ring-indigo-500/10 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:[color-scheme:dark] dark:focus:border-indigo-500 dark:focus:bg-slate-800"
                  >
                    {voices.length === 0 ? (
                      <option
                        value=""
                        className="bg-white text-slate-900 dark:bg-slate-800 dark:text-slate-100"
                      >
                        No voices installed
                      </option>
                    ) : (
                      voiceGroups.map(([accent, list]) => (
                        <optgroup
                          key={accent}
                          label={accent}
                          className="bg-white font-semibold text-slate-900 dark:bg-slate-900 dark:text-slate-200"
                        >
                          {list.map((v) => (
                            <option
                              key={v.id}
                              value={v.id}
                              className="bg-white font-normal text-slate-900 dark:bg-slate-800 dark:text-slate-100"
                            >
                              {v.displayName}
                            </option>
                          ))}
                        </optgroup>
                      ))
                    )}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                </div>
              </div>
            </Card>

            {/* Voice settings */}
            <Card>
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                  Fine-tuning
                </h3>
                <button
                  type="button"
                  onClick={resetParams}
                  disabled={isGenerating}
                  className="text-xs font-medium text-indigo-600 underline-offset-2 transition hover:underline disabled:opacity-50 dark:text-indigo-400"
                >
                  Reset
                </button>
              </div>

              <div className="flex flex-col gap-5">
                <Slider
                  id="length_scale"
                  label="Speed"
                  hint="lower = faster"
                  value={params.length_scale}
                  spec={SYNTH_PARAMS.length_scale}
                  disabled={isGenerating}
                  onChange={(v) => setParam("length_scale", v)}
                />
                <Slider
                  id="noise_scale"
                  label="Expressiveness"
                  hint="pitch variation"
                  value={params.noise_scale}
                  spec={SYNTH_PARAMS.noise_scale}
                  disabled={isGenerating}
                  onChange={(v) => setParam("noise_scale", v)}
                />
                <Slider
                  id="noise_w"
                  label="Rhythm"
                  hint="phoneme length variation"
                  value={params.noise_w}
                  spec={SYNTH_PARAMS.noise_w}
                  disabled={isGenerating}
                  onChange={(v) => setParam("noise_w", v)}
                />
              </div>
            </Card>

            {/* Generate button + error */}
            <div className="flex flex-col gap-3">
              <button
                type="button"
                onClick={handleGenerate}
                disabled={!canGenerate}
                className="group inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-6 text-sm font-semibold text-white shadow-lg shadow-indigo-600/20 transition hover:bg-indigo-500 hover:shadow-indigo-600/30 active:scale-[0.99] disabled:cursor-not-allowed disabled:bg-slate-300 disabled:shadow-none dark:disabled:bg-slate-700"
              >
                {isGenerating ? (
                  <>
                    <Spinner />
                    Generating…
                  </>
                ) : (
                  <>
                    <PlayIcon className="h-4 w-4" />
                    Generate Audio
                  </>
                )}
              </button>

              {error && (
                <p
                  role="alert"
                  className="whitespace-pre-wrap rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
                >
                  {error}
                </p>
              )}
            </div>
          </div>

          {/* ===== RIGHT: player & history ===== */}
          <div className="flex flex-col gap-6">
            {/* Player / loading skeleton / empty state */}
            <Card>
              <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                Now playing
              </h3>

              {isGenerating ? (
                <PlayerSkeleton />
              ) : current ? (
                <div className="flex flex-col gap-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="line-clamp-2 text-sm font-medium text-slate-800 dark:text-slate-100">
                        {current.textPreview}
                      </p>
                      <p className="mt-1 inline-flex items-center gap-1.5 text-xs text-slate-400">
                        <SpeakerIcon className="h-3.5 w-3.5" />
                        {current.voiceName}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => downloadItem(current)}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                    >
                      <DownloadIcon className="h-3.5 w-3.5" />
                      Download
                    </button>
                  </div>
                  {/* key forces the element to refresh its source on each clip */}
                  <audio
                    ref={audioRef}
                    key={current.id}
                    controls
                    className="w-full"
                    src={current.url}
                  >
                    Your browser does not support the audio element.
                  </audio>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center gap-3 py-10 text-center">
                  <div className="flex h-14 w-14 items-center justify-center rounded-full bg-slate-100 dark:bg-slate-800">
                    <SpeakerIcon className="h-6 w-6 text-slate-400" />
                  </div>
                  <p className="text-sm text-slate-400">
                    Your generated audio will appear here.
                  </p>
                </div>
              )}
            </Card>

            {/* Session history */}
            {history.length > 0 && (
              <Card>
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                    History
                  </h3>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                    {history.length}
                  </span>
                </div>
                <ul className="scroll-thin -mr-1 flex max-h-80 flex-col gap-2 overflow-y-auto pr-1">
                  {history.map((item) => {
                    const isActive = current?.id === item.id;
                    return (
                      <li
                        key={item.id}
                        className={
                          "group flex items-center justify-between gap-3 rounded-xl border p-3 text-sm transition " +
                          (isActive
                            ? "border-indigo-300 bg-indigo-50/60 dark:border-indigo-800 dark:bg-indigo-950/40"
                            : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800/60")
                        }
                      >
                        <button
                          type="button"
                          onClick={() => setCurrent(item)}
                          className="flex min-w-0 flex-1 items-center gap-3 text-left"
                          title="Play this clip"
                        >
                          <span
                            className={
                              "flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition " +
                              (isActive
                                ? "bg-indigo-600 text-white"
                                : "bg-slate-100 text-slate-500 group-hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-400")
                            }
                          >
                            <PlayIcon className="h-3.5 w-3.5" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-slate-800 dark:text-slate-100">
                              {item.textPreview}
                            </span>
                            <span className="text-xs text-slate-400">
                              {new Date(item.createdAt).toLocaleTimeString()} ·{" "}
                              {item.voiceName}
                            </span>
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => downloadItem(item)}
                          className="shrink-0 rounded-lg p-2 text-slate-400 opacity-0 transition hover:bg-slate-100 hover:text-slate-700 focus:opacity-100 group-hover:opacity-100 dark:hover:bg-slate-700 dark:hover:text-slate-200"
                          title="Download"
                          aria-label="Download clip"
                        >
                          <DownloadIcon className="h-4 w-4" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </Card>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

/** A surface panel: rounded, bordered, subtle shadow. */
function Card({ children }: { children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-5 rounded-2xl border border-slate-200 bg-white/80 p-5 shadow-sm backdrop-blur-sm dark:border-slate-800 dark:bg-slate-900/70 sm:p-6">
      {children}
    </section>
  );
}

/** A labeled range slider with a live numeric readout and filled track. */
function Slider({
  id,
  label,
  hint,
  value,
  spec,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  hint: string;
  value: number;
  spec: { min: number; max: number; step: number; default: number };
  disabled: boolean;
  onChange: (value: number) => void;
}) {
  // Show as many decimals as the step implies (e.g. step 0.01 -> 2 decimals).
  const decimals = (String(spec.step).split(".")[1] ?? "").length;
  // Fill percentage for the colored portion of the track (see globals.css).
  const pct = ((value - spec.min) / (spec.max - spec.min)) * 100;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-sm text-slate-700 dark:text-slate-300">
          {label}{" "}
          <span className="text-xs text-slate-400">({hint})</span>
        </label>
        <span className="min-w-[3rem] rounded-md bg-slate-100 px-2 py-0.5 text-right font-mono text-xs tabular-nums text-slate-700 dark:bg-slate-800 dark:text-slate-200">
          {value.toFixed(decimals)}
        </span>
      </div>
      <input
        id={id}
        type="range"
        className="slider"
        min={spec.min}
        max={spec.max}
        step={spec.step}
        value={value}
        disabled={disabled}
        style={{ ["--pct" as string]: `${pct}%` }}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  );
}

/** Skeleton shown in the player card while audio is generating. */
function PlayerSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-hidden="true">
      <div className="flex items-center justify-between gap-3">
        <div className="flex-1 space-y-2">
          <div className="shimmer relative h-3.5 w-3/4 overflow-hidden rounded bg-slate-200 dark:bg-slate-800" />
          <div className="shimmer relative h-3 w-1/3 overflow-hidden rounded bg-slate-200 dark:bg-slate-800" />
        </div>
        <div className="shimmer relative h-7 w-24 overflow-hidden rounded-lg bg-slate-200 dark:bg-slate-800" />
      </div>
      <div className="shimmer relative h-12 w-full overflow-hidden rounded-lg bg-slate-200 dark:bg-slate-800" />
      <p className="text-center text-xs text-slate-400">
        Synthesizing audio — longer text and higher-quality voices take more
        time.
      </p>
    </div>
  );
}

// PLACEHOLDER_ICONS

/** Inline loading spinner shown on the Generate button. */
function Spinner() {
  return (
    <svg
      className="h-4 w-4 animate-spin"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <circle
        className="opacity-25"
        cx="12"
        cy="12"
        r="10"
        stroke="currentColor"
        strokeWidth="4"
      />
      <path
        className="opacity-75"
        fill="currentColor"
        d="M4 12a8 8 0 0 1 8-8v4a4 4 0 0 0-4 4H4z"
      />
    </svg>
  );
}

/** Solid play triangle. */
function PlayIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M8 5.14v13.72a1 1 0 0 0 1.5.86l11-6.86a1 1 0 0 0 0-1.72l-11-6.86A1 1 0 0 0 8 5.14z" />
    </svg>
  );
}

/** Download arrow into a tray. */
function DownloadIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="7 10 12 15 17 10" />
      <line x1="12" y1="15" x2="12" y2="3" />
    </svg>
  );
}

/** Speaker / audio glyph. */
function SpeakerIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
      <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
      <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
    </svg>
  );
}

/** Chevron used as the custom <select> caret. */
function ChevronDown({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polyline points="6 9 12 15 18 9" />
    </svg>
  );
}
