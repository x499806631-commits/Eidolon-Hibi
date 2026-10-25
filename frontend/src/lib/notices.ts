import { api, json } from "@/lib/api";

/** 一条通知：她要你去看的一封信，或一篇日记（GLOSSARY.md「通知」）。 */
export type Notice = {
  kind: "letter" | "diary";
  id: number;
  character_id: string;
  at: string;
};

/** 没看过的来信与日记，按时间最新在前。 */
export async function listNotices(): Promise<Notice[]> {
  return json<Notice[]>(await api("/api/notifications"));
}

/** 点开就算读过：信走信的路，日记走日记的路。 */
export async function readNotice(notice: Notice): Promise<void> {
  const path =
    notice.kind === "letter" ? `/api/letters/${notice.id}/read` : `/api/diary/${notice.id}/read`;
  await api(path, { method: "POST" });
}

/** 点开之后去哪儿：信箱那一页，或日记那一页。 */
export function noticeHref(notice: Notice): string {
  return notice.kind === "letter" ? "/letters" : "/diary";
}
