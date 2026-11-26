import { RefreshCw, Search, Settings2, WifiOff } from "lucide-react";
import { useMemo, useState } from "react";

import { IdolAvatar } from "@/components/IdolAvatar";
import type { AvatarSet } from "@/lib/connectionStore";
import { imageColorScale } from "@/lib/imageColor";
import type { Character, LastMessage, LatestConversation } from "@/lib/mobileApi";
import { formatListTime } from "@/lib/timestamp";

export type ConnectionHealth = "online" | "checking" | "offline";

type Props = {
  characters: Character[];
  latest: LatestConversation[];
  health: ConnectionHealth;
  loading: boolean;
  error: string | null;
  avatarSet: AvatarSet;
  isDark: boolean;
  onRefresh: () => void;
  onSelectCharacter: (character: Character) => void;
  onOpenSettings: () => void;
};

function previewOf(last: LastMessage): string {
  if (!last) return "打个招呼吧";
  if ("type" in last) {
    switch (last.kind) {
      case "gift":
        return last.gift_name ? `[礼物] ${last.gift_name}` : "[送出礼物]";
      case "missed_call":
        return "[未接来电]";
      case "hung_up":
        return "[通话结束]";
      case "outing":
        return "[约会记录]";
      case "keepsake":
        return "[收到纪念品]";
      case "ticket":
        return "[使用体验券]";
      case "ended":
        return "[对话已结束]";
    }
  }
  if (last.role === "user") {
    return last.text ?? "";
  }
  const spoken = (last.zh || last.ja || "").trim();
  if (last.photo) {
    return spoken ? `[照片] ${spoken}` : "[照片]";
  }
  return spoken || "…";
}

export function ChatListScreen({
  characters,
  latest,
  health,
  loading,
  error,
  avatarSet,
  isDark,
  onRefresh,
  onSelectCharacter,
  onOpenSettings,
}: Props) {
  const [query, setQuery] = useState("");
  const [selectedUnit, setSelectedUnit] = useState<string | null>(null);

  const latestByChar = useMemo(() => {
    const map = new Map<string, LatestConversation>();
    for (const item of latest) map.set(item.character_id, item);
    return map;
  }, [latest]);

  const units = useMemo(() => {
    const ordered: { name: string; order: number }[] = [];
    const seen = new Set<string>();
    for (const c of characters) {
      if (c.unit && !seen.has(c.unit)) {
        seen.add(c.unit);
        ordered.push({ name: c.unit, order: c.unit_order ?? 999 });
      }
    }
    return ordered.sort((a, b) => a.order - b.order).map((u) => u.name);
  }, [characters]);

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const filtered = characters.filter((c) => {
      if (selectedUnit && c.unit !== selectedUnit) return false;
      if (!needle) return true;
      return (
        c.name.toLowerCase().includes(needle) ||
        (c.name_zh ?? "").toLowerCase().includes(needle) ||
        (c.name_kana ?? "").toLowerCase().includes(needle) ||
        (c.name_romaji ?? "").toLowerCase().includes(needle) ||
        (c.unit ?? "").toLowerCase().includes(needle)
      );
    });

    return [...filtered].sort((a, b) => {
      const la = latestByChar.get(a.id);
      const lb = latestByChar.get(b.id);
      const ua = la?.unseen_reach_out ? 1 : 0;
      const ub = lb?.unseen_reach_out ? 1 : 0;
      if (ua !== ub) return ub - ua;
      const ta = la?.last_message?.created_at ?? la?.created_at ?? "";
      const tb = lb?.last_message?.created_at ?? lb?.created_at ?? "";
      if (ta && tb && ta !== tb) return tb.localeCompare(ta);
      if (ta && !tb) return -1;
      if (!ta && tb) return 1;
      return (a.idol_id ?? 999) - (b.idol_id ?? 999);
    });
  }, [characters, latestByChar, query, selectedUnit]);

  const statusDot =
    health === "online"
      ? "bg-emerald-500"
      : health === "checking"
        ? "bg-amber-400"
        : "bg-destructive";
  const statusLabel =
    health === "online" ? "已连电脑" : health === "checking" ? "连接中" : "未连上电脑";

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="safe-top shrink-0 border-b border-border bg-background/95 backdrop-blur">
        <div className="flex h-14 items-center justify-between px-4">
          <div className="flex items-center gap-2.5">
            <h1 className="text-lg font-bold text-foreground">SC Line</h1>
            <button
              type="button"
              onClick={onRefresh}
              className="flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-xs text-muted-foreground active:opacity-70"
            >
              <span className={`size-2 rounded-full ${statusDot}`} />
              <span>{statusLabel}</span>
            </button>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onRefresh}
              aria-label="刷新消息列表"
              className="flex size-10 items-center justify-center rounded-full text-muted-foreground active:bg-muted"
            >
              <RefreshCw className={`size-5 ${loading ? "animate-spin" : ""}`} />
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="连接与设置"
              className="flex size-10 items-center justify-center rounded-full text-muted-foreground active:bg-muted"
            >
              <Settings2 className="size-5" />
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-2 px-4 pb-3">
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-3 size-4 text-muted-foreground" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索偶像或组合"
              className="h-9 w-full rounded-full bg-muted pr-3 pl-9 text-sm text-foreground outline-none placeholder:text-muted-foreground"
            />
          </div>

          {units.length > 1 && (
            <div className="flex gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none]">
              <button
                type="button"
                onClick={() => setSelectedUnit(null)}
                className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                  selectedUnit === null
                    ? "bg-producer-ink text-on-producer-ink"
                    : "bg-muted text-muted-foreground"
                }`}
              >
                全部
              </button>
              {units.map((unit) => (
                <button
                  key={unit}
                  type="button"
                  onClick={() => setSelectedUnit((prev) => (prev === unit ? null : unit))}
                  className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                    selectedUnit === unit
                      ? "bg-producer-ink text-on-producer-ink"
                      : "bg-muted text-muted-foreground"
                  }`}
                >
                  {unit}
                </button>
              ))}
            </div>
          )}
        </div>
      </header>

      {(health === "offline" || error) && (
        <div className="flex items-center justify-between gap-3 border-b border-destructive/20 bg-destructive/10 px-4 py-2.5 text-xs text-destructive">
          <div className="flex items-center gap-2">
            <WifiOff className="size-4 shrink-0" />
            <span>{error || "暂时连不上电脑，请检查电脑是否开机或组网是否开启。"}</span>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            className="shrink-0 rounded-full bg-destructive px-2.5 py-1 text-white"
          >
            重试
          </button>
        </div>
      )}

      <main className="safe-bottom min-h-0 flex-1 overflow-y-auto">
        {rows.length === 0 ? (
          <div className="flex h-48 flex-col items-center justify-center gap-2 px-6 text-center text-sm text-muted-foreground">
            {loading ? "正在同步偶像列表…" : "没有匹配的联系人"}
          </div>
        ) : (
          <ul className="divide-y divide-border/60">
            {rows.map((character) => {
              const info = latestByChar.get(character.id);
              const lastTime = info?.last_message?.created_at ?? info?.created_at ?? "";
              const avatar =
                avatarSet === "scsp" && character.scsp_avatar_url
                  ? character.scsp_avatar_url
                  : character.avatar_url;
              const scale = imageColorScale(character.color);
              const markColor = isDark ? scale.mark.dark : scale.mark.light;

              return (
                <li key={character.id}>
                  <button
                    type="button"
                    onClick={() => onSelectCharacter(character)}
                    className="flex w-full items-center gap-3.5 px-4 py-3 text-left active:bg-muted/70"
                  >
                    <IdolAvatar
                      name={character.name}
                      src={avatar}
                      color={character.color}
                      size="md"
                      isDark={isDark}
                      showRing={Boolean(info?.unseen_reach_out)}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="truncate text-[15px] font-semibold text-foreground">
                          {character.name}
                        </span>
                        {lastTime && (
                          <span className="shrink-0 text-[11px] text-muted-foreground">
                            {formatListTime(lastTime)}
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex items-center justify-between gap-2">
                        <p className="truncate text-xs text-muted-foreground">
                          {previewOf(info?.last_message ?? null)}
                        </p>
                        {info?.unseen_reach_out && (
                          <span
                            aria-label="有未读搭话"
                            className="size-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: markColor }}
                          />
                        )}
                      </div>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </main>
    </div>
  );
}
