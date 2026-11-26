import { describe, expect, it } from "vitest";

import { isValidServerUrl, normalizeServerUrl, parsePairPayload } from "./connectionStore";

describe("connectionStore pairing payload parser", () => {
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
});
