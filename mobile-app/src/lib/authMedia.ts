// Authenticated media loader for protected endpoints (/api/photos/{id}/image and /api/voice/{key})
// that require `Authorization: Bearer` headers and therefore cannot use bare <img src>/<audio src>.

import { normalizeServerUrl, type ConnectionConfig } from "@/lib/connectionStore";
import { authHeaders } from "@/lib/mobileApi";

const MAX_CACHE_ENTRIES = 28;
const blobUrlCache = new Map<string, string>();
const inflight = new Map<string, Promise<string>>();

function cacheKey(conn: ConnectionConfig, path: string): string {
  return `${normalizeServerUrl(conn.serverUrl)}|${path}`;
}

export async function fetchAuthBlobUrl(conn: ConnectionConfig, path: string): Promise<string> {
  const key = cacheKey(conn, path);
  const cached = blobUrlCache.get(key);
  if (cached) {
    // Refresh LRU order
    blobUrlCache.delete(key);
    blobUrlCache.set(key, cached);
    return cached;
  }

  const pending = inflight.get(key);
  if (pending) return pending;

  const task = (async () => {
    const url = `${normalizeServerUrl(conn.serverUrl)}${path}`;
    const res = await fetch(url, { headers: authHeaders(conn.token) });
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      throw new Error(typeof body?.detail === "string" ? body.detail : `加载失败（${res.status}）`);
    }
    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    blobUrlCache.set(key, objectUrl);
    if (blobUrlCache.size > MAX_CACHE_ENTRIES) {
      const oldestKey = blobUrlCache.keys().next().value;
      if (oldestKey) {
        const oldestUrl = blobUrlCache.get(oldestKey);
        blobUrlCache.delete(oldestKey);
        if (oldestUrl) URL.revokeObjectURL(oldestUrl);
      }
    }
    return objectUrl;
  })();

  inflight.set(key, task);
  try {
    return await task;
  } finally {
    inflight.delete(key);
  }
}

export function clearAuthMediaCache(): void {
  for (const url of blobUrlCache.values()) {
    URL.revokeObjectURL(url);
  }
  blobUrlCache.clear();
  inflight.clear();
}

export type ReadAloudState = {
  playingKey: string | null;
  loadingKey: string | null;
  failedKey: string | null;
};

type Listener = (state: ReadAloudState) => void;

class ReadAloudPlayer {
  private audio: HTMLAudioElement | null = null;
  private state: ReadAloudState = { playingKey: null, loadingKey: null, failedKey: null };
  private listeners = new Set<Listener>();
  private generation = 0;

  getState(): ReadAloudState {
    return this.state;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(next: ReadAloudState): void {
    this.state = next;
    for (const fn of this.listeners) fn(next);
  }

  stop(): void {
    this.generation += 1;
    if (this.audio) {
      this.audio.pause();
      this.audio = null;
    }
    if (this.state.playingKey || this.state.loadingKey) {
      this.emit({ playingKey: null, loadingKey: null, failedKey: null });
    }
  }

  async toggle(conn: ConnectionConfig, key: string): Promise<void> {
    if (this.state.playingKey === key || this.state.loadingKey === key) {
      this.stop();
      return;
    }
    this.stop();
    const gen = ++this.generation;
    this.emit({ playingKey: null, loadingKey: key, failedKey: null });
    try {
      const blobUrl = await fetchAuthBlobUrl(conn, `/api/voice/${encodeURIComponent(key)}`);
      if (gen !== this.generation) return;
      const audio = new Audio(blobUrl);
      this.audio = audio;
      audio.addEventListener("ended", () => {
        if (gen !== this.generation) return;
        this.audio = null;
        this.emit({ playingKey: null, loadingKey: null, failedKey: null });
      });
      audio.addEventListener("error", () => {
        if (gen !== this.generation) return;
        this.audio = null;
        this.emit({ playingKey: null, loadingKey: null, failedKey: key });
      });
      this.emit({ playingKey: key, loadingKey: null, failedKey: null });
      await audio.play();
    } catch {
      if (gen !== this.generation) return;
      this.audio = null;
      this.emit({ playingKey: null, loadingKey: null, failedKey: key });
    }
  }
}

export const readAloudPlayer = new ReadAloudPlayer();
