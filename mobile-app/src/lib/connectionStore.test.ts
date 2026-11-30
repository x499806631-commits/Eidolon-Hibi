import { afterEach, describe, expect, it } from "vitest";

import {
  isValidServerUrl,
  loadPreferences,
  normalizeServerUrl,
  parsePairPayload,
  savePreferences,
} from "./connectionStore";

describe("connectionStore pairing payload parser", () => {
  afterEach(() => {
    delete (globalThis as Record<string, unknown>).localStorage;
  });

  it("parses JSON QR payloads from the PC MobilePairDialog", () => {
    const parsed = parsePairPayload(
      JSON.stringify({ v: 1, server: "http://192.168.0.106:3000/", code: "a7k-9m2" }),
    );
    expect(parsed).toEqual({
      serverUrl: "http://192.168.0.106:3000",
      code: "A7K9M2",
    });
  });

  it("parses eidolon://pair URI payloads as fallback", () => {
    const parsed = parsePairPayload("eidolon://pair?server=http%3A%2F%2F100.88.1.5%3A3000&code=b3c4d5");
    expect(parsed).toEqual({
      serverUrl: "http://100.88.1.5:3000",
      code: "B3C4D5",
    });
  });

  it("rejects malformed or incomplete payloads", () => {
    expect(parsePairPayload("not-a-qr")).toBeNull();
    expect(parsePairPayload(JSON.stringify({ v: 1, server: "ftp://bad", code: "ABCDEF" }))).toBeNull();
    expect(parsePairPayload(JSON.stringify({ v: 1, server: "http://192.168.1.2:3000", code: "12" }))).toBeNull();
  });

  it("normalizes server URLs consistently", () => {
    expect(normalizeServerUrl("192.168.1.2:3000/")).toBe("http://192.168.1.2:3000");
    expect(normalizeServerUrl("https://eidolon.example.com///")).toBe("https://eidolon.example.com");
    expect(isValidServerUrl("100.64.0.2:3000")).toBe(true);
    expect(isValidServerUrl("")).toBe(false);
  });

  it("defaults reachOutNotify to true and persists updates", () => {
    const backing = new Map<string, string>();
    (globalThis as Record<string, unknown>).localStorage = {
      getItem: (k: string) => backing.get(k) ?? null,
      setItem: (k: string, v: string) => backing.set(k, v),
      removeItem: (k: string) => backing.delete(k),
    };

    expect(loadPreferences().reachOutNotify).toBe(true);
    savePreferences({ ...loadPreferences(), reachOutNotify: false });
    expect(loadPreferences().reachOutNotify).toBe(false);
  });
});
