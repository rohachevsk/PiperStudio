/**
 * Central voice configuration (shared by the API and the UI).
 *
 * Each voice maps an internal `id` (sent by the client) to the actual Piper
 * model file on disk. To add a voice:
 *   1. Download it:  python -m piper.download_voices <name> --data-dir piper-models
 *   2. Add an entry below with its `.onnx` filename.
 *
 * The `modelFilename` must exactly match the file in `piper-models/`. Piper
 * automatically loads the matching `<modelFilename>.json` config next to it,
 * so only the `.onnx` name is listed here.
 *
 * Scope: English MALE voices only. Piper's catalog has no Australian (en_AU)
 * or Canadian (en_CA) voices — only US (en_US) and British (en_GB) — and only
 * ~11 distinct male single-speaker datasets. The list below reaches 14 entries
 * by including the quality variants that two speakers (Ryan, Alan) offer.
 */

/** Accent groups, used for <optgroup> labels in the UI dropdown. */
export type Accent = "US English" | "British English";

export interface VoiceConfig {
  /** Internal key sent in the API request body (stable, URL/JSON-safe). */
  id: string;
  /** Human-friendly label shown in the UI dropdown. */
  displayName: string;
  /** Accent group for <optgroup> grouping. */
  accent: Accent;
  /** Exact .onnx filename inside the models directory. */
  modelFilename: string;
}

/** All voices the app knows about. English male voices only (14 entries). */
export const VOICES: VoiceConfig[] = [
  // --- US English ---------------------------------------------------------
  {
    id: "en_us_ryan_high",
    displayName: "Ryan — high quality",
    accent: "US English",
    modelFilename: "en_US-ryan-high.onnx",
  },
  {
    id: "en_us_ryan_medium",
    displayName: "Ryan — medium quality",
    accent: "US English",
    modelFilename: "en_US-ryan-medium.onnx",
  },
  {
    id: "en_us_ryan_low",
    displayName: "Ryan — low quality (fastest)",
    accent: "US English",
    modelFilename: "en_US-ryan-low.onnx",
  },
  {
    id: "en_us_joe",
    displayName: "Joe",
    accent: "US English",
    modelFilename: "en_US-joe-medium.onnx",
  },
  {
    id: "en_us_john",
    displayName: "John",
    accent: "US English",
    modelFilename: "en_US-john-medium.onnx",
  },
  {
    id: "en_us_norman",
    displayName: "Norman",
    accent: "US English",
    modelFilename: "en_US-norman-medium.onnx",
  },
  {
    id: "en_us_bryce",
    displayName: "Bryce",
    accent: "US English",
    modelFilename: "en_US-bryce-medium.onnx",
  },
  {
    id: "en_us_kusal",
    displayName: "Kusal",
    accent: "US English",
    modelFilename: "en_US-kusal-medium.onnx",
  },
  {
    id: "en_us_norman_reza",
    displayName: "Reza Ibrahim",
    accent: "US English",
    modelFilename: "en_US-reza_ibrahim-medium.onnx",
  },
  {
    id: "en_us_hfc_male",
    displayName: "HFC Male",
    accent: "US English",
    modelFilename: "en_US-hfc_male-medium.onnx",
  },
  {
    id: "en_us_danny",
    displayName: "Danny",
    accent: "US English",
    modelFilename: "en_US-danny-low.onnx",
  },
  // --- British English ----------------------------------------------------
  {
    id: "en_gb_alan_medium",
    displayName: "Alan — medium quality",
    accent: "British English",
    modelFilename: "en_GB-alan-medium.onnx",
  },
  {
    id: "en_gb_alan_low",
    displayName: "Alan — low quality (fastest)",
    accent: "British English",
    modelFilename: "en_GB-alan-low.onnx",
  },
  {
    id: "en_gb_northern_male",
    displayName: "Northern English Male",
    accent: "British English",
    modelFilename: "en_GB-northern_english_male-medium.onnx",
  },
];

/** The voice used when the request omits one or sends an unknown id. */
export const DEFAULT_VOICE_ID = "en_us_ryan_medium";

/** Ordered list of accents that actually have voices, for stable UI grouping. */
export const ACCENT_ORDER: Accent[] = ["US English", "British English"];

/** Group voices by accent, preserving ACCENT_ORDER and in-array voice order. */
export function voicesByAccent(
  voices: VoiceConfig[],
): { accent: Accent; voices: VoiceConfig[] }[] {
  return ACCENT_ORDER.map((accent) => ({
    accent,
    voices: voices.filter((v) => v.accent === accent),
  })).filter((group) => group.voices.length > 0);
}

/** Look up a voice by id. Returns undefined if not configured. */
export function getVoiceById(id: string | undefined | null): VoiceConfig | undefined {
  if (!id) return undefined;
  return VOICES.find((v) => v.id === id);
}

/** The default voice config (guaranteed to exist in VOICES). */
export function getDefaultVoice(): VoiceConfig {
  const fallback = getVoiceById(DEFAULT_VOICE_ID);
  if (!fallback) {
    // Misconfiguration guard: DEFAULT_VOICE_ID must point at a real entry.
    throw new Error(
      `DEFAULT_VOICE_ID "${DEFAULT_VOICE_ID}" is not present in VOICES.`,
    );
  }
  return fallback;
}
