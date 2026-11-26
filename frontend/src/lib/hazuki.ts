import { api, json } from "@/lib/api";

/**
 * 叶月补领（GLOSSARY.md「叶月补领」）：昨天没做完的每日任务有哪几项、补上能拿几次抽奖、
 * 她要拿走背包里的哪件礼物当跑腿费（背包空了是 null）、今天补过没有、现在能不能请她。
 */
export type CatchUpState = { missed: string[]; draws: number; gift: string | null; done: boolean; can: boolean };

/** 她补完之后：她说的几句话、补了哪几项、给了几次抽奖、拿走了什么。 */
export type CaughtUp = { said: { ja: string; zh: string }[]; tasks: string[]; draws: number; gift: string };

export async function getCatchUp(): Promise<CatchUpState> {
  return json(await api("/api/hazuki/make-up"));
}

/** 请她补上昨天的任务：一天一次，拿走一件最普通的礼物，她一定会吐槽。 */
export async function askCatchUp(): Promise<CaughtUp> {
  return json(await api("/api/hazuki/make-up", { method: "POST" }));
}
