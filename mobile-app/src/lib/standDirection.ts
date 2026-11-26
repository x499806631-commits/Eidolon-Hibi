import type { CallEvent, SegmentEmotion, SegmentPlaying, Speaking } from "@/lib/mobileCall";
import { SPEAKING } from "@/lib/mobileCall";
import { CALM, type Nod, type StandDirection } from "@/lib/standAnimations";

type SegmentAt = Pick<SegmentPlaying, "reply" | "segment">;

export type StandState = {
  textOnly: boolean;
  voicing: boolean;
  userSpeaking: boolean;
  interruptedByTyping: boolean;
  saying: (SegmentAt & { over: boolean; paced: boolean }) | null;
  judged: ReadonlyMap<string, SegmentEmotion>;
  shown: SegmentEmotion | null;
  nods: number;
  direction: StandDirection;
};

export type StandEvent =
  | CallEvent
  | { type: "typed" }
  | ({ type: "line-shown" } & SegmentAt)
  | { type: "text-only"; textOnly: boolean }
  | { type: "call-over" };

export function startingStand(textOnly: boolean): StandState {
  return {
    textOnly,
    voicing: false,
    userSpeaking: false,
    interruptedByTyping: false,
    saying: null,
    judged: new Map(),
    shown: null,
    nods: 0,
    direction: CALM,
  };
}

export function directStand(state: StandState, event: StandEvent): StandState {
  return withSpeakingAndLooking(moved(state, event));
}

export function directionOf(state: StandState): StandDirection {
  return state.direction;
}

function moved(state: StandState, event: StandEvent): StandState {
  if (isSpeaking(event)) return onSpeaking(state, event);
  switch (event.type) {
    case "segment-playing":
    case "line-shown":
      return startSaying(state, event, event.type === "line-shown");
    case "emotion":
      return onEmotion(state, event);
    case "user":
      return { ...state, saying: state.saying && { ...state.saying, over: true } };
    case "typed":
      return state.voicing ? { ...state, interruptedByTyping: true } : state;
    case "text-only":
      return { ...state, textOnly: event.textOnly };
    case "call-over":
      return { ...startingStand(state.textOnly), nods: state.nods };
    default:
      return state;
  }
}

function onSpeaking(state: StandState, { type }: Speaking): StandState {
  const { saying } = state;
  switch (type) {
    case "bot-started-speaking":
      return {
        ...state,
        voicing: true,
        interruptedByTyping: false,
        saying: saying && { ...saying, over: false },
      };
    case "bot-stopped-speaking":
      return { ...state, voicing: false, saying: saying && { ...saying, over: true } };
    case "user-started-speaking":
      return { ...state, userSpeaking: true };
    case "user-stopped-speaking":
      return nodded({ ...state, userSpeaking: false }, "yes");
  }
}

function nodded(state: StandState, kind: Nod["kind"]): StandState {
  const nods = state.nods + 1;
  return { ...state, nods, direction: { ...state.direction, nod: { kind, id: nods } } };
}

function startSaying(state: StandState, at: SegmentAt, paced: boolean): StandState {
  const { saying } = state;
  if (saying && !follows(at, saying)) return state;
  const emotion = state.judged.get(key(at));
  const judged = new Map([...state.judged].filter(([, later]) => follows(later, at)));
  const next = { ...state, judged, saying: { reply: at.reply, segment: at.segment, over: false, paced } };
  return emotion ? showEmotion(next, emotion) : next;
}

function onEmotion(state: StandState, emotion: SegmentEmotion): StandState {
  const { saying, shown } = state;
  if (!saying || follows(emotion, saying)) {
    return { ...state, judged: new Map(state.judged).set(key(emotion), emotion) };
  }
  if (saying.over || emotion.reply !== saying.reply) return state;
  const current = emotion.segment === saying.segment;
  if (current || (saying.paced && (!shown || follows(emotion, shown)))) {
    return showEmotion(state, emotion);
  }
  return state;
}

function showEmotion(state: StandState, judged: SegmentEmotion): StandState {
  const { emotion, segment, nod } = judged;
  const { direction } = state;
  const mood = emotion === "calm" && segment > 0 ? direction.mood : emotion;
  const shown = { ...state, shown: judged, direction: { ...direction, mood } };
  return nod ? nodded(shown, nod) : shown;
}

function withSpeakingAndLooking(state: StandState): StandState {
  const speaking = state.voicing && !state.textOnly;
  const looking = state.userSpeaking || (state.interruptedByTyping && !state.voicing);
  if (speaking === state.direction.speaking && looking === state.direction.looking) return state;
  return { ...state, direction: { ...state.direction, speaking, looking } };
}

function key({ reply, segment }: SegmentAt): string {
  return `${reply}:${segment}`;
}

function follows(a: SegmentAt, b: SegmentAt): boolean {
  return a.reply > b.reply || (a.reply === b.reply && a.segment > b.segment);
}

function isSpeaking(event: StandEvent): event is Speaking {
  return (SPEAKING as readonly string[]).includes(event.type);
}
