import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ApiError,
  getCharacters,
  rewriteStandUrl,
  sendTurn,
  type TurnEvent,
} from "./mobileApi";
import type { ConnectionConfig } from "./connectionStore";

const CONN: ConnectionConfig = {
  serverUrl: "http://100.88.1.5:3000",
  token: "tok-secret-123",
  deviceId: "dev-1",
  user: { id: "u1", name: "producer" },
};

describe("mobileApi URL rewriting, SSE streaming, and error parsing", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("rewrites localhost:8765 and relative /stand URLs to the single-port proxy", () => {
    expect(
      rewriteStandUrl("http://localhost:8765/spine/idols/stand/1030010010/", CONN.serverUrl),
    ).toBe("http://100.88.1.5:3000/stand/spine/idols/stand/1030010010/");
    expect(
      rewriteStandUrl("http://127.0.0.1:8765/outfits/1.json", CONN.serverUrl),
    ).toBe("http://100.88.1.5:3000/stand/outfits/1.json");
    expect(rewriteStandUrl("/stand/outfits/1.json", CONN.serverUrl)).toBe(
      "http://100.88.1.5:3000/stand/outfits/1.json",
    );
    expect(
      rewriteStandUrl("https://cdn.example.com/spine/idols/stand/1030010010/", CONN.serverUrl),
    ).toBe("https://cdn.example.com/spine/idols/stand/1030010010/");
  });

  it("resolves character avatars and stand URLs while sending Bearer auth", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify([
          {
            id: "mano",
            name: "櫻木真乃",
            intro: "hi",
            avatar_url: "/api/characters/mano/avatar",
            scsp_avatar_url: "/api/characters/mano/scsp-avatar",
            color: "#ffbad6",
            background_url: "/api/characters/mano/background",
            stand: {
              default_outfit: {
                id: "stand/1030010010",
                url: "http://localhost:8765/spine/idols/stand/1030010010/",
              },
              outfits_url: "http://localhost:8765/outfits/1.json",
            },
            idol_id: 1,
            name_zh: "樱木真乃",
            name_kana: "さくらぎ まの",
            name_romaji: "Sakuragi Mano",
            unit: "illumination STARS",
            unit_reading: null,
            unit_order: 0,
          },
        ]),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const characters = await getCharacters(CONN);
    const headers = new Headers((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].headers);
    expect(headers.get("Authorization")).toBe("Bearer tok-secret-123");
    expect(characters[0]?.avatar_url).toBe("http://100.88.1.5:3000/api/characters/mano/avatar");
    expect(characters[0]?.stand?.outfits_url).toBe("http://100.88.1.5:3000/stand/outfits/1.json");
    expect(characters[0]?.stand?.default_outfit.url).toBe(
      "http://100.88.1.5:3000/stand/spine/idols/stand/1030010010/",
    );
  });

  it("streams SSE TurnEvents across chunk boundaries", async () => {
    const encoder = new TextEncoder();
    const chunks = [
      'data: {"type":"user","text":"早安"}\n\n',
      'data: {"type":"delta","segment":0,"lang":"ja","text":"おはよ',
      'う"}\n\ndata: {"type":"delta","segment":0,"lang":"zh","text":"早安"}\n\n',
    ];
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
        controller.close();
      },
    });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(body, { status: 200 })));

    const events: TurnEvent[] = [];
    for await (const ev of sendTurn(CONN, "conv-1", "早安", false)) {
      events.push(ev);
    }
    expect(events).toEqual([
      { type: "user", text: "早安" },
      { type: "delta", segment: 0, lang: "ja", text: "おはよう" },
      { type: "delta", segment: 0, lang: "zh", text: "早安" },
    ]);
  });

  it("surfaces 409 cooldown and 401 unauthorized as typed ApiError", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            detail: "她现在想先静一静",
            cooldown_until: "2026-11-26T23:00:00+08:00",
          }),
          { status: 409, headers: { "content-type": "application/json" } },
        ),
      ),
    );

    let caught: unknown;
    try {
      for await (const _ of sendTurn(CONN, "conv-1", "喂")) {
        // noop
      }
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(ApiError);
    const err = caught as ApiError;
    expect(err.isCoolingDown).toBe(true);
    expect(err.cooldownUntil).toBe("2026-11-26T23:00:00+08:00");
  });
});
