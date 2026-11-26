import { normalizeServerUrl, type ConnectionConfig } from "@/lib/connectionStore";

export type Tier = "cold" | "distant" | "trust" | "close" | "intimate";

export type AffinityStatus = {
  tier: Tier;
  cooldown_until: string | null;
};

export type AffinityChange = {
  up: boolean;
  tier_changed: boolean;
  tier: Tier;
  cooldown: boolean;
  thawed: boolean;
};

export type Outfit = { id: string; url: string };

export type Stand = {
  default_outfit: Outfit;
  outfits_url: string;
};

export type Character = {
  id: string;
  name: string;
  intro: string;
  avatar_url: string | null;
  scsp_avatar_url: string | null;
  color: string;
  background_url: string | null;
  stand: Stand | null;
  idol_id: number | null;
  name_zh: string | null;
  name_kana: string | null;
  name_romaji: string | null;
  unit: string | null;
  unit_reading: string | null;
  unit_order: number | null;
};

export type Segment = { ja: string; zh: string };

export type PhotoStatus = { status: "pending" | "ready" | "failed"; reason: string | null };
export type Photo = PhotoStatus & { id: string };

export type EventKind = "hung_up" | "gift" | "ended" | "missed_call" | "keepsake" | "outing" | "ticket";

export type OutingCard = {
  outing_id: number;
  spot: string | null;
  what: string;
  day: string;
  recap: string;
  started_at: string;
  photos: number;
  kind?: "date" | "encounter";
};

export type Message = {
  id: number;
  role: "user" | "character";
  text: string | null;
  ja: string | null;
  zh: string | null;
  segments: Segment[];
  created_at: string;
  affinity: AffinityChange | null;
  photo?: Photo;
  appealed?: boolean;
};

export type ConversationEvent = {
  type: "event";
  id: number;
  kind: EventKind;
  created_at: string;
  affinity: AffinityChange | null;
  gift_id?: string;
  gift_name?: string;
  keepsake_id?: number;
  outing?: OutingCard;
};

export type ReachOut = {
  type: "reach_out";
  id: number;
  ja: string;
  zh: string;
  segments: Segment[];
  created_at: string;
  photo?: Photo;
};

export type Recorded = Message | ConversationEvent | ReachOut;

export type LastMessage =
  | (Pick<Message, "role" | "text" | "ja" | "zh" | "created_at"> & { photo?: true; reach_out?: true })
  | Pick<ConversationEvent, "type" | "kind" | "created_at" | "gift_name">
  | null;

export type LatestConversation = {
  character_id: string;
  conversation_id: string;
  created_at: string;
  last_message: LastMessage;
  unseen_reach_out: boolean;
};

export type Conversation = {
  id: string;
  character_id: string;
  created_at: string;
};

export type TurnEvent =
  | { type: "user"; text: string }
  | { type: "photo"; id: string; status: "pending" }
  | { type: "delta"; segment: number; lang: "ja" | "zh"; text: string }
  | { type: "photos-used-up"; retry_at: string }
  | {
      type: "done";
      message: Message;
      affinity: AffinityStatus | null;
      ended?: ConversationEvent | null;
    }
  | { type: "error"; message: string };

export type MobilePing = {
  ok: boolean;
  user_id: string;
  name: string;
  read_aloud: boolean;
  web_search: boolean;
  stand_configured: boolean;
};

export type RedeemResult = {
  token: string;
  device_id: string;
  user: { id: string; name: string };
};

export class ApiError extends Error {
  readonly cooldownUntil: string | null;
  readonly retryAt: string | null;
  readonly code: string | null;

  constructor(
    message: string,
    readonly status: number,
    opts: { cooldownUntil?: string | null; retryAt?: string | null; code?: string | null } = {},
  ) {
    super(message);
    this.cooldownUntil = opts.cooldownUntil ?? null;
    this.retryAt = opts.retryAt ?? null;
    this.code = opts.code ?? null;
  }

  get unauthorized(): boolean {
    return this.status === 401;
  }

  get overLimit(): boolean {
    return this.status === 429;
  }

  get isCoolingDown(): boolean {
    return this.status === 409 && this.cooldownUntil !== null;
  }
}

export function detectTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai";
  } catch {
    return "Asia/Shanghai";
  }
}

/**
 * Rewrites PC-local stand asset URLs (`http://localhost:8765/...` or `/stand/...`) to the
 * single-port proxy `${serverUrl}/stand/...` so mobile companions only need port 3000.
 */
export function rewriteStandUrl(rawUrl: string, serverUrl: string): string {
  const base = normalizeServerUrl(serverUrl);
  if (!rawUrl) return rawUrl;
  if (rawUrl.startsWith("/stand/")) return `${base}${rawUrl}`;
  try {
    const parsed = new URL(rawUrl);
    if (
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1" || parsed.hostname === "::1") &&
      (parsed.port === "8765" || parsed.pathname.startsWith("/spine/") || parsed.pathname.startsWith("/outfits/") || parsed.pathname.startsWith("/thumbnails/"))
    ) {
      return `${base}/stand${parsed.pathname}${parsed.search}`;
    }
    return rawUrl;
  } catch {
    return rawUrl;
  }
}

/** Resolves relative `/api/...` asset paths (such as public character avatars) against `serverUrl`. */
export function resolveServerPath(pathOrUrl: string | null, serverUrl: string): string | null {
  if (!pathOrUrl) return null;
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  const base = normalizeServerUrl(serverUrl);
  return `${base}${pathOrUrl.startsWith("/") ? "" : "/"}${pathOrUrl}`;
}

export function authHeaders(token: string, extra?: HeadersInit): Headers {
  const headers = new Headers(extra);
  headers.set("Authorization", `Bearer ${token}`);
  headers.set("X-Timezone", detectTimezone());
  return headers;
}

function describeDetail(detail: unknown): string | undefined {
  if (typeof detail === "string") return detail;
  const first = Array.isArray(detail) ? detail[0]?.msg : undefined;
  return typeof first === "string" ? first.replace(/^Value error, /, "") : undefined;
}

function formatOverLimit(reason: string, retryAt: unknown): string {
  if (retryAt === null) return `${reason}。`;
  const exact = typeof retryAt === "string" ? Date.parse(retryAt) : Number.NaN;
  if (Number.isNaN(exact)) return `${reason}，请稍后再试。`;
  const at = new Date(Math.ceil(exact / 60_000) * 60_000);
  const time = at.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
  return `${reason}，${time} 后可继续。`;
}

export async function parseJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    let message = describeDetail(body?.detail) ?? `请求失败（${res.status}）`;
    if (res.status === 429) message = formatOverLimit(message, body?.retry_at);
    const cooldownUntil =
      res.status === 409 && typeof body?.cooldown_until === "string" ? body.cooldown_until : null;
    const retryAt = res.status === 429 && typeof body?.retry_at === "string" ? body.retry_at : null;
    const code = typeof body?.code === "string" ? body.code : null;
    throw new ApiError(message, res.status, { cooldownUntil, retryAt, code });
  }
  return res.json() as Promise<T>;
}

async function mobileFetch(conn: ConnectionConfig, path: string, init: RequestInit = {}): Promise<Response> {
  const url = `${normalizeServerUrl(conn.serverUrl)}${path}`;
  return fetch(url, {
    ...init,
    headers: authHeaders(conn.token, init.headers),
  });
}

export async function redeemPair(
  serverUrl: string,
  code: string,
  deviceName: string,
): Promise<RedeemResult> {
  const url = `${normalizeServerUrl(serverUrl)}/api/mobile/pair/redeem`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Timezone": detectTimezone(),
    },
    body: JSON.stringify({ code, device_name: deviceName }),
  });
  return parseJson<RedeemResult>(res);
}

export async function mobilePing(conn: ConnectionConfig, signal?: AbortSignal): Promise<MobilePing> {
  return parseJson<MobilePing>(await mobileFetch(conn, "/api/mobile/ping", { signal }));
}

export async function mobileLogout(conn: ConnectionConfig): Promise<void> {
  try {
    await mobileFetch(conn, "/api/mobile/logout", { method: "POST" });
  } catch {
    // Even if PC is offline, local unbind still proceeds cleanly.
  }
}

export async function getCharacters(conn: ConnectionConfig): Promise<Character[]> {
  const list = await parseJson<Character[]>(await mobileFetch(conn, "/api/characters"));
  return list.map((c) => ({
    ...c,
    avatar_url: resolveServerPath(c.avatar_url, conn.serverUrl),
    scsp_avatar_url: resolveServerPath(c.scsp_avatar_url, conn.serverUrl),
    background_url: resolveServerPath(c.background_url, conn.serverUrl),
    stand: c.stand
      ? {
          default_outfit: {
            ...c.stand.default_outfit,
            url: rewriteStandUrl(c.stand.default_outfit.url, conn.serverUrl),
          },
          outfits_url: rewriteStandUrl(c.stand.outfits_url, conn.serverUrl),
        }
      : null,
  }));
}

export async function getLatestConversations(conn: ConnectionConfig): Promise<LatestConversation[]> {
  return parseJson<LatestConversation[]>(await mobileFetch(conn, "/api/conversations/latest"));
}

export async function createConversation(
  conn: ConnectionConfig,
  characterId: string,
): Promise<Conversation> {
  return parseJson<Conversation>(
    await mobileFetch(conn, "/api/conversations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ character_id: characterId }),
    }),
  );
}

export async function listMessages(
  conn: ConnectionConfig,
  conversationId: string,
): Promise<Recorded[]> {
  return parseJson<Recorded[]>(
    await mobileFetch(conn, `/api/conversations/${encodeURIComponent(conversationId)}/messages`),
  );
}

export async function getAffinity(
  conn: ConnectionConfig,
  characterId: string,
): Promise<AffinityStatus | null> {
  return parseJson<AffinityStatus | null>(
    await mobileFetch(conn, `/api/characters/${encodeURIComponent(characterId)}/affinity`),
  );
}

export async function getPhotoStatus(conn: ConnectionConfig, photoId: string): Promise<PhotoStatus> {
  return parseJson<PhotoStatus>(
    await mobileFetch(conn, `/api/photos/${encodeURIComponent(photoId)}`),
  );
}

export async function checkStandReachable(sampleUrl: string): Promise<boolean> {
  try {
    const res = await fetch(sampleUrl, { method: "HEAD", cache: "no-store" });
    return res.ok;
  } catch {
    return false;
  }
}

export async function* sendTurn(
  conn: ConnectionConfig,
  conversationId: string,
  text: string,
  web = false,
  signal?: AbortSignal,
): AsyncGenerator<TurnEvent> {
  const res = await mobileFetch(
    conn,
    `/api/conversations/${encodeURIComponent(conversationId)}/turns`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, web }),
      signal,
    },
  );
  if (!res.ok || !res.body) {
    await parseJson(res);
    return;
  }

  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += value;
      let boundary: number;
      while ((boundary = buffer.indexOf("\n\n")) >= 0) {
        const frame = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        const data = frame
          .split(/\r?\n/)
          .filter((line) => line.startsWith("data: "))
          .map((line) => line.slice(6))
          .join("\n");
        if (data) yield JSON.parse(data) as TurnEvent;
      }
    }
  } finally {
    reader.releaseLock();
  }
}
