export function formatListTime(iso: string, now = new Date()): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  const sameDay = at.toDateString() === now.toDateString();
  if (sameDay) {
    return at.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (at.toDateString() === yesterday.toDateString()) {
    return "昨天";
  }
  if (at.getFullYear() === now.getFullYear()) {
    return `${at.getMonth() + 1}月${at.getDate()}日`;
  }
  return `${at.getFullYear()}/${at.getMonth() + 1}/${at.getDate()}`;
}

export function formatChatTime(iso: string, now = new Date()): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  const time = at.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  if (at.toDateString() === now.toDateString()) return time;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (at.toDateString() === yesterday.toDateString()) return `昨天 ${time}`;
  return `${at.getMonth() + 1}月${at.getDate()}日 ${time}`;
}

export function formatCooldownUntil(iso: string, now = new Date()): string {
  const until = new Date(iso);
  if (Number.isNaN(until.getTime())) return "稍后";
  const time = until.toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  return until.toDateString() === now.toDateString() ? `今天 ${time}` : `明天 ${time}`;
}

export function shouldShowDivider(prevIso: string | null, nextIso: string): boolean {
  if (!prevIso) return true;
  const prev = Date.parse(prevIso);
  const next = Date.parse(nextIso);
  if (Number.isNaN(prev) || Number.isNaN(next)) return false;
  return next - prev >= 15 * 60_000;
}
