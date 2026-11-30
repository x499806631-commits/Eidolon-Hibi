import {
  ArrowUp,
  Camera,
  Captions,
  ChevronDown,
  Keyboard,
  Loader2,
  Mic,
  MicOff,
  Moon,
  Phone,
  PhoneOff,
  Shirt,
  Video,
  Volume1,
  Volume2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { CallMode } from "@/components/ChatRoomScreen";
import { IdolAvatar } from "@/components/IdolAvatar";
import { Stand } from "@/components/stand/Stand";
import { StandOutfitSheet } from "@/components/stand/StandOutfitSheet";
import { fetchAuthBlobUrl } from "@/lib/authMedia";
import type { AvatarSet, ConnectionConfig } from "@/lib/connectionStore";
import { herVars } from "@/lib/herVars";
import { ApiError, type Character, type Photo, type Segment } from "@/lib/mobileApi";
import {
  startMobileCall,
  type CallEvent,
  type MobileCall,
} from "@/lib/mobileCall";
import {
  setNativeSpeakerphone,
  startNativeCallService,
} from "@/lib/nativeCallBridge";
import { directStand, directionOf, startingStand, type StandState } from "@/lib/standDirection";
import {
  loadOutfitChoice,
  outfitsToTry,
  readOutfitList,
  saveOutfitChoice,
  wornOutfit,
  type OutfitCard,
} from "@/lib/standOutfit";

export type ActiveCallSession = {
  character: Character;
  conversationId: string;
  initialMode: CallMode;
  asmr?: boolean;
};

type CallEndInfo = {
  title: string;
  detail: string;
  pcHint?: string;
  canRedial: boolean;
};

type Props = {
  conn: ConnectionConfig;
  session: ActiveCallSession;
  avatarSet: AvatarSet;
  isCollapsed: boolean;
  onCollapse: () => void;
  onModeChange: (mode: CallMode) => void;
  onPhaseSync: (phase: "dialing" | "connected" | "ended", elapsedSeconds: number) => void;
  onConversationUpdated: () => void;
  onOpenLightbox: (blobUrl: string) => void;
  onClose: () => void;
};

function formatTimer(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function playSound(src: string, loop = false): HTMLAudioElement | null {
  try {
    const audio = new Audio(src);
    audio.loop = loop;
    void audio.play().catch(() => {});
    return audio;
  } catch {
    return null;
  }
}

export function MobileCallOverlay({
  conn,
  session,
  avatarSet,
  isCollapsed,
  onCollapse,
  onModeChange,
  onPhaseSync,
  onConversationUpdated,
  onOpenLightbox,
  onClose,
}: Props) {
  const { character, conversationId } = session;
  const hasStand = Boolean(character.stand);

  const [mode, setMode] = useState<CallMode>(hasStand ? session.initialMode : "voice");
  const [phase, setPhase] = useState<"dialing" | "connected" | "ended">("dialing");
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [micMuted, setMicMuted] = useState(false);
  const [speakerOn, setSpeakerOn] = useState(session.initialMode === "video");
  const [textOnly, setTextOnly] = useState(false);
  const [asmr, setAsmr] = useState(Boolean(session.asmr));
  const [typingOpen, setTypingOpen] = useState(false);
  const [typedDraft, setTypedDraft] = useState("");
  const [hearing, setHearing] = useState("");
  const [currentLine, setCurrentLine] = useState<Segment | null>(null);
  const [botSpeaking, setBotSpeaking] = useState(false);
  const [userSpeaking, setUserSpeaking] = useState(false);
  const [inBath, setInBath] = useState(false);
  const [callPhoto, setCallPhoto] = useState<Photo | null>(null);
  const [callPhotoBlobUrl, setCallPhotoBlobUrl] = useState<string | null>(null);
  const [standPhase, setStandPhase] = useState<"loading" | "shown" | "failed">("loading");
  const [standState, setStandState] = useState<StandState>(() => startingStand(false));
  const [endInfo, setEndInfo] = useState<CallEndInfo | null>(null);
  const [callAttempt, setCallAttempt] = useState(0);

  // Outfit picker state (loaded lazily only when user enters video mode or opens outfit picker)
  const [outfitSheetOpen, setOutfitSheetOpen] = useState(false);
  const [outfitCards, setOutfitCards] = useState<OutfitCard[] | null>(null);
  const [loadingOutfits, setLoadingOutfits] = useState(false);
  const [chosenOutfitId, setChosenOutfitId] = useState<string | null>(() =>
    loadOutfitChoice(character.id),
  );

  const callRef = useRef<MobileCall | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const ringbackRef = useRef<HTMLAudioElement | null>(null);
  const replySegmentsRef = useRef<Segment[]>([]);
  const mountedRef = useRef(true);

  const reducedMotion = useMemo(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    [],
  );

  const avatar =
    avatarSet === "scsp" && character.scsp_avatar_url
      ? character.scsp_avatar_url
      : character.avatar_url;

  const standOutfits = useMemo(() => {
    if (!character.stand) return [];
    const worn = wornOutfit(
      chosenOutfitId,
      outfitCards,
      character.stand.default_outfit,
      character.stand.outfits_url,
    );
    return outfitsToTry(worn, character.stand.default_outfit);
  }, [character.stand, chosenOutfitId, outfitCards]);

  useEffect(() => {
    onModeChange(mode);
  }, [mode, onModeChange]);

  useEffect(() => {
    onPhaseSync(phase, elapsedSeconds);
  }, [elapsedSeconds, onPhaseSync, phase]);

  // Call duration timer
  useEffect(() => {
    if (phase !== "connected") return;
    const timer = window.setInterval(() => setElapsedSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(timer);
  }, [phase]);

  // Load outfit list when opening the outfit picker
  const loadOutfitsIfNeeded = useCallback(async () => {
    if (!character.stand || outfitCards !== null || loadingOutfits) return;
    setLoadingOutfits(true);
    try {
      const res = await fetch(character.stand.outfits_url);
      if (!res.ok) return;
      const json: unknown = await res.json();
      if (mountedRef.current) {
        setOutfitCards(readOutfitList(json, character.stand.outfits_url));
      }
    } catch {
      // Fall back to default outfit silently
    } finally {
      if (mountedRef.current) setLoadingOutfits(false);
    }
  }, [character.stand, loadingOutfits, outfitCards]);

  const stopRingback = useCallback(() => {
    if (ringbackRef.current) {
      ringbackRef.current.pause();
      ringbackRef.current = null;
    }
  }, []);

  const handleCallEvent = useCallback(
    (event: CallEvent) => {
      if (!mountedRef.current) return;
      setStandState((prev) => directStand(prev, event));

      switch (event.type) {
        case "bot-started-speaking":
          setBotSpeaking(true);
          break;
        case "bot-stopped-speaking":
          setBotSpeaking(false);
          break;
        case "user-started-speaking":
          setUserSpeaking(true);
          break;
        case "user-stopped-speaking":
          setUserSpeaking(false);
          break;
        case "bath":
          setInBath(true);
          break;
        case "user":
          replySegmentsRef.current = [];
          break;
        case "photo": {
          const nextPhoto: Photo = {
            id: event.id,
            status: event.status,
            reason: "reason" in event ? event.reason : null,
          };
          setCallPhoto(nextPhoto);
          if (nextPhoto.status === "ready") {
            fetchAuthBlobUrl(conn, `/api/photos/${encodeURIComponent(nextPhoto.id)}/image`)
              .then((url) => {
                if (mountedRef.current) setCallPhotoBlobUrl(url);
              })
              .catch(() => {});
            onConversationUpdated();
          }
          break;
        }
        case "delta": {
          const segs = [...replySegmentsRef.current];
          const cur = segs[event.segment] ?? { ja: "", zh: "" };
          segs[event.segment] = { ...cur, [event.lang]: cur[event.lang] + event.text };
          replySegmentsRef.current = segs;
          setCurrentLine(segs[event.segment] ?? null);
          break;
        }
        case "segment-playing": {
          const seg = replySegmentsRef.current[event.segment];
          if (seg) setCurrentLine(seg);
          break;
        }
        case "done": {
          const last = event.message.segments[event.message.segments.length - 1];
          if (last) setCurrentLine(last);
          onConversationUpdated();
          break;
        }
        case "ended": {
          stopRingback();
          playSound("/sounds/hang-up.mp3");
          setPhase("ended");
          setBotSpeaking(false);
          setUserSpeaking(false);
          setEndInfo({
            title:
              event.reason === "she_hung_up"
                ? `${character.name}挂断了电话`
                : event.reason === "duration_limit" || event.reason === "turn_limit"
                  ? "通话已达到单次上限"
                  : event.reason === "cooldown"
                    ? "她现在想先静一静"
                    : "通话已结束",
            detail: event.message || "本次通话已保存到聊天记录。",
            pcHint:
              event.reason === "cooldown"
                ? "送礼化解冷却请回到电脑端进行"
                : event.reason === "own_key"
                  ? "调整语音或模型密钥请回到电脑端设置页"
                  : undefined,
            canRedial: event.reason !== "cooldown" && event.reason !== "she_hung_up",
          });
          onConversationUpdated();
          break;
        }
      }
    },
    [character.name, conn, onConversationUpdated, stopRingback],
  );

  // Establish WebRTC session on mount or redial
  useEffect(() => {
    mountedRef.current = true;
    let cancelled = false;
    setPhase("dialing");
    setElapsedSeconds(0);
    setEndInfo(null);
    setCurrentLine(null);
    setHearing("");
    setMicMuted(false);
    setInBath(false);
    setCallPhoto(null);
    setCallPhotoBlobUrl(null);
    setStandState(startingStand(textOnly));
    replySegmentsRef.current = [];

    startMobileCall(
      conn,
      conversationId,
      {
        characterName: character.name,
        initialMode: mode,
        speakerOn,
        textOnly,
        asmr,
      },
      {
        onMicOpen: () => {
          if (cancelled) return;
          ringbackRef.current = playSound("/sounds/ringback.mp3", true);
          void setNativeSpeakerphone(speakerOn);
        },
        onEvent: handleCallEvent,
        onHearing: (text) => {
          if (!cancelled) setHearing(text);
        },
        onCharacterAudio: (track) => {
          if (cancelled || !remoteAudioRef.current) return;
          remoteAudioRef.current.srcObject = new MediaStream([track]);
          void remoteAudioRef.current.play().catch(() => {});
        },
        onDropped: () => {
          if (cancelled) return;
          stopRingback();
          playSound("/sounds/hang-up.mp3");
          setPhase("ended");
          setEndInfo({
            title: "通话意外断开",
            detail: "网络连接中断，已聊完的内容已保存在电脑端记录中。",
            canRedial: true,
          });
          onConversationUpdated();
        },
        onMicLost: () => {
          if (!cancelled) setMicMuted(true);
        },
      },
    )
      .then((call) => {
        if (cancelled) {
          void call.leave();
          return;
        }
        callRef.current = call;
        stopRingback();
        playSound("/sounds/connect.ogg");
        setPhase("connected");
        call.answered();
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        stopRingback();
        setPhase("ended");
        if (err instanceof ApiError && err.code === "no_answer") {
          setEndInfo({
            title: `${character.name}没有接听`,
            detail: err.message || "她现在大概正在洗澡或忙着，过一会儿再打吧。",
            canRedial: true,
          });
          onConversationUpdated();
        } else if (err instanceof ApiError && err.isCoolingDown) {
          setEndInfo({
            title: "暂时无法拨通",
            detail: err.message,
            pcHint: "送礼化解冷却请回到电脑端进行",
            canRedial: false,
          });
        } else {
          setEndInfo({
            title: "未能接通电话",
            detail: err instanceof Error ? err.message : "请检查电脑语音配置与网络连接。",
            canRedial: true,
          });
        }
      });

    return () => {
      cancelled = true;
      mountedRef.current = false;
      stopRingback();
      const active = callRef.current;
      callRef.current = null;
      if (active) void active.leave();
    };
    // Deliberately only re-dial when `callAttempt` increments or session identity changes;
    // toggling `mode` ("voice" <-> "video") MUST NOT recreate the WebRTC call!
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [callAttempt, character.id, conversationId]);

  async function handleHangUp() {
    stopRingback();
    const active = callRef.current;
    callRef.current = null;
    if (active) {
      await active.hangUp();
    }
    playSound("/sounds/hang-up.mp3");
    onConversationUpdated();
    onClose();
  }

  function handleToggleMic() {
    const next = !micMuted;
    setMicMuted(next);
    callRef.current?.setMicEnabled(!next);
  }

  async function handleToggleSpeaker() {
    const next = !speakerOn;
    const applied = await setNativeSpeakerphone(next);
    setSpeakerOn(applied);
  }

  function handleToggleTextOnly() {
    const next = !textOnly;
    setTextOnly(next);
    callRef.current?.setTextOnly(next);
    setStandState((prev) => directStand(prev, { type: "text-only", textOnly: next }));
  }

  function handleSwitchMode(nextMode: CallMode) {
    if (nextMode === "video" && !hasStand) return;
    const nextSpeaker = nextMode === "video" ? true : speakerOn;
    setMode(nextMode);
    void startNativeCallService(character.name, nextMode, nextSpeaker);
    if (nextMode === "video" && !speakerOn) {
      void setNativeSpeakerphone(true).then(setSpeakerOn);
    }
  }

  function handleSendTyped() {
    const text = typedDraft.trim();
    if (!text || !callRef.current) return;
    callRef.current.sendText(text);
    setStandState((prev) => directStand(prev, { type: "typed" }));
    setTypedDraft("");
    setTypingOpen(false);
  }

  const statusText =
    phase === "dialing"
      ? "正在拨号…"
      : phase === "ended"
        ? "通话结束"
        : botSpeaking
          ? inBath
            ? "她在说话（浴室）"
            : "她在说话…"
          : userSpeaking
            ? "正在听你说…"
            : formatTimer(elapsedSeconds);

  const showVideoStage = mode === "video" && hasStand && phase !== "ended";

  return (
    <section
      style={herVars(character.color, true)}
      aria-label={`与${character.name}通话`}
      aria-hidden={isCollapsed}
      className={`dark fixed inset-0 z-40 flex flex-col overflow-hidden bg-her-call-deep text-white transition-transform duration-300 ${
        isCollapsed ? "pointer-events-none translate-y-full" : "translate-y-0"
      }`}
    >
      {/* Hidden audio element always mounted so voice never stops when collapsing or switching voice/video */}
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

      {/* Backdrop image + deep gradient */}
      <div className="pointer-events-none absolute inset-0">
        {(character.background_url || avatar) && (
          <img
            src={character.background_url || avatar || ""}
            alt=""
            className={`size-full object-cover ${
              character.background_url ? "opacity-55" : "scale-110 opacity-35 blur-2xl"
            }`}
          />
        )}
        <div
          className="absolute inset-0"
          style={{
            background:
              "linear-gradient(to bottom, rgba(0,0,0,0.45) 0%, rgba(0,0,0,0.18) 45%, var(--her-call-deep) 92%)",
          }}
        />
      </div>

      {/* Video Mode ONLY: Spine 3.6 dynamic stand (unmounted completely in voice mode to save GPU & data) */}
      {showVideoStage && (
        <div className="absolute inset-0 z-10">
          <Stand
            outfits={standOutfits}
            framing="knees"
            isPaused={isCollapsed}
            direction={directionOf(standState)}
            isReducedMotion={reducedMotion}
            onPhaseChange={setStandPhase}
          />
          {standPhase === "loading" && (
            <div className="pointer-events-none absolute inset-x-0 top-24 flex justify-center">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-black/45 px-3 py-1 text-xs text-white/80 backdrop-blur">
                <Loader2 className="size-3.5 animate-spin" />
                正在加载动态立绘…
              </span>
            </div>
          )}
        </div>
      )}

      {/* Top Header */}
      <header className="safe-top relative z-20 flex items-center justify-between gap-2 px-3 pt-3 pb-2">
        <div className="flex items-center gap-1">
          {phase !== "ended" && (
            <button
              type="button"
              onClick={onCollapse}
              aria-label="收起通话"
              className="flex size-10 items-center justify-center rounded-full bg-black/25 text-white backdrop-blur active:bg-black/40"
            >
              <ChevronDown className="size-6" />
            </button>
          )}
        </div>

        <div className="min-w-0 flex-1 text-center">
          {showVideoStage && (
            <>
              <h2 className="truncate text-base font-bold drop-shadow-xs">{character.name}</h2>
              <p className="text-xs text-white/80 drop-shadow-xs">{statusText}</p>
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {showVideoStage && (
            <button
              type="button"
              onClick={() => {
                setOutfitSheetOpen(true);
                void loadOutfitsIfNeeded();
              }}
              aria-label="换装"
              className="flex size-9 items-center justify-center rounded-full bg-black/30 text-white backdrop-blur active:bg-black/50"
            >
              <Shirt className="size-4" />
            </button>
          )}
          {phase !== "ended" && (
            <button
              type="button"
              onClick={handleToggleTextOnly}
              aria-pressed={textOnly}
              className={`inline-flex h-9 items-center gap-1 rounded-full px-3 text-xs font-medium backdrop-blur transition-colors ${
                textOnly ? "bg-white text-black" : "bg-black/30 text-white"
              }`}
            >
              <Captions className="size-3.5" />
              只看文字
            </button>
          )}
        </div>
      </header>

      {/* Voice Mode Centerpiece (Avatar + Dialing/Speaking Pulse + Timer) */}
      {!showVideoStage && phase !== "ended" && (
        <div className="relative z-20 flex flex-col items-center gap-3 pt-10 text-center">
          <div className="relative flex items-center justify-center">
            {(phase === "dialing" || botSpeaking) && (
              <span className="absolute size-32 animate-ping rounded-full bg-white/20" />
            )}
            <div
              className={`relative rounded-full p-1 transition-transform duration-300 ${
                botSpeaking ? "scale-105 ring-2 ring-white/80" : "ring-1 ring-white/30"
              }`}
            >
              <div className="size-28 overflow-hidden rounded-full">
                {avatar ? (
                  <img src={avatar} alt={character.name} className="size-full object-cover" />
                ) : (
                  <IdolAvatar
                    name={character.name}
                    src={null}
                    color={character.color}
                    size="md"
                    isDark
                  />
                )}
              </div>
            </div>
          </div>
          <h2 className="mt-2 text-2xl font-bold">{character.name}</h2>
          <p className="text-sm text-white/80">{statusText}</p>
          {asmr && (
            <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] text-white/90">
              <Moon className="size-3" />
              ASMR 轻声模式
            </span>
          )}
        </div>
      )}

      {/* Middle / Subtitle Card or End Card */}
      <div className="pointer-events-none relative z-20 flex min-h-0 flex-1 flex-col justify-end px-4 pb-4">
        {phase === "ended" && endInfo ? (
          <div className="pointer-events-auto mx-auto mb-auto mt-auto w-full max-w-sm rounded-3xl border border-white/15 bg-black/45 p-6 text-center backdrop-blur-md">
            <h3 className="text-lg font-bold text-white">{endInfo.title}</h3>
            <p className="mt-2 text-sm leading-relaxed text-white/80">{endInfo.detail}</p>
            {endInfo.pcHint && (
              <p className="mt-2 rounded-xl bg-white/10 px-3 py-1.5 text-xs text-white/80">
                {endInfo.pcHint}
              </p>
            )}
            {endInfo.canRedial && (
              <div className="mt-3 flex justify-center">
                <button
                  type="button"
                  onClick={() => setAsmr((v) => !v)}
                  aria-pressed={asmr}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs transition-colors ${
                    asmr ? "bg-white text-black" : "bg-white/10 text-white/80"
                  }`}
                >
                  <Moon className="size-3.5" />
                  {asmr ? "重拨时开启 ASMR 轻声模式" : "切换 ASMR 轻声模式重拨"}
                </button>
              </div>
            )}
            <div className="mt-4 flex gap-2.5">
              {endInfo.canRedial && (
                <button
                  type="button"
                  onClick={() => setCallAttempt((n) => n + 1)}
                  className="flex h-11 flex-1 items-center justify-center rounded-full bg-white text-sm font-semibold text-black"
                >
                  重新拨打
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="flex h-11 flex-1 items-center justify-center rounded-full bg-white/15 text-sm font-medium text-white"
              >
                返回聊天
              </button>
            </div>
          </div>
        ) : (
          <div className="pointer-events-auto flex flex-col gap-2">
            {callPhoto && callPhoto.status !== "failed" && (
              <div className="self-start">
                {callPhoto.status === "pending" || !callPhotoBlobUrl ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-black/45 px-3 py-1.5 text-xs text-white/85 backdrop-blur">
                    <Loader2 className="size-3.5 animate-spin" />
                    她正在拍照发来…
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => onOpenLightbox(callPhotoBlobUrl)}
                    className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-black/50 py-1 pr-3 pl-1.5 text-xs text-white backdrop-blur"
                  >
                    <img
                      src={callPhotoBlobUrl}
                      alt="通话照片"
                      className="size-7 rounded-full object-cover"
                    />
                    <Camera className="size-3.5" />
                    <span>点开查看她刚发来的照片</span>
                  </button>
                )}
              </div>
            )}
            {hearing && (
              <div className="self-end rounded-2xl bg-white/15 px-3.5 py-2 text-xs text-white/90 backdrop-blur">
                {hearing}
              </div>
            )}
            {currentLine && (
              <div className="rounded-3xl border border-white/15 bg-black/40 px-4 py-3 backdrop-blur-md">
                {currentLine.ja && (
                  <p
                    className="text-[15px] leading-snug text-white"
                    style={{ fontFamily: "var(--font-japanese)" }}
                  >
                    {currentLine.ja}
                  </p>
                )}
                {currentLine.zh && (
                  <p className="mt-1 text-xs leading-relaxed text-white/80">{currentLine.zh}</p>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom Glass Control Dock / Inline Typing Input */}
      {phase !== "ended" && (
        <footer className="safe-bottom relative z-20 px-4 pb-5">
          {typingOpen ? (
            <div className="flex items-center gap-2 rounded-full border border-white/20 bg-black/50 p-1.5 backdrop-blur-md">
              <button
                type="button"
                onClick={() => setTypingOpen(false)}
                aria-label="关闭打字栏"
                className="flex size-10 shrink-0 items-center justify-center rounded-full bg-white/10 text-white"
              >
                <X className="size-4" />
              </button>
              <input
                type="text"
                value={typedDraft}
                onChange={(e) => setTypedDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    handleSendTyped();
                  }
                }}
                placeholder="打字补充，她会直接开口回应…"
                autoFocus
                className="h-10 min-w-0 flex-1 bg-transparent px-2 text-sm text-white outline-none placeholder:text-white/55"
              />
              <button
                type="button"
                disabled={!typedDraft.trim()}
                onClick={handleSendTyped}
                aria-label="发送"
                className="flex size-10 shrink-0 items-center justify-center rounded-full bg-white text-black disabled:opacity-40"
              >
                <ArrowUp className="size-5" />
              </button>
            </div>
          ) : (
            <div className="mx-auto flex max-w-md items-center justify-between gap-2 rounded-full border border-white/15 bg-black/40 px-3 py-2.5 backdrop-blur-md">
              <button
                type="button"
                onClick={handleToggleMic}
                aria-pressed={micMuted}
                aria-label={micMuted ? "取消静音" : "麦克风静音"}
                className={`flex size-12 flex-col items-center justify-center rounded-full transition-colors ${
                  micMuted ? "bg-white text-black" : "bg-white/15 text-white"
                }`}
              >
                {micMuted ? <MicOff className="size-5" /> : <Mic className="size-5" />}
              </button>

              <button
                type="button"
                onClick={() => void handleToggleSpeaker()}
                aria-pressed={speakerOn}
                aria-label={speakerOn ? "切换听筒" : "切换免提扬声器"}
                className={`flex size-12 flex-col items-center justify-center rounded-full transition-colors ${
                  speakerOn ? "bg-white text-black" : "bg-white/15 text-white"
                }`}
              >
                {speakerOn ? <Volume2 className="size-5" /> : <Volume1 className="size-5" />}
              </button>

              <button
                type="button"
                disabled={!hasStand}
                onClick={() => handleSwitchMode(mode === "video" ? "voice" : "video")}
                aria-label={mode === "video" ? "切回纯语音通话" : "切换到视频通话（立绘）"}
                className={`flex size-12 flex-col items-center justify-center rounded-full transition-colors disabled:opacity-30 ${
                  mode === "video" ? "bg-white text-black" : "bg-white/15 text-white"
                }`}
              >
                {mode === "video" ? <Phone className="size-5" /> : <Video className="size-5" />}
              </button>

              <button
                type="button"
                disabled={phase !== "connected"}
                onClick={() => setTypingOpen(true)}
                aria-label="通话中打字"
                className="flex size-12 flex-col items-center justify-center rounded-full bg-white/15 text-white disabled:opacity-35"
              >
                <Keyboard className="size-5" />
              </button>

              <button
                type="button"
                onClick={() => void handleHangUp()}
                aria-label="挂断电话"
                className="flex h-12 min-w-16 items-center justify-center rounded-full bg-hangup px-4 text-white shadow-md active:opacity-85"
              >
                <PhoneOff className="size-5" />
              </button>
            </div>
          )}
        </footer>
      )}

      {outfitSheetOpen && (
        <StandOutfitSheet
          cards={outfitCards}
          loading={loadingOutfits}
          selectedId={standOutfits[0]?.id ?? ""}
          onSelect={(outfitId) => {
            setChosenOutfitId(outfitId);
            saveOutfitChoice(character.id, outfitId);
          }}
          onClose={() => setOutfitSheetOpen(false)}
        />
      )}
    </section>
  );
}
