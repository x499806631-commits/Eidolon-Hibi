import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { GET, HEAD } from "./route";

describe("serving /mobile/eidolon-companion.apk dynamically", () => {
  let tempDir: string | null = null;

  afterEach(async () => {
    delete process.env.MOBILE_RELEASE_DIR;
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true });
      tempDir = null;
    }
  });

  it("returns 404 when no APK has been built yet or for other filenames", async () => {
    tempDir = await mkdtemp(path.join(os.tmpdir(), "eidolon-apk-"));
    process.env.MOBILE_RELEASE_DIR = tempDir;

    const missing = await HEAD(new Request("http://localhost:3000/mobile/eidolon-companion.apk", { method: "HEAD" }), {
      params: Promise.resolve({ filename: "eidolon-companion.apk" }),
    });
    expect(missing.status).toBe(404);

    const forbidden = await GET(new Request("http://localhost:3000/mobile/other.apk"), {
      params: Promise.resolve({ filename: "other.apk" }),
    });
    expect(forbidden.status).toBe(404);
  });

  it("serves HEAD and GET with Android APK MIME type once the APK exists", async () => {
    tempDir = await mkdtemp(path.join(os.tmpdir(), "eidolon-apk-"));
    process.env.MOBILE_RELEASE_DIR = tempDir;
    await writeFile(path.join(tempDir, "eidolon-companion.apk"), "fake-apk-bytes");

    const head = await HEAD(new Request("http://localhost:3000/mobile/eidolon-companion.apk", { method: "HEAD" }), {
      params: Promise.resolve({ filename: "eidolon-companion.apk" }),
    });
    expect(head.status).toBe(200);
    expect(head.headers.get("content-type")).toBe("application/vnd.android.package-archive");
    expect(head.headers.get("content-length")).toBe("14");

    const get = await GET(new Request("http://localhost:3000/mobile/eidolon-companion.apk"), {
      params: Promise.resolve({ filename: "eidolon-companion.apk" }),
    });
    expect(get.status).toBe(200);
    expect(get.headers.get("content-disposition")).toBe('attachment; filename="eidolon-companion.apk"');
    expect(await get.text()).toBe("fake-apk-bytes");
  });
});
