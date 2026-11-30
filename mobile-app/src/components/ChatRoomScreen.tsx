import {
  ArrowUp,
  ChevronLeft,
  Globe,
  Heart,
  Hourglass,
  Loader2,
  Moon,
  Phone,
  Square,
  Video,
  Volume2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";

import { IdolAvatar } from "@/components/IdolAvatar";
import { fetchAuthBlobUrl, readAloudPlayer, type ReadAloudState } from "@/lib/authMedia";
import type { AvatarSet, ConnectionConfig } from "@/lib/connectionStore";
import {
  conversationLog,
  emptyLog,
  pendingPhotos,
  readableKey,
  type Entry,
} from "@/lib/conversationLog";
import { herVars } from "@/lib/herVars";
import {
  ApiError,
  createConversation,
  getAffinity,
  getPhotoStatus,
  listMessages,
  sendTurn,
  type AffinityStatus,
  type Character,
  type Photo,
  type Tier,
} from "@/lib/mobileApi";
import { formatChatTime, formatCooldownUntil, shouldShowDivider } from "@/lib/timestamp";

export type CallMode = "voice" | "video";

type Props = {
  conn: ConnectionConfig;
  character: Character;
  initialConversationId: string | null;
  avatarSet: AvatarSet;
  isDark: boolean;
  readAloudEnabled: boolean;
  webSearchEnabled: boolean;
  webToggleOn: boolean;
  onToggleWeb: (on: boolean) => void;
  onConversationReady: (characterId: string, conversationId: string) => void;
  onActivity: () => void;
  onUnauthorized: () => void;
  onBack: () => void;
  onOpenLightbox: (blobUrl: string) => void;
  /** Stage 3 hook: launches either voice-only or Spine video call for this conversation. */
  onStartCall: (mode: CallMode, conversationId: string, asmr: boolean) => void;
};

const TIER_LABELS: Record<Tier, string> = {
  cold: "冷淡",
  distant: "疏远",
  trust: "信任",
  close: "亲近",
  intimate: "亲密",
};

function eventSummary(entry: Extract<Entry, { kind: "event" }>): { text: string; pcHint?: string } {
  switch (entry.event) {
    case "gift":
      return { text: entry.gift ? `送出了礼物「${entry.gift}」` : "送出了一件礼物" };
    case "missed_call":
      return { text: "她刚才没接到电话" };
    case "hung_up":
      return { text: "她挂断了电话" };
    case "keepsake":
      return { text: "她送来了一件纪念品", pcHint: "纪念品柜请在电脑端查看" };
    case "ticket":
      return { text: "使用了一张体验券" };
    case "outing":
      return {
        text: entry.outing
          ? `${entry.outing.kind === "encounter" ? "偶遇" : "约会"}记录：${entry.outing.what}`
          : "完成了一次外出",
        pcHint: "完整约会照片与回顾请在电脑端查看",
      };
    case "ended":
      return { text: "她结束了这段对话", pcHint: "点击底部「开启新对话」即可继续聊天" };
  }
}

function AuthPhotoCard({
  conn,
  photo,
  onOpenFull,
}: {
  conn: ConnectionConfig;
  photo: Photo;
  onOpenFull: (blobUrl: string) => void;
}) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (photo.status !== "ready") return;
    let alive = true;
    setFailed(false);
    fetchAuthBlobUrl(conn, `/api/photos/${encodeURIComponent(photo.id)}/image`)
      .then((url) => {
        if (alive) setBlobUrl(url);
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [conn, photo.id, photo.status]);

  if (photo.status === "pending") {
    return (
      <div className="mt-2 flex items-center gap-2 rounded-2xl bg-muted px-3 py-2 text-xs text-muted-foreground">
        <Loader2 className="size-3.5 animate-spin" />
        <span>她正在发来照片…</span>
      </div>
    );
  }
  if (photo.status === "failed" || failed) {
    return (
      <div className="mt-2 rounded-2xl bg-muted px-3 py-2 text-xs text-muted-foreground">
        {photo.reason || "照片没能加载出来"}
      </div>
    );
  }
  if (!blobUrl) {
    return <div className="mt-2 h-44 w-32 animate-pulse rounded-2xl bg-muted" />;
  }
  return (
    <button
      type="button"
      onClick={() => onOpenFull(blobUrl)}
      className="mt-2 block overflow-hidden rounded-2xl border border-border/50 shadow-xs"
    >
      <img src={blobUrl} alt="她发来的照片" className="max-h-64 w-auto object-cover" />
    </button>
  );
}

export function ChatRoomScreen({
  conn,
  character,
  initialConversationId,
  avatarSet,
  isDark,
  readAloudEnabled,
  webSearchEnabled,
  webToggleOn,
  onToggleWeb,
  onConversationReady,
  onActivity,
  onUnauthorized,
  onBack,
  onOpenLightbox,
  onStartCall,
}: Props) {
  const [conversationId, setConversationId] = useState<string | null>(initialConversationId);
  const [log, dispatch] = useReducer(conversationLog, emptyLog);
  const [affinity, setAffinity] = useState<AffinityStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [startingFresh, setStartingFresh] = useState(false);
  const [asmrCall, setAsmrCall] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [readState, setReadState] = useState<ReadAloudState>(() => readAloudPlayer.getState());

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const onActivityRef = useRef(onActivity);
  const onUnauthorizedRef = useRef(onUnauthorized);
  onActivityRef.current = onActivity;
  onUnauthorizedRef.current = onUnauthorized;

  const avatar =
    avatarSet === "scsp" && character.scsp_avatar_url
      ? character.scsp_avatar_url
      : character.avatar_url;

  useEffect(() => {
    return readAloudPlayer.subscribe(setReadState);
  }, []);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      readAloudPlayer.stop();
    };
  }, []);

  // Load current conversation record and affinity
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    setConversationId(initialConversationId);

    (async () => {
      try {
        const [aff, msgs] = await Promise.all([
          getAffinity(conn, character.id).catch(() => null),
          initialConversationId ? listMessages(conn, initialConversationId) : Promise.resolve([]),
        ]);
        if (!alive) return;
        setAffinity(aff);
        dispatch({ type: "loaded", messages: msgs });
        if (initialConversationId) onActivityRef.current();
      } catch (e) {
        if (!alive) return;
        if (e instanceof ApiError && e.unauthorized) {
          onUnauthorizedRef.current();
          return;
        }
        setError(e instanceof ApiError ? e.message : "加载聊天记录失败，请检查网络连接。");
      } finally {
        if (alive) setLoading(false);
      }
    })();

    return () => {
      alive = false;
    };
  }, [conn, character.id, initialConversationId]);

  // Poll pending photos until settled
  const pendingIds = pendingPhotos(log);
  const pendingKey = pendingIds.join(",");
  useEffect(() => {
    if (!pendingKey) return;
    let alive = true;
    const ids = pendingKey.split(",");
    const timer = setInterval(() => {
      for (const id of ids) {
        getPhotoStatus(conn, id)
          .then((status) => {
            if (alive && status.status !== "pending") {
              dispatch({ type: "photo-status", id, status });
            }
          })
          .catch(() => {});
      }
    }, 2500);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [conn, pendingKey]);

  // Keep viewport anchored near bottom as messages arrive
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [log.entries.length, log.turn?.replyKey, loading]);

  const ensureConversation = useCallback(async (): Promise<string> => {
    if (conversationId) return conversationId;
    const created = await createConversation(conn, character.id);
    setConversationId(created.id);
    onConversationReady(character.id, created.id);
    return created.id;
  }, [character.id, conn, conversationId, onConversationReady]);

  async function handleSend() {
    const text = draft.trim();
    if (!text || sending) return;
    setError(null);
    setSending(true);
    setDraft("");

    const controller = new AbortController();
    abortRef.current = controller;
    dispatch({ type: "submitted", text, at: new Date().toISOString() });

    let gotDone = false;
    try {
      const cid = await ensureConversation();
      for await (const event of sendTurn(
        conn,
        cid,
        text,
        webSearchEnabled && webToggleOn,
        controller.signal,
      )) {
        if (event.type === "user") {
          dispatch({ ...event, at: new Date().toISOString() });
        } else if (event.type === "done") {
          gotDone = true;
          dispatch(event);
          if (event.affinity !== undefined) setAffinity(event.affinity);
          onActivity();
        } else if (event.type === "error") {
          dispatch(event);
          setError(event.message);
        } else {
          dispatch(event);
        }
      }
      if (!gotDone && !controller.signal.aborted) {
        dispatch({ type: "interrupted" });
        setError("连接中途断开了，刚才的消息没有发出。");
        setDraft(text);
      }
    } catch (e) {
      if (controller.signal.aborted) return;
      dispatch({ type: "interrupted" });
      setDraft(text);
      if (e instanceof ApiError) {
        if (e.unauthorized) {
          onUnauthorized();
          return;
        }
        if (e.isCoolingDown && e.cooldownUntil) {
          setAffinity((prev) => ({ tier: prev?.tier ?? "cold", cooldown_until: e.cooldownUntil }));
          setError(`${e.message}（送礼化解冷却请回到电脑端进行）`);
        } else {
          setError(e.message);
        }
      } else {
        setError("发送失败，请检查电脑是否在线。");
      }
    } finally {
      abortRef.current = null;
      setSending(false);
    }
  }

  async function handleCallPress(mode: CallMode) {
    if (sending) return;
    setError(null);
    try {
      const cid = await ensureConversation();
      onStartCall(mode, cid, asmrCall);
    } catch (e) {
      if (e instanceof ApiError && e.unauthorized) {
        onUnauthorized();
        return;
      }
      setError(e instanceof ApiError ? e.message : "暂时无法发起通话，请检查网络。");
    }
  }

  async function handleStartNewConversation() {
    if (startingFresh) return;
    setStartingFresh(true);
    setError(null);
    try {
      const created = await createConversation(conn, character.id);
      setConversationId(created.id);
      dispatch({ type: "loaded", messages: [] });
      onConversationReady(character.id, created.id);
      onActivity();
    } catch (e) {
      if (e instanceof ApiError && e.unauthorized) {
        onUnauthorized();
        return;
      }
      setError(e instanceof ApiError ? e.message : "无法开启新对话，请稍后再试。");
    } finally {
      setStartingFresh(false);
    }
  }

  const isEnded = log.entries.some((e) => e.kind === "event" && e.event === "ended");
  const isCooling = affinity?.cooldown_until !== null && affinity?.cooldown_until !== undefined;
  const hasStand = Boolean(character.stand);

  return (
    <div
      style={herVars(character.color, isDark)}
      className="flex h-full flex-col bg-her-wall text-foreground"
    >
      <header className="safe-top shrink-0 border-b border-border/70 bg-background/90 backdrop-blur">
        <div className="flex h-14 items-center justify-between gap-2 px-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <button
              type="button"
              onClick={onBack}
              aria-label="返回消息列表"
              className="flex size-10 shrink-0 items-center justify-center rounded-full text-foreground active:bg-muted"
            >
              <ChevronLeft className="size-6" />
            </button>
            <IdolAvatar
              name={character.name}
              src={avatar}
              color={character.color}
              size="lg"
              isDark={isDark}
            />
            <div className="min-w-0 pl-1">
              <h2 className="truncate text-[16px] font-semibold leading-tight text-foreground">
                {character.name}
              </h2>
              {affinity && (
                <div className="mt-0.5 flex items-center gap-1 text-[11px] text-muted-foreground">
                  {affinity.cooldown_until ? (
                    <>
                      <Hourglass className="size-3 text-destructive" />
                      <span className="text-destructive">
                        冷却至 {formatCooldownUntil(affinity.cooldown_until)}
                      </span>
                    </>
                  ) : (
                    <>
                      <Heart className="size-3" style={{ color: "var(--her-mark)" }} />
                      <span>{TIER_LABELS[affinity.tier]}</span>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-0.5 pr-1">
            <button
              type="button"
              onClick={() => setAsmrCall((v) => !v)}
              disabled={isEnded}
              aria-pressed={asmrCall}
              aria-label="ASMR 轻声通话开关"
              title={asmrCall ? "已开启 ASMR 轻声通话" : "点击开启 ASMR 轻声通话"}
              className={`flex size-9 items-center justify-center rounded-full transition-colors disabled:opacity-35 ${
                asmrCall
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground active:bg-muted"
              }`}
            >
              <Moon className="size-4" />
            </button>
            <button
              type="button"
              onClick={() => void handleCallPress("voice")}
              disabled={isEnded}
              aria-label="语音通话"
              title="语音通话"
              className="flex size-10 items-center justify-center rounded-full text-foreground active:bg-muted disabled:opacity-35"
            >
              <Phone className="size-5" />
            </button>
            <button
              type="button"
              onClick={() => void handleCallPress("video")}
              disabled={isEnded || !hasStand}
              aria-label={hasStand ? "视频通话（动态立绘）" : "该角色暂未配置立绘"}
              title={hasStand ? "视频通话（动态立绘）" : "该角色暂未配置立绘"}
              className="flex size-10 items-center justify-center rounded-full text-foreground active:bg-muted disabled:opacity-35"
            >
              <Video className="size-5" />
            </button>
          </div>
        </div>
      </header>

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-3.5 py-4">
        {loading ? (
          <div className="flex h-40 items-center justify-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            <span>正在读取对话记录…</span>
          </div>
        ) : log.entries.length === 0 ? (
          <div className="flex h-40 flex-col items-center justify-center gap-2 text-center">
            <p className="text-sm text-muted-foreground">还没有和 {character.name} 聊过天</p>
            <p className="text-xs text-muted-foreground/80">发一条消息，或点右上角电话按钮连麦吧</p>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {log.entries.map((entry, idx) => {
              const prevAt = idx > 0 ? log.entries[idx - 1]?.at ?? null : null;
              const divider = shouldShowDivider(prevAt, entry.at);

              return (
                <div key={entry.key} className="flex flex-col gap-2">
                  {divider && (
                    <div className="my-1 flex justify-center">
                      <span className="rounded-full bg-background/70 px-2.5 py-0.5 text-[11px] text-muted-foreground">
                        {formatChatTime(entry.at)}
                      </span>
                    </div>
                  )}

                  {entry.kind === "event" ? (
                    (() => {
                      const info = eventSummary(entry);
                      return (
                        <div className="mx-auto my-1 flex max-w-[85%] flex-col items-center gap-0.5 rounded-2xl bg-background/75 px-3.5 py-2 text-center text-xs text-muted-foreground">
                          <span>{info.text}</span>
                          {info.pcHint && (
                            <span className="text-[11px] text-muted-foreground/80">{info.pcHint}</span>
                          )}
                        </div>
                      );
                    })()
                  ) : entry.kind === "user" ? (
                    <div className="flex justify-end">
                      <div className="max-w-[78%] rounded-[22px] rounded-tr-md bg-producer-ink px-4 py-2.5 text-[15px] leading-relaxed whitespace-pre-wrap text-on-producer-ink shadow-xs">
                        {entry.text}
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-start gap-2.5">
                      <IdolAvatar
                        name={character.name}
                        src={avatar}
                        color={character.color}
                        size="sm"
                        isDark={isDark}
                      />
                      <div className="min-w-0 max-w-[78%]">
                        <div className="rounded-[22px] rounded-tl-md bg-bubble-her px-4 py-2.5 text-foreground shadow-xs">
                          {entry.segments.length === 0 && entry.pending ? (
                            <div className="flex items-center gap-1.5 py-1 text-muted-foreground">
                              <span className="size-1.5 animate-bounce rounded-full bg-current [animation-delay:-0.2s]" />
                              <span className="size-1.5 animate-bounce rounded-full bg-current [animation-delay:-0.1s]" />
                              <span className="size-1.5 animate-bounce rounded-full bg-current" />
                            </div>
                          ) : (
                            <div className="flex flex-col gap-2">
                              {entry.segments.map((seg, segIdx) => (
                                <div key={segIdx} className="flex flex-col gap-0.5">
                                  {seg.ja && (
                                    <p
                                      className="text-[16px] leading-snug whitespace-pre-wrap"
                                      style={{ fontFamily: "var(--font-japanese)" }}
                                    >
                                      {seg.ja}
                                    </p>
                                  )}
                                  {seg.zh && (
                                    <p className="text-xs leading-relaxed whitespace-pre-wrap text-muted-foreground">
                                      {seg.zh}
                                    </p>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>

                        {entry.photo && (
                          <AuthPhotoCard
                            conn={conn}
                            photo={entry.photo}
                            onOpenFull={onOpenLightbox}
                          />
                        )}

                        {readAloudEnabled && readableKey(entry) && (
                          <div className="mt-1 flex items-center gap-2 pl-1">
                            {(() => {
                              const rKey = readableKey(entry)!;
                              const isPlaying = readState.playingKey === rKey;
                              const isLoading = readState.loadingKey === rKey;
                              const isFailed = readState.failedKey === rKey;
                              return (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => void readAloudPlayer.toggle(conn, rKey)}
                                    aria-label={isPlaying ? "停止朗读" : "朗读这条消息"}
                                    className="inline-flex h-7 items-center gap-1 rounded-full bg-background/80 px-2.5 text-[11px] text-muted-foreground active:bg-muted"
                                  >
                                    {isLoading ? (
                                      <Loader2 className="size-3.5 animate-spin" />
                                    ) : isPlaying ? (
                                      <Square className="size-3 fill-current" />
                                    ) : (
                                      <Volume2 className="size-3.5" />
                                    )}
                                    <span>{isPlaying ? "停止" : isLoading ? "合成中" : "朗读"}</span>
                                  </button>
                                  {isFailed && (
                                    <span className="text-[11px] text-destructive">朗读失败</span>
                                  )}
                                </>
                              );
                            })()}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {error && (
        <div className="mx-3 mb-2 flex items-center justify-between gap-2 rounded-xl bg-destructive/12 px-3 py-2 text-xs text-destructive">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} aria-label="关闭提示">
            <X className="size-3.5" />
          </button>
        </div>
      )}

      <footer className="safe-bottom shrink-0 border-t border-border/70 bg-background/95 px-3 py-2.5 backdrop-blur">
        {isEnded ? (
          <div className="flex items-center justify-between gap-3 py-1">
            <p className="text-xs text-muted-foreground">这段对话已经结束。</p>
            <button
              type="button"
              disabled={startingFresh}
              onClick={() => void handleStartNewConversation()}
              className="shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium disabled:opacity-50"
              style={{
                backgroundColor: "var(--her-button)",
                color: "var(--her-button-fg)",
              }}
            >
              {startingFresh ? "创建中…" : "开启新对话"}
            </button>
          </div>
        ) : isCooling ? (
          <p className="py-1.5 text-center text-xs text-muted-foreground">
            她正在冷却中（至 {formatCooldownUntil(affinity.cooldown_until!)}），送礼化解请回到电脑端。
          </p>
        ) : (
          <div className="flex items-end gap-2">
            {webSearchEnabled && (
              <button
                type="button"
                onClick={() => onToggleWeb(!webToggleOn)}
                aria-pressed={webToggleOn}
                aria-label="联网搜索开关"
                title={webToggleOn ? "已开启联网" : "点击开启联网"}
                className={`flex size-10 shrink-0 items-center justify-center rounded-full border transition-colors ${
                  webToggleOn
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-muted text-muted-foreground"
                }`}
              >
                <Globe className="size-4" />
              </button>
            )}
            <textarea
              rows={1}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder={`发消息给 ${character.name}…`}
              disabled={sending}
              className="max-h-28 min-h-10 flex-1 resize-none rounded-[22px] bg-muted px-4 py-2.5 text-[15px] leading-snug text-foreground outline-none placeholder:text-muted-foreground"
            />
            <button
              type="button"
              onClick={() => void handleSend()}
              disabled={sending || !draft.trim()}
              aria-label="发送消息"
              className="flex size-10 shrink-0 items-center justify-center rounded-full transition-opacity disabled:opacity-35"
              style={{
                backgroundColor: "var(--her-button)",
                color: "var(--her-button-fg)",
              }}
            >
              {sending ? <Loader2 className="size-4 animate-spin" /> : <ArrowUp className="size-5" />}
            </button>
          </div>
        )}
      </footer>
    </div>
  );
}
