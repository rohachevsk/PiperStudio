/**
 * GET /api/voices
 *
 * Returns the configured voices that are actually installed on disk, so the UI
 * can populate its dropdown:
 *   { voices: [{ id, displayName, accent }], default: "<id>" }
 */

import { NextResponse } from "next/server";
import { DEFAULT_VOICE_ID, VOICES } from "@/lib/voices";
import { listInstalledVoiceIds } from "@/lib/piper";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const installed = await listInstalledVoiceIds();

    // Only offer voices whose model file is present on the server.
    const voices = VOICES.filter((v) => installed.has(v.id)).map((v) => ({
      id: v.id,
      displayName: v.displayName,
      accent: v.accent,
    }));

    // Prefer the configured default if it's installed; else first available.
    const defaultId = installed.has(DEFAULT_VOICE_ID)
      ? DEFAULT_VOICE_ID
      : (voices[0]?.id ?? "");

    return NextResponse.json({ voices, default: defaultId });
  } catch (err) {
    console.error("[/api/voices] Failed to list voices:", err);
    return NextResponse.json(
      { error: "Could not read installed voices." },
      { status: 500 },
    );
  }
}
