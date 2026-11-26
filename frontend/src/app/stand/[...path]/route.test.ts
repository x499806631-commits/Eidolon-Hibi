import { afterEach, describe, expect, it, vi } from "vitest";

import { GET, OPTIONS } from "./route";

describe("proxying /stand/* to the stand nginx service", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.STAND_INTERNAL_URL;
  });

  it("answers OPTIONS preflight with open CORS headers", async () => {
    const res = await OPTIONS(new Request("http://localhost:3000/stand/outfits/1.json", { method: "OPTIONS" }), {
      params: Promise.resolve({ path: ["outfits", "1.json"] }),
    });

    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
  });

  it("streams stand assets with CORS and preserves 304 revalidation", async () => {
    process.env.STAND_INTERNAL_URL = "http://stand-test:8080/";
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response('{"idol_id":1}', {
          headers: {
            "content-type": "application/json",
            etag: '"stand-v1"',
            "cache-control": "public, max-age=3600",
          },
        }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 304, headers: { etag: '"stand-v1"' } }));
    vi.stubGlobal("fetch", fetch);

    const res = await GET(new Request("http://localhost:3000/stand/outfits/1.json"), {
      params: Promise.resolve({ path: ["outfits", "1.json"] }),
    });

    expect(fetch.mock.calls[0][0]).toBe("http://stand-test:8080/outfits/1.json");
    expect(res.status).toBe(200);
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    expect(res.headers.get("etag")).toBe('"stand-v1"');
    expect(await res.text()).toBe('{"idol_id":1}');

    const cached = await GET(
      new Request("http://localhost:3000/stand/outfits/1.json", { headers: { "if-none-match": '"stand-v1"' } }),
      { params: Promise.resolve({ path: ["outfits", "1.json"] }) },
    );
    expect(cached.status).toBe(304);
    expect(cached.body).toBeNull();
    expect(cached.headers.get("access-control-allow-origin")).toBe("*");
  });
});
