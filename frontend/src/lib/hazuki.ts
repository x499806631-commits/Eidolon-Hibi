import { api, json } from "@/lib/api";

/** 页首那个键要显示的：她的好感够不够免券、还有几张拜托券、今天做完没有、能不能点。 */
export type ErrandState = { free: boolean; tickets: number; done: boolean; can: boolean };

/** 她做完之后的回报：她说的那几句话、拿到了几次抽奖和哪些券（券的中文名）。 */
export type ErrandDone = { said: { ja: string; zh: string }[]; draws: number; tickets: string[]; free: boolean };

export async function getErrandState(): Promise<ErrandState> {
  return json(await api("/api/hazuki/errand"));
}

/** 请她把今天的每日任务全做完（GLOSSARY.md「叶月的事务」）：一次，做过的今天不能再做。 */
export async function askErrand(): Promise<ErrandDone> {
  return json(await api("/api/hazuki/errand", { method: "POST" }));
}
