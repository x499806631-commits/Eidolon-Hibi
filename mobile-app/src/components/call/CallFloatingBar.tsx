import { Phone, Video } from "lucide-react";

import type { CallMode } from "@/components/ChatRoomScreen";

type Props = {
  characterName: string;
  mode: CallMode;
  phase: "dialing" | "connected" | "ended";
  elapsedSeconds: number;
  callDeepColor: string;
  onExpand: () => void;
};

function formatElapsed(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function CallFloatingBar({
  characterName,
  mode,
  phase,
  elapsedSeconds,
  callDeepColor,
  onExpand,
}: Props) {
  return (
    <button
      type="button"
      onClick={onExpand}
      style={{ backgroundColor: callDeepColor }}
      className="safe-top flex w-full shrink-0 items-center justify-between px-4 py-2.5 text-xs font-medium text-white shadow-sm active:opacity-90"
    >
      <span className="flex items-center gap-2 truncate">
        {mode === "video" ? <Video className="size-4 shrink-0" /> : <Phone className="size-4 shrink-0" />}
        <span className="truncate">
          {phase === "dialing"
            ? `正在呼叫 ${characterName}…`
            : phase === "ended"
              ? `与 ${characterName} 的通话已结束`
              : `与 ${characterName} ${mode === "video" ? "视频" : "语音"}通话中 · ${formatElapsed(elapsedSeconds)}`}
        </span>
      </span>
      <span className="shrink-0 rounded-full bg-white/15 px-2.5 py-0.5 text-[11px]">回到通话</span>
    </button>
  );
}
