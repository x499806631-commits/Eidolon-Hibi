import { describe, expect, it } from "vitest";

import type { ConnectionConfig } from "@/lib/connectionStore";
import {
  buildOfferRequestParams,
  isPrivateNetworkHost,
  optimizeIceServers,
} from "@/lib/mobileCall";
import { directStand, directionOf, startingStand } from "@/lib/standDirection";

const CONN: ConnectionConfig = {
  serverUrl: "http://100.88.1.5:3000/",
  token: "secret-bearer-token",
  deviceId: "dev-1",
  user: { id: "u1", name: "producer" },
};

describe("mobileCall WebRTC offer params and ICE optimization", () => {
  it("builds webrtcRequestParams with full URL and a real Headers instance for SmallWebRTCTransport PATCH", () => {
    const params = buildOfferRequestParams(CONN, {
      conversation_id: "c1",
      muted: false,
      quality: "standard",
    });

    expect(params.endpoint).toBe("http://100.88.1.5:3000/api/offer");
    expect(params.headers).toBeInstanceOf(Headers);
    // SmallWebRTCTransport.flushIceCandidates() calls Object.fromEntries(headers.entries())
    const entries = Object.fromEntries(params.headers.entries());
    expect(entries.authorization).toBe("Bearer secret-bearer-token");
    expect(entries["x-timezone"]).toBeTruthy();
  });

  it("identifies LAN and virtual LAN (Tailscale/EasyTier CGNAT) hosts accurately", () => {
    expect(isPrivateNetworkHost("http://192.168.0.106:3000")).toBe(true);
    expect(isPrivateNetworkHost("http://100.88.1.5:3000")).toBe(true);
    expect(isPrivateNetworkHost("http://10.144.0.2:3000")).toBe(true);
    expect(isPrivateNetworkHost("http://172.20.1.5:3000")).toBe(true);
    expect(isPrivateNetworkHost("http://localhost:3000")).toBe(true);
    expect(isPrivateNetworkHost("https://eidolon.example.com")).toBe(false);
    expect(isPrivateNetworkHost("http://100.128.0.1:3000")).toBe(false);
  });

  it("strips China-blocked Google STUN on private/VPN networks while keeping custom TURN", () => {
    const servers: RTCIceServer[] = [
      { urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] },
      { urls: "turn:turn.example.com:3478", username: "u", credential: "p" },
    ];

    expect(optimizeIceServers(servers, "http://100.88.1.5:3000")).toEqual([
      { urls: "turn:turn.example.com:3478", username: "u", credential: "p" },
    ]);
    expect(
      optimizeIceServers([{ urls: "stun:stun.l.google.com:19302" }], "http://192.168.1.10:3000"),
    ).toEqual([]);
    expect(optimizeIceServers(servers, "https://eidolon.example.com")).toEqual(servers);
  });

  it("tracks Spine stand emotion, speaking mouth, and user gaze transitions", () => {
    let state = startingStand(false);
    state = directStand(state, { type: "emotion", reply: 1, segment: 0, emotion: "happy", nod: "yes" });
    state = directStand(state, { type: "segment-playing", reply: 1, segment: 0 });
    state = directStand(state, { type: "bot-started-speaking" });

    expect(directionOf(state).mood).toBe("happy");
    expect(directionOf(state).speaking).toBe(true);
    expect(directionOf(state).nod?.kind).toBe("yes");

    state = directStand(state, { type: "bot-stopped-speaking" });
    state = directStand(state, { type: "user-started-speaking" });
    expect(directionOf(state).speaking).toBe(false);
    expect(directionOf(state).looking).toBe(true);
  });
});
