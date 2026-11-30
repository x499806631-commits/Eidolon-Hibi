// Pipecat SmallWebRTC real-time voice/video call client for the Android companion.
// Uses Bearer auth via `Headers` instances (required by SmallWebRTCTransport.flushIceCandidates)
// and filters China-blocked Google STUN servers on private LAN / Tailscale / EasyTier networks.

import { PipecatClient, TransportStartError } from "@pipecat-ai/client-js";
import { SmallWebRTCTransport } from "@pipecat-ai/small-webrtc-transport";

import { normalizeServerUrl, type ConnectionConfig } from "@/lib/connectionStore";
import {
  ApiError,
  authHeaders,
  parseJson,
  type ConversationEvent,
  type Photo,
  type TurnEvent,
} from "@/lib/mobileApi";
import { MicUnavailable, MobileMicrophone } from "@/lib/mobileMicrophone";
import {
  ensureAudioPermission,
  startNativeCallService,
  stopNativeCallService,
  type CallBridgeMode,
} from "@/lib/nativeCallBridge";
import type { Emotion, Nod } from "@/lib/standAnimations";

export const SPEAKING = [
  "bot-started-speaking",
  "bot-stopped-speaking",
  "user-started-speaking",
  "user-stopped-speaking",
] as const;

export type Speaking = { type: (typeof SPEAKING)[number] };

export type SegmentPlaying = { type: "segment-playing"; reply: number; segment: number };

export type SegmentEmotion = {
  type: "emotion";
  reply: number;
  segment: number;
  emotion: Emotion;
  nod: Nod["kind"] | null;
};

export type BackendEndReason =
  | "not_connected"
  | "dropped"
  | "duration_limit"
  | "turn_limit"
  | "own_key"
  | "she_hung_up"
  | "cooldown";

export type CallUserEvent = Extract<TurnEvent, { type: "user" }> & { reply: number };

export type CallPhotoEvent =
  | (Extract<TurnEvent, { type: "photo" }> & { reply: number })
  | { type: "photo"; reply: number; id: string; status: "ready" | "failed"; reason: string | null };

export type CallEvent =
  | Exclude<TurnEvent, { type: "user" | "photo" }>
  | CallUserEvent
  | CallPhotoEvent
  | SegmentPlaying
  | SegmentEmotion
  | Speaking
  | { type: "bath" }
  | {
      type: "ended";
      reason: BackendEndReason;
      message: string;
      counts: boolean;
      cooldown_until?: string | null;
      event?: ConversationEvent;
    };

export type CallSetup = {
  iceServers: RTCIceServer[];
  maxCallSeconds: number | null;
  callExempt?: boolean;
};

export type MobileCallOptions = {
  characterName: string;
  initialMode: CallBridgeMode;
  speakerOn?: boolean;
  textOnly: boolean;
  asmr: boolean;
};

export type MobileCallHandlers = {
  onMicOpen: () => void;
  onEvent: (event: CallEvent) => void;
  onHearing: (text: string) => void;
  onCharacterAudio: (track: MediaStreamTrack) => void;
  onDropped: () => void;
  onMicLost: () => void;
};

export type MobileCall = {
  maxSeconds: number | null;
  sendText: (text: string) => void;
  setTextOnly: (textOnly: boolean) => void;
  answered: () => void;
  setMicEnabled: (enabled: boolean) => void;
  hangUp: () => Promise<void>;
  leave: () => Promise<void>;
};

const HANG_UP_GRACE_MS = 150;

/** Whether `serverUrl` points at localhost, LAN, or a virtual LAN (Tailscale/EasyTier/Oray CGNAT). */
export function isPrivateNetworkHost(serverUrl: string): boolean {
  try {
    const host = new URL(normalizeServerUrl(serverUrl)).hostname.toLowerCase();
    if (host === "localhost" || host === "::1" || host.endsWith(".local")) return true;
    const parts = host.split(".").map((n) => Number(n));
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return false;
    }
    const [a, b] = parts;
    if (a === 127 || a === 10) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // RFC 6598 CGNAT (Tailscale / EasyTier)
    return false;
  } catch {
    return false;
  }
}

function isGoogleStunUrl(url: string): boolean {
  return /^stuns?:[^/]*\.google\.com(?:[:/]|$)/i.test(url.trim());
}

/**
 * Strips China-unreachable Google public STUN servers when connecting over LAN or virtual LAN
 * (Tailscale/EasyTier/Oray), keeping any custom TURN or non-Google STUN intact so ICE binds in <200ms.
 */
export function optimizeIceServers(
  servers: readonly RTCIceServer[],
  serverUrl: string,
): RTCIceServer[] {
  if (!isPrivateNetworkHost(serverUrl)) return [...servers];
  const filtered: RTCIceServer[] = [];
  for (const server of servers) {
    const urls = Array.isArray(server.urls) ? server.urls : [server.urls];
    const kept = urls.filter((u) => !isGoogleStunUrl(u));
    if (kept.length > 0) {
      filtered.push({ ...server, urls: kept.length === 1 ? kept[0] : kept });
    }
  }
  return filtered;
}

/**
 * Builds `webrtcRequestParams` for `SmallWebRTCTransport`:
 * `headers` MUST be a real `Headers` instance because `flushIceCandidates()` calls `headers.entries()`.
 */
export function buildOfferRequestParams(
  conn: ConnectionConfig,
  requestData: Record<string, unknown>,
): { endpoint: string; headers: Headers; requestData: Record<string, unknown> } {
  return {
    endpoint: `${normalizeServerUrl(conn.serverUrl)}/api/offer`,
    headers: authHeaders(conn.token),
    requestData,
  };
}

export async function getCallSetup(
  conn: ConnectionConfig,
  conversationId: string,
): Promise<CallSetup> {
  const url = `${normalizeServerUrl(conn.serverUrl)}/api/ice-servers?conversation=${encodeURIComponent(conversationId)}`;
  const res = await fetch(url, { headers: authHeaders(conn.token) });
  return parseJson<CallSetup>(res);
}

export async function startMobileCall(
  conn: ConnectionConfig,
  conversationId: string,
  options: MobileCallOptions,
  handlers: MobileCallHandlers,
): Promise<MobileCall> {
  const permitted = await ensureAudioPermission();
  if (!permitted) {
    throw new MicUnavailable("麦克风权限未开启，请先允许录音权限后再发起通话");
  }

  const setup = await getCallSetup(conn, conversationId);
  const iceServers = optimizeIceServers(setup.iceServers, conn.serverUrl);
  const microphone = await MobileMicrophone.open();
  microphone.onLost = handlers.onMicLost;
  handlers.onMicOpen();

  let hungUp = false;
  let client: PipecatClient | null = null;
  await startNativeCallService(options.characterName, options.initialMode, options.speakerOn);

  try {
    const transport = new SmallWebRTCTransport({
      iceServers,
      mediaManager: microphone as never,
    });
    client = new PipecatClient({
      transport,
      enableMic: true,
      enableCam: false,
      callbacks: {
        onServerMessage: (data) => handlers.onEvent(data as CallEvent),
        onBotStartedSpeaking: () => handlers.onEvent({ type: "bot-started-speaking" }),
        onBotStoppedSpeaking: () => handlers.onEvent({ type: "bot-stopped-speaking" }),
        onUserStartedSpeaking: () => handlers.onEvent({ type: "user-started-speaking" }),
        onUserStoppedSpeaking: () => handlers.onEvent({ type: "user-stopped-speaking" }),
        onUserTranscript: (data) => handlers.onHearing(data.final ? "" : data.text),
        onTrackStarted: (track, participant) => {
          if (!participant?.local && track.kind === "audio") {
            handlers.onCharacterAudio(track);
          }
        },
        onDisconnected: () => {
          if (!hungUp) {
            void stopNativeCallService();
            handlers.onDropped();
          }
        },
      },
    });

    const requestData: Record<string, unknown> = {
      conversation_id: conversationId,
      muted: options.textOnly,
      quality: "standard",
      ...(options.asmr ? { asmr: true } : {}),
    };

    await client.connect({
      webrtcRequestParams: buildOfferRequestParams(conn, requestData),
    });
  } catch (e) {
    hungUp = true;
    await client?.disconnect().catch(() => {});
    await microphone.disconnect().catch(() => {});
    await stopNativeCallService();
    throw await explainCallError(e);
  }

  const connected = client;
  const finish = async (notifyServer: boolean) => {
    hungUp = true;
    try {
      if (notifyServer) {
        connected.sendClientMessage("hang-up", {});
        await new Promise((resolve) => setTimeout(resolve, HANG_UP_GRACE_MS));
      }
    } catch {
      // Peer already closed
    } finally {
      await connected.disconnect().catch(() => {});
      await stopNativeCallService();
    }
  };

  return {
    maxSeconds: setup.maxCallSeconds,
    sendText: (text) => connected.sendClientMessage("user-text", { text }),
    setTextOnly: (textOnly) => connected.sendClientMessage("mute", { muted: textOnly }),
    answered: () => connected.sendClientMessage("answered", {}),
    setMicEnabled: (enabled) => microphone.enableMic(enabled),
    hangUp: () => finish(true),
    leave: () => finish(false),
  };
}

async function explainCallError(e: unknown): Promise<Error> {
  if (e instanceof MicUnavailable || e instanceof ApiError) return e;
  if (e instanceof TransportStartError && e.cause instanceof Response) {
    try {
      await parseJson(e.cause);
    } catch (reason) {
      if (reason instanceof ApiError) return reason;
    }
  }
  return new Error("暂时无法接通语音，请确认电脑端已配置语音服务且网络连通。");
}

export type CallPhotoRef = Photo;
