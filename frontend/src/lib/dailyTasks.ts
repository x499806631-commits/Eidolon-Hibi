// 每日任务（GLOSSARY.md「每日任务」）：礼物页抽奖台下面那一节「今天能做点什么？」怎么显示。每天从任务池里抽三项，
// 做完一项自动得到抽奖次数，每天北京时间 0 点换新，一天能换掉一项；哪几项、门槛和奖励都由后端给，这里只管写成几行字。

import { copy } from "@/i18n";
import { api, json } from "@/lib/api";

/** 一项任务：做完没有、做到哪了（不超过目标）、目标、做完给几次抽奖。 */
export type DailyTask = {
  id: string;
  done: boolean;
  progress: number;
  goal: number;
  draws: number;
  /** 一张随机券（纯聊天 +6 那条任务）：那时候 `draws` 是 0。 */
  tickets?: number;
};

/** 读礼物状态接口给的今天的每日任务、换新的时刻（ISO，下一个北京时间 0 点），和今天还能不能换一项。 */
export type DailyTasks = { tasks: DailyTask[]; renews_at: string; can_swap?: boolean };

/** 没做完的一项旁边一步到能做它的地方：「去对话」去对话列表，「挑一件」滚到我的礼物，其余各去那一页。 */
export type DailyTaskAction = "converse" | "pick" | "map" | "letters" | "diary" | "keepsakes" | "home" | "calendar";

/** 每一项旁边去哪儿；不认识的一项不带。 */
const ACTIONS: Record<string, DailyTaskAction> = {
  one_turn: "converse",
  ten_turns: "converse",
  talk_three: "converse",
  talk_while: "converse",
  call: "converse",
  focus: "converse",
  one_gift: "pick",
  gift_liked: "pick",
  read_letter: "letters",
  read_diary: "diary",
  view_map: "map",
  encounter: "map",
  view_keepsakes: "keepsakes",
  view_home: "home",
  view_calendar: "calendar",
};

/** 一项的名字（叶月补领那里也用）；不认识的用 id。 */
export function dayTaskName(id: string): string {
  return copy.gifts.dailyTasks.names[id] ?? id;
}

/** 只有前端看得到的那几件事（看地图、纪念品柜、家、日历，和她一起专心）：做了告诉后端，算进今天的任务。 */
export type BrowserEvent = "view_map" | "view_keepsakes" | "view_home" | "view_calendar" | "focus";

export async function didToday(event: BrowserEvent): Promise<void> {
  await api("/api/day-tasks/did", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ event }),
  }).catch(() => undefined);
}

/** 今天来过了：算进「每来三天一张自选券」，叶月也可能趁机调侃一句。失败了不打扰。 */
export async function cameToday(): Promise<void> {
  await api("/api/visits", { method: "POST" }).catch(() => undefined);
}

/** 把今天的一项换成别的（一天一次）：换完的今天的任务。 */
export async function swapTask(taskId: string): Promise<DailyTasks> {
  return json(
    await api("/api/day-tasks/swap", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ task_id: taskId }),
    }),
  );
}

/** 那一节的一行：名字、打勾没有、没做完且目标不止 1 时的进度（「3/10」）、右边的「抽奖 ×1」、旁边的按钮（没有是 null）。 */
export type DailyTaskRow = {
  id: string;
  name: string;
  isDone: boolean;
  progress: string | null;
  reward: string;
  action: DailyTaskAction | null;
};

/** 那一节：都做完了没有（做完了整节收成一行）、标题旁做完几项（「1/3」）、右边换新的时刻、每项一行。 */
export type DailyTasksView = {
  isAllDone: boolean;
  count: string;
  renews: string;
  rows: DailyTaskRow[];
  /** 今天还能换掉一项（没做完的那几项旁边带「换一个」）。 */
  canSwap: boolean;
};

/**
 * 每日任务那一节怎么显示；`next` 是 `nextDrawText` 写好的换新时刻，`hasGifts` 是背包里有没有礼物（没有时不带「挑一件」）。后端给了不认识的一项也照样列出，名字用 id。
 */
export function dailyTasksView(daily: DailyTasks, next: string, hasGifts: boolean): DailyTasksView {
  const t = copy.gifts.dailyTasks;
  const done = daily.tasks.filter((task) => task.done).length;
  return {
    isAllDone: daily.tasks.length > 0 && done === daily.tasks.length,
    count: t.of(done, daily.tasks.length),
    renews: t.renews(next),
    rows: daily.tasks.map((task) => ({
      id: task.id,
      name: dayTaskName(task.id),
      isDone: task.done,
      progress: !task.done && task.goal > 1 ? t.of(task.progress, task.goal) : null,
      reward: task.tickets ? t.rewardTicket : t.reward(task.draws),
      action: task.done ? null : actionOf(task.id, hasGifts),
    })),
    canSwap: Boolean(daily.can_swap),
  };
}

function actionOf(id: string, hasGifts: boolean): DailyTaskAction | null {
  const action = ACTIONS[id] ?? null;
  return action === "pick" && !hasGifts ? null : action;
}

/** 到账里做完的那几项（`done` 是 id）当场记成做完，不等重读礼物状态。 */
export function withDone(daily: DailyTasks, done: readonly string[]): DailyTasks {
  return {
    ...daily,
    tasks: daily.tasks.map((task) => (done.includes(task.id) ? { ...task, done: true, progress: task.goal } : task)),
  };
}
