/**
 * Synthesis parameters exposed to the user, mapped to Piper CLI flags.
 *
 * This module is intentionally framework-free (no Node/React imports) so it can
 * be shared by both the client component (slider bounds) and the server
 * (validation), keeping a single source of truth for defaults and ranges.
 *
 * Piper flags (see `python -m piper --help`):
 *   --length_scale  phoneme length  (higher = slower speech)
 *   --noise_scale   generator noise  (higher = more expressive/variable)
 *   --noise_w       phoneme width noise (higher = more rhythm variation)
 */

export interface ParamSpec {
  /** CLI flag passed to Piper, e.g. "--length_scale". */
  flag: string;
  /** Default value used when missing or out of bounds. */
  default: number;
  min: number;
  max: number;
  step: number;
}

/** Param specs keyed by the JSON field name used in the API payload. */
export const SYNTH_PARAMS = {
  length_scale: { flag: "--length_scale", default: 1.0, min: 0.5, max: 2.0, step: 0.1 },
  noise_scale: { flag: "--noise_scale", default: 0.667, min: 0.3, max: 1.0, step: 0.01 },
  noise_w: { flag: "--noise_w", default: 0.8, min: 0.3, max: 1.0, step: 0.1 },
} as const satisfies Record<string, ParamSpec>;

/** Names of the tunable params, e.g. "length_scale" | "noise_scale" | "noise_w". */
export type SynthParamName = keyof typeof SYNTH_PARAMS;

/**
 * Maximum characters accepted per synthesis request. Shared by the client
 * (counter + disable) and the server (hard enforcement).
 *
 * Why 5000: empirically safe on this machine — 5000 chars synthesize without
 * freezing. Text is sent to Piper via STDIN (not as a CLI argument), so OS
 * command-line length limits (Windows ~8 KB) do not apply. The practical
 * constraint is time, not safety: at 5000 chars a `medium` voice takes ~15s and
 * a `high` voice ~2 min, which the server timeout accommodates.
 */
export const MAX_TEXT_CHARS = 5000;

/** A complete, validated set of synthesis parameters. */
export type SynthesisParams = Record<SynthParamName, number>;

/** The all-defaults parameter set. */
export function defaultSynthesisParams(): SynthesisParams {
  return {
    length_scale: SYNTH_PARAMS.length_scale.default,
    noise_scale: SYNTH_PARAMS.noise_scale.default,
    noise_w: SYNTH_PARAMS.noise_w.default,
  };
}

/**
 * Validate one raw value against its spec. Per requirements: if the value is
 * missing, not a finite number, or out of [min, max] bounds, fall back to the
 * default (we do NOT silently clamp).
 */
function sanitizeOne(name: SynthParamName, raw: unknown): number {
  const spec = SYNTH_PARAMS[name];
  if (typeof raw !== "number" || !Number.isFinite(raw)) return spec.default;
  if (raw < spec.min || raw > spec.max) return spec.default;
  return raw;
}

/**
 * Build a validated SynthesisParams from an arbitrary request body object.
 * Unknown/missing/out-of-range fields become their defaults.
 */
export function sanitizeSynthesisParams(input: unknown): SynthesisParams {
  const obj = (input ?? {}) as Record<string, unknown>;
  return {
    length_scale: sanitizeOne("length_scale", obj.length_scale),
    noise_scale: sanitizeOne("noise_scale", obj.noise_scale),
    noise_w: sanitizeOne("noise_w", obj.noise_w),
  };
}
