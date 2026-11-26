// Dynamically serves runtime-mounted APK artifacts (from ../mobile-app/release) in Next.js
// standalone mode with proper Android package MIME type, without requiring a frontend rebuild.

import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";

const ALLOWED_APK = "eidolon-companion.apk";

function releaseDir(): string {
  return process.env.MOBILE_RELEASE_DIR ?? path.join(process.cwd(), "public", "mobile");
}

async function serveApk(
  request: Request,
  { params }: { params: Promise<{ filename: string }> },
): Promise<Response> {
  const { filename } = await params;
  if (filename !== ALLOWED_APK) {
    return new Response(null, { status: 404 });
  }
  const filePath = path.join(releaseDir(), ALLOWED_APK);
  let info;
  try {
    info = await stat(filePath);
  } catch {
    return new Response(null, { status: 404 });
  }
  if (!info.isFile() || info.size <= 0) {
    return new Response(null, { status: 404 });
  }

  const headers = new Headers({
    "content-type": "application/vnd.android.package-archive",
    "content-disposition": `attachment; filename="${ALLOWED_APK}"`,
    "content-length": String(info.size),
    "cache-control": "no-store",
  });

  if (request.method === "HEAD") {
    return new Response(null, { status: 200, headers });
  }

  const stream = Readable.toWeb(createReadStream(filePath)) as ReadableStream<Uint8Array>;
  return new Response(stream, { status: 200, headers });
}

export const dynamic = "force-dynamic";
export { serveApk as GET, serveApk as HEAD };
