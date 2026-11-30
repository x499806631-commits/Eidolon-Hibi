import { X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { CallFloatingBar } from "@/components/call/CallFloatingBar";
import { MobileCallOverlay, type ActiveCallSession } from "@/components/call/MobileCallOverlay";
import { ChatListScreen, type ConnectionHealth } from "@/components/ChatListScreen";
import { ChatRoomScreen, type CallMode } from "@/components/ChatRoomScreen";
import { ConnectionSettingsSheet } from "@/components/ConnectionSettingsSheet";
import { PairScreen } from "@/components/PairScreen";
import { clearAuthMediaCache, readAloudPlayer } from "@/lib/authMedia";
import { imageColorScale } from "@/lib/imageColor";
import {
  clearConnection,
  loadConnection,
  loadPreferences,
  saveConnection,
  savePreferences,
  type ConnectionConfig,
  type MobilePreferences,
} from "@/lib/connectionStore";
import {
  ApiError,
  getCharacters,
  getLatestConversations,
  mobileLogout,
  mobilePing,
  type Character,
  type LatestConversation,
  type MobilePing,
} from "@/lib/mobileApi";
import {
  consumeNativeLaunchCharacter,
  syncNativeReachOutConfig,
  triggerNativeReachOutCheck,
  type ReachOutCharacterMeta,
} from "@/lib/nativeCallBridge";

function useResolvedDark(pref: MobilePreferences["theme"]): boolean {
  const [systemDark, setSystemDark] = useState(() =>
    typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches,
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => setSystemDark(media.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  const isDark = pref === "dark" || (pref === "system" && systemDark);
  useEffect(() => {
    document.documentElement.classList.toggle("dark", isDark);
  }, [isDark]);
  return isDark;
}

export function App() {
  const [conn, setConn] = useState<ConnectionConfig | null>(() => loadConnection());
  const [prefs, setPrefs] = useState<MobilePreferences>(() => loadPreferences());
  const isDark = useResolvedDark(prefs.theme);

  const [characters, setCharacters] = useState<Character[]>([]);
  const [latest, setLatest] = useState<LatestConversation[]>([]);
  const [pingInfo, setPingInfo] = useState<MobilePing | null>(null);
  const [health, setHealth] = useState<ConnectionHealth>("checking");
  const [loadingList, setLoadingList] = useState(false);
  const [listError, setListError] = useState<string | null>(null);

  const [activeCharId, setActiveCharId] = useState<string | null>(null);
  const [pendingOpenCharId, setPendingOpenCharId] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [activeCall, setActiveCall] = useState<ActiveCallSession | null>(null);
  const [callCollapsed, setCallCollapsed] = useState(false);
  const [callMode, setCallMode] = useState<CallMode>("voice");
  const [callPhase, setCallPhase] = useState<"dialing" | "connected" | "ended">("dialing");
  const [callElapsed, setCallElapsed] = useState(0);
  const [chatSyncToken, setChatSyncToken] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const historyDepthRef = useRef(0);

  const showToast = useCallback((message: string) => {
    setToast(message);
    setTimeout(() => {
      setToast((prev) => (prev === message ? null : prev));
    }, 2600);
  }, []);

  const resetHistoryStack = useCallback(() => {
    const depth = historyDepthRef.current;
    historyDepthRef.current = 0;
    if (depth > 0 && typeof window !== "undefined") {
      window.history.go(-depth);
    }
  }, []);

  const handleUnauthorized = useCallback(() => {
    readAloudPlayer.stop();
    clearAuthMediaCache();
    clearConnection();
    void syncNativeReachOutConfig({ serverUrl: "", token: "", enabled: false });
    setConn(null);
    setActiveCharId(null);
    setSettingsOpen(false);
    setLightboxUrl(null);
    setActiveCall(null);
    setCallCollapsed(false);
    resetHistoryStack();
    setCharacters([]);
    setLatest([]);
    showToast("登录状态已失效，请重新扫码配对");
  }, [resetHistoryStack, showToast]);

  const syncAll = useCallback(
    async (target: ConnectionConfig) => {
      setHealth("checking");
      setLoadingList(true);
      setListError(null);
      try {
        const [ping, chars, convs] = await Promise.all([
          mobilePing(target),
          getCharacters(target),
          getLatestConversations(target),
        ]);
        setPingInfo(ping);
        setCharacters(chars);
        setLatest(convs);
        setHealth("online");
      } catch (e) {
        if (e instanceof ApiError && e.unauthorized) {
          handleUnauthorized();
          return;
        }
        setHealth("offline");
        setListError(
          e instanceof ApiError
            ? e.message
            : "暂时连不上电脑，请确认电脑已运行且网络连通。",
        );
      } finally {
        setLoadingList(false);
      }
    },
    [handleUnauthorized],
  );

  const refreshLatest = useCallback(async () => {
    if (!conn) return;
    try {
      const convs = await getLatestConversations(conn);
      setLatest(convs);
      setHealth("online");
    } catch (e) {
      if (e instanceof ApiError && e.unauthorized) handleUnauthorized();
    }
  }, [conn, handleUnauthorized]);

  useEffect(() => {
    if (!conn) return;
    void syncAll(conn);
  }, [conn, syncAll]);

  // Mirror connection credentials, idol metadata, and seen reach-out baseline to Android native WorkManager
  useEffect(() => {
    if (!conn) {
      void syncNativeReachOutConfig({ serverUrl: "", token: "", enabled: false });
      return;
    }
    const charactersMap: Record<string, ReachOutCharacterMeta> = {};
    for (const c of characters) {
      charactersMap[c.id] = {
        name: c.name,
        avatarUrl:
          prefs.avatarSet === "scsp" && c.scsp_avatar_url ? c.scsp_avatar_url : c.avatar_url,
      };
    }
    const seedNotified: Record<string, string> = {};
    for (const item of latest) {
      const createdAt = item.last_message?.created_at;
      if (item.unseen_reach_out && createdAt) {
        seedNotified[item.character_id] = createdAt;
      }
    }
    void syncNativeReachOutConfig({
      serverUrl: conn.serverUrl,
      token: conn.token,
      enabled: prefs.reachOutNotify,
      characters: characters.length > 0 ? charactersMap : undefined,
      seedNotified: Object.keys(seedNotified).length > 0 ? seedNotified : undefined,
    });
  }, [characters, conn, latest, prefs.avatarSet, prefs.reachOutNotify]);

  // Refresh latest messages on foreground return, and run lightweight 60s checks while minimized
  useEffect(() => {
    if (!conn) return;
    let bgTimer: number | null = null;
    const clearBgTimer = () => {
      if (bgTimer !== null) {
        window.clearInterval(bgTimer);
        bgTimer = null;
      }
    };
    const checkPendingTarget = () => {
      void consumeNativeLaunchCharacter().then((targetId) => {
        if (targetId) setPendingOpenCharId(targetId);
      });
    };
    checkPendingTarget();

    const onVisible = () => {
      if (document.visibilityState === "visible") {
        clearBgTimer();
        void refreshLatest();
        checkPendingTarget();
      } else if (prefs.reachOutNotify && bgTimer === null) {
        bgTimer = window.setInterval(() => {
          void triggerNativeReachOutCheck();
        }, 60_000);
      }
    };
    const onNativeOpenCharacter = (event: Event) => {
      const detail = (event as CustomEvent<{ characterId?: string }>).detail;
      if (detail?.characterId) {
        setPendingOpenCharId(detail.characterId);
      }
      checkPendingTarget();
    };

    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("sc-line-open-character", onNativeOpenCharacter);
    return () => {
      clearBgTimer();
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("sc-line-open-character", onNativeOpenCharacter);
    };
  }, [conn, prefs.reachOutNotify, refreshLatest]);

  // Deep-link straight into the idol's chat room when launched by tapping a reach-out notification
  useEffect(() => {
    if (!pendingOpenCharId || characters.length === 0) return;
    const match = characters.find((c) => c.id === pendingOpenCharId);
    setPendingOpenCharId(null);
    if (!match) return;
    setSettingsOpen(false);
    setLightboxUrl(null);
    if (activeCall && !callCollapsed && callPhase !== "ended") {
      setCallCollapsed(true);
    }
    if (!activeCharId) {
      window.history.pushState({ view: "chat", id: match.id }, "");
      historyDepthRef.current += 1;
    }
    setActiveCharId(match.id);
  }, [activeCall, activeCharId, callCollapsed, callPhase, characters, pendingOpenCharId]);

  // Keep top-left UI back buttons and Android system gesture/hardware back strictly synchronized
  useEffect(() => {
    const onPopState = () => {
      historyDepthRef.current = Math.max(0, historyDepthRef.current - 1);
      if (lightboxUrl) {
        setLightboxUrl(null);
      } else if (activeCall && !callCollapsed) {
        if (callPhase === "ended") {
          setActiveCall(null);
          setCallCollapsed(false);
        } else {
          setCallCollapsed(true);
        }
      } else if (settingsOpen) {
        setSettingsOpen(false);
      } else if (activeCharId) {
        setActiveCharId(null);
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [activeCall, activeCharId, callCollapsed, callPhase, lightboxUrl, settingsOpen]);

  const popSubView = useCallback((fallbackClose: () => void) => {
    if (historyDepthRef.current > 0) {
      window.history.back();
    } else {
      fallbackClose();
    }
  }, []);

  const activeCharacter = useMemo(
    () => characters.find((c) => c.id === activeCharId) ?? null,
    [activeCharId, characters],
  );

  const activeConversationId = useMemo(() => {
    if (!activeCharId) return null;
    return latest.find((item) => item.character_id === activeCharId)?.conversation_id ?? null;
  }, [activeCharId, latest]);

  const sampleStandUrl = useMemo(() => {
    return characters.find((c) => c.stand)?.stand?.outfits_url ?? null;
  }, [characters]);

  const sampleNotifyCharacter = useMemo(() => {
    const pick = characters.find((c) => c.id === "mano") ?? characters[0] ?? null;
    if (!pick) return null;
    return {
      id: pick.id,
      name: pick.name,
      avatarUrl:
        prefs.avatarSet === "scsp" && pick.scsp_avatar_url ? pick.scsp_avatar_url : pick.avatar_url,
    };
  }, [characters, prefs.avatarSet]);

  function openCharacter(character: Character) {
    window.history.pushState({ view: "chat", id: character.id }, "");
    historyDepthRef.current += 1;
    setActiveCharId(character.id);
  }

  function openSettings() {
    window.history.pushState({ view: "settings" }, "");
    historyDepthRef.current += 1;
    setSettingsOpen(true);
  }

  function openLightbox(blobUrl: string) {
    window.history.pushState({ view: "lightbox" }, "");
    historyDepthRef.current += 1;
    setLightboxUrl(blobUrl);
  }

  function updatePrefs(next: MobilePreferences) {
    setPrefs(next);
    savePreferences(next);
  }

  function handlePaired(next: ConnectionConfig) {
    saveConnection(next);
    setConn(next);
  }

  function handleUpdateServerUrl(nextUrl: string) {
    if (!conn) return;
    const updated = { ...conn, serverUrl: nextUrl };
    saveConnection(updated);
    setConn(updated);
  }

  async function handleUnbind() {
    if (conn) await mobileLogout(conn);
    readAloudPlayer.stop();
    clearAuthMediaCache();
    clearConnection();
    void syncNativeReachOutConfig({ serverUrl: "", token: "", enabled: false });
    setConn(null);
    setActiveCharId(null);
    setSettingsOpen(false);
    setLightboxUrl(null);
    setActiveCall(null);
    setCallCollapsed(false);
    resetHistoryStack();
    setCharacters([]);
    setLatest([]);
  }

  function handleConversationReady(characterId: string, conversationId: string) {
    setLatest((prev) => {
      const exists = prev.some((item) => item.character_id === characterId);
      if (exists) {
        return prev.map((item) =>
          item.character_id === characterId ? { ...item, conversation_id: conversationId } : item,
        );
      }
      return [
        ...prev,
        {
          character_id: characterId,
          conversation_id: conversationId,
          created_at: new Date().toISOString(),
          last_message: null,
          unseen_reach_out: false,
        },
      ];
    });
  }

  function handleStartCall(mode: CallMode, conversationId: string, asmr: boolean) {
    if (!activeCharacter) return;
    readAloudPlayer.stop();
    if (activeCall && activeCall.character.id === activeCharacter.id && activeCall.conversationId === conversationId) {
      if (callCollapsed) {
        window.history.pushState({ view: "call" }, "");
        historyDepthRef.current += 1;
      }
      setCallCollapsed(false);
      setCallMode(mode);
      return;
    }
    window.history.pushState({ view: "call" }, "");
    historyDepthRef.current += 1;
    setCallMode(mode);
    setCallPhase("dialing");
    setCallElapsed(0);
    setCallCollapsed(false);
    setActiveCall({
      character: activeCharacter,
      conversationId,
      initialMode: mode,
      asmr,
    });
  }

  const handleCallPhaseSync = useCallback(
    (phase: "dialing" | "connected" | "ended", elapsed: number) => {
      setCallPhase(phase);
      setCallElapsed(elapsed);
    },
    [],
  );

  const handleCallConversationUpdated = useCallback(() => {
    setChatSyncToken((n) => n + 1);
    void refreshLatest();
  }, [refreshLatest]);

  if (!conn) {
    return (
      <>
        <PairScreen onPaired={handlePaired} />
        {toast && <ToastBanner message={toast} />}
      </>
    );
  }

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-background">
      {activeCall && callCollapsed && (
        <CallFloatingBar
          characterName={activeCall.character.name}
          mode={callMode}
          phase={callPhase}
          elapsedSeconds={callElapsed}
          callDeepColor={imageColorScale(activeCall.character.color).call.deep}
          onExpand={() => {
            window.history.pushState({ view: "call" }, "");
            historyDepthRef.current += 1;
            setCallCollapsed(false);
          }}
        />
      )}

      <div className="min-h-0 flex-1">
        {settingsOpen ? (
          <ConnectionSettingsSheet
            conn={conn}
            prefs={prefs}
            sampleStandUrl={sampleStandUrl}
            sampleNotifyCharacter={sampleNotifyCharacter}
            onUpdateServerUrl={handleUpdateServerUrl}
            onUpdatePrefs={updatePrefs}
            onUnbind={handleUnbind}
            onClose={() => popSubView(() => setSettingsOpen(false))}
          />
        ) : activeCharacter ? (
          <ChatRoomScreen
            key={`${activeCharacter.id}:${chatSyncToken}`}
            conn={conn}
            character={activeCharacter}
            initialConversationId={activeConversationId}
            avatarSet={prefs.avatarSet}
            isDark={isDark}
            readAloudEnabled={Boolean(pingInfo?.read_aloud)}
            webSearchEnabled={Boolean(pingInfo?.web_search)}
            webToggleOn={Boolean(prefs.webByCharacter[activeCharacter.id])}
            onToggleWeb={(on) =>
              updatePrefs({
                ...prefs,
                webByCharacter: { ...prefs.webByCharacter, [activeCharacter.id]: on },
              })
            }
            onConversationReady={handleConversationReady}
            onActivity={() => void refreshLatest()}
            onUnauthorized={handleUnauthorized}
            onBack={() => popSubView(() => setActiveCharId(null))}
            onOpenLightbox={openLightbox}
            onStartCall={handleStartCall}
          />
        ) : (
          <ChatListScreen
            characters={characters}
            latest={latest}
            health={health}
            loading={loadingList}
            error={listError}
            avatarSet={prefs.avatarSet}
            isDark={isDark}
            onRefresh={() => void syncAll(conn)}
            onSelectCharacter={openCharacter}
            onOpenSettings={openSettings}
          />
        )}
      </div>

      {activeCall && (
        <MobileCallOverlay
          conn={conn}
          session={activeCall}
          avatarSet={prefs.avatarSet}
          isCollapsed={callCollapsed}
          onCollapse={() => popSubView(() => setCallCollapsed(true))}
          onModeChange={setCallMode}
          onPhaseSync={handleCallPhaseSync}
          onConversationUpdated={handleCallConversationUpdated}
          onOpenLightbox={openLightbox}
          onClose={() => {
            const wasExpanded = !callCollapsed;
            setActiveCall(null);
            setCallCollapsed(false);
            if (wasExpanded && historyDepthRef.current > 0) {
              window.history.back();
            }
          }}
        />
      )}

      {lightboxUrl && (
        <div
          role="dialog"
          aria-label="查看大图"
          onClick={() => popSubView(() => setLightboxUrl(null))}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/88 p-4"
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              popSubView(() => setLightboxUrl(null));
            }}
            aria-label="关闭大图"
            className="safe-top absolute top-3 right-3 flex size-11 items-center justify-center rounded-full bg-white/15 text-white"
          >
            <X className="size-6" />
          </button>
          <img
            src={lightboxUrl}
            alt="大图"
            onClick={(e) => e.stopPropagation()}
            className="max-h-[88dvh] max-w-full rounded-xl object-contain"
          />
        </div>
      )}

      {toast && <ToastBanner message={toast} />}
    </div>
  );
}

function ToastBanner({ message }: { message: string }) {
  return (
    <div className="pointer-events-none fixed inset-x-4 bottom-20 z-50 flex justify-center">
      <div className="rounded-full bg-foreground/90 px-4 py-2 text-xs text-background shadow-lg">
        {message}
      </div>
    </div>
  );
}
