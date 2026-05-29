/**
 * POST /api/tts
 *
 * Accepts JSON:
 *   { text: string, voice?: string,
 *     length_scale?: number, noise_scale?: number, noise_w?: number }
 *
 * Runs the local Piper TTS engine and returns JSON describing the generated
 * audio file: { url, fileName, voiceId, voiceName, params }.
 *
 * The heavy lifting (validation, spawning Piper, error mapping) lives in
 * lib/piper.ts and lib/synthesis.ts. This handler just adapts it to HTTP.
 */

import { NextRequest, NextResponse } from "next/server";
import { PiperError, synthesize } from "@/lib/piper";
import { sanitizeSynthesisParams } from "@/lib/synthesis";

// Spawning a child process requires the Node.js runtime (not Edge).
export const runtime = "nodejs";
// Each request runs the engine fresh; never cache the response.
export const dynamic = "force-dynamic";

interface TtsRequestBody {
  text?: unknown;
  voice?: unknown;
  length_scale?: unknown;
  noise_scale?: unknown;
  noise_w?: unknown;
}

export async function POST(req: NextRequest) {
  // --- Parse body ----------------------------------------------------------
  let body: TtsRequestBody;
  try {
    body = (await req.json()) as TtsRequestBody;
  } catch {
    return NextResponse.json(
      { error: "Request body must be valid JSON." },
      { status: 400 },
    );
  }

  // --- Validate field types ------------------------------------------------
  if (typeof body.text !== "string") {
    return NextResponse.json(
      { error: 'Field "text" is required and must be a string.' },
      { status: 400 },
    );
  }
  if (body.voice !== undefined && typeof body.voice !== "string") {
    return NextResponse.json(
      { error: 'Field "voice" must be a string when provided.' },
      { status: 400 },
    );
  }

  // Synthesis params: missing / non-numeric / out-of-range values silently
  // fall back to their defaults (handled in sanitizeSynthesisParams).
  const params = sanitizeSynthesisParams(body);

  // --- Synthesize ----------------------------------------------------------
  try {
    const result = await synthesize(body.text, body.voice, params);
    return NextResponse.json(
      {
        url: result.url,
        fileName: result.fileName,
        voiceId: result.voiceId,
        voiceName: result.voiceName,
        params: result.params,
      },
      { status: 200 },
    );
  } catch (err) {
    if (err instanceof PiperError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    // Unexpected failure: log server-side, return a generic message.
    console.error("[/api/tts] Unexpected error:", err);
    return NextResponse.json(
      { error: "Internal error while generating audio." },
      { status: 500 },
    );
  }
}

// Friendly response for accidental GETs.
export function GET() {
  return NextResponse.json(
    {
      error:
        "Use POST with a JSON body: { text, voice?, length_scale?, noise_scale?, noise_w? }.",
    },
    { status: 405 },
  );
}
