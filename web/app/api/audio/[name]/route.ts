/**
 * GET /api/audio/[name]
 *
 * Streams a previously generated WAV file from the server's generated-audio
 * directory. This replaces serving from `public/`, which does not work for
 * files created at runtime in a production build.
 *
 * Security: the `name` segment is validated against a strict pattern and the
 * resolved path is confirmed to stay inside AUDIO_DIR, so it cannot be used
 * to read arbitrary files (path traversal).
 */

import { NextResponse } from "next/server";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { AUDIO_DIR } from "@/lib/piper";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Filenames we generate look like "1780038390226-125c0e0a.wav".
const NAME_RE = /^[A-Za-z0-9_-]+\.wav$/;

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ name: string }> },
) {
  const { name } = await params;

  // 1) Validate the shape of the filename.
  if (!NAME_RE.test(name)) {
    return NextResponse.json({ error: "Invalid file name." }, { status: 400 });
  }

  // 2) Resolve and confirm the path stays within AUDIO_DIR.
  const filePath = path.resolve(AUDIO_DIR, name);
  const relative = path.relative(AUDIO_DIR, filePath);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    return NextResponse.json({ error: "Invalid file name." }, { status: 400 });
  }

  // 3) Ensure it exists.
  let fileSize: number;
  try {
    const info = await stat(filePath);
    if (!info.isFile()) throw new Error("not a file");
    fileSize = info.size;
  } catch {
    return NextResponse.json({ error: "Audio not found." }, { status: 404 });
  }

  // 4) Stream it back with audio headers. Convert the Node stream to a Web
  //    ReadableStream so it works with the App Router Response API.
  const nodeStream = createReadStream(filePath);
  const webStream = Readable.toWeb(nodeStream) as ReadableStream;

  return new NextResponse(webStream, {
    status: 200,
    headers: {
      "Content-Type": "audio/wav",
      "Content-Length": String(fileSize),
      // Suggest a filename if the browser downloads it directly.
      "Content-Disposition": `inline; filename="${name}"`,
      "Cache-Control": "private, max-age=3600",
      "Accept-Ranges": "none",
    },
  });
}
