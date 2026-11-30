export type ThemePreference = "system" | "light" | "dark";
export type AvatarSet = "default" | "scsp";

export type PairedUser = {
  id: string;
  name: string;
};

export type ConnectionConfig = {
  serverUrl: string;
  token: string;
  deviceId: string;
  user: PairedUser;
};

export type MobilePreferences = {
  theme: ThemePreference;
  avatarSet: AvatarSet;
  webByCharacter: Record<string, boolean>;
  reachOutNotify: boolean;
};

export type ParsedPairPayload = {
  serverUrl: string;
  code: string;
};

const CONNECTION_KEY = "eidolon.mobile.connection.v1";
const PREFS_KEY = "eidolon.mobile.prefs.v1";

const DEFAULT_PREFS: MobilePreferences = {
  theme: "system",
  avatarSet: "default",
  webByCharacter: {},
  reachOutNotify: true,
};

export function normalizeServerUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed || /\s/.test(trimmed)) return "";
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) return trimmed;
  return `http://${trimmed}`;
}

export function isValidServerUrl(raw: string): boolean {
  const normalized = normalizeServerUrl(raw);
  if (!normalized) return false;
  try {
    const u = new URL(normalized);
    return (u.protocol === "http:" || u.protocol === "https:") && Boolean(u.hostname);
  } catch {
    return false;
  }
}

export function normalizePairCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 12);
}

/**
 * Parses a QR code scanned from the PC pairing dialog.
 * Supports JSON `{"v":1,"server":"http://...","code":"A7K9M2"}` and URI
 * `eidolon://pair?server=...&code=...`.
 */
export function parsePairPayload(raw: string): ParsedPairPayload | null {
  const text = raw.trim();
  if (!text) return null;

  if (text.startsWith("{")) {
    try {
      const obj = JSON.parse(text) as Record<string, unknown>;
      const server = typeof obj.server === "string" ? normalizeServerUrl(obj.server) : "";
      const code = typeof obj.code === "string" ? normalizePairCode(obj.code) : "";
      if (isValidServerUrl(server) && code.length >= 4) {
        return { serverUrl: server, code };
      }
      return null;
    } catch {
      return null;
    }
  }

  try {
    const parsed = new URL(text);
    const serverParam = parsed.searchParams.get("server") ?? "";
    const codeParam = parsed.searchParams.get("code") ?? "";
    const server = normalizeServerUrl(serverParam);
    const code = normalizePairCode(codeParam);
    if (isValidServerUrl(server) && code.length >= 4) {
      return { serverUrl: server, code };
    }
  } catch {
    // Not a URL
  }
  return null;
}

export function loadConnection(): ConnectionConfig | null {
  if (typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(CONNECTION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ConnectionConfig>;
    if (
      typeof parsed.serverUrl === "string" &&
      isValidServerUrl(parsed.serverUrl) &&
      typeof parsed.token === "string" &&
      parsed.token.length > 0 &&
      typeof parsed.deviceId === "string" &&
      parsed.user &&
      typeof parsed.user.id === "string" &&
      typeof parsed.user.name === "string"
    ) {
      return {
        serverUrl: normalizeServerUrl(parsed.serverUrl),
        token: parsed.token,
        deviceId: parsed.deviceId,
        user: { id: parsed.user.id, name: parsed.user.name },
      };
    }
  } catch {
    // Corrupted storage falls back to unpaired
  }
  return null;
}

export function saveConnection(conn: ConnectionConfig): void {
  if (typeof localStorage === "undefined") return;
  localStorage.setItem(
    CONNECTION_KEY,
    JSON.stringify({ ...conn, serverUrl: normalizeServerUrl(conn.serverUrl) }),
  );
}

export function clearConnection(): void {
  if (typeof localStorage === "undefined") return;
  localStorage.removeItem(CONNECTION_KEY);
}

export function loadPreferences(): MobilePreferences {
  if (typeof localStorage === "undefined") return DEFAULT_PREFS;
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<MobilePreferences>;
    return {
      theme: parsed.theme === "light" || parsed.theme === "dark" ? parsed.theme : "system",
      avatarSet: parsed.avatarSet === "scsp" ? "scsp" : "default",
      webByCharacter:
        parsed.webByCharacter && typeof parsed.webByCharacter === "object"
          ? parsed.webByCharacter
          : {},
      reachOutNotify: typeof parsed.reachOutNotify === "boolean" ? parsed.reachOutNotify : true,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function savePreferences(prefs: MobilePreferences): void {
  if (typeof localStorage === "undefined") return;
  localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
}

export function defaultDeviceName(): string {
  if (typeof navigator === "undefined") return "Android 手机";
  const ua = navigator.userAgent;
  const androidModel = /Android[^;]*;\s*([^;)]+?)\s*(?:Build\/|\))/i.exec(ua);
  if (androidModel?.[1]) {
    const cleaned = androidModel[1].trim();
    if (cleaned && cleaned.toLowerCase() !== "k") return cleaned;
  }
  return "Android 手机";
}
