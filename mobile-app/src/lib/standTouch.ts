export type TouchPart = "head" | "cheek" | "hand" | "shoulder" | "chest";
export type Point = { x: number; y: number };
export type Body = { head: Point; radius: number; hands: Point[] };

export function partAt(at: Point, { head, radius: r, hands }: Body, chest = false): TouchPart | null {
  for (const hand of hands) {
    if (Math.hypot(at.x - hand.x, at.y - hand.y) <= r * 0.7) return "hand";
  }
  const dx = at.x - head.x;
  const dy = at.y - head.y;
  if (Math.hypot(dx, dy) <= r) return dy < -0.15 * r ? "cheek" : "head";
  const below = head.y - at.y;
  if (chest && below >= 1.5 * r && below <= 2.6 * r && Math.abs(dx) <= 0.7 * r) return "chest";
  if (below >= 1.5 * r && below <= 2.8 * r && Math.abs(dx) >= 0.8 * r && Math.abs(dx) <= 2.8 * r) return "shoulder";
  return null;
}

export const PESTER_TAPS = 4;
export const PESTER_MS = 6000;

export function isPestering(taps: readonly number[], now: number): boolean {
  return taps.filter((t) => now - t <= PESTER_MS).length >= PESTER_TAPS;
}

export type Reaction = { body: string | null; face: string | null; blush: boolean };

const BODY: Record<TouchPart | "pester", readonly string[]> = {
  head: ["touch", "shy1", "shy2", "smile2", "smile1"],
  cheek: ["surp1", "surp2", "shy1", "touch"],
  hand: ["shy1", "smile1", "touch"],
  shoulder: ["surp1", "smile1"],
  chest: ["surp1", "surp2", "shy1", "touch"],
  pester: ["anger1", "anger2", "surp1"],
};

const FACE: Record<TouchPart | "pester", readonly string[]> = {
  head: ["face_shy", "face_shy2", "face_smile", "face_smile2"],
  cheek: ["face_surp", "face_shy", "face_wait"],
  hand: ["face_shy", "face_smile", "face_smile2"],
  shoulder: ["face_surp", "face_smile", "face_wait"],
  chest: ["害羞", "慌"],
  pester: ["face_anger", "face_anger1", "face_anger2"],
};

export function reactionTo(part: TouchPart, pestered: boolean, has: (name: string) => boolean): Reaction {
  const key = pestered ? "pester" : part;
  return {
    body: BODY[key].find(has) ?? null,
    face: FACE[key].find(has) ?? null,
    blush: !pestered && part !== "shoulder" && has("cheek_red"),
  };
}
