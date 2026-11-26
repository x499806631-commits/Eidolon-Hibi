// Adapted from eidolon-sc/frontend/src/lib/conversationLog.ts for the mobile companion.

import type {
  AffinityChange,
  ConversationEvent,
  EventKind,
  OutingCard,
  Photo,
  PhotoStatus,
  Recorded,
  Segment,
  TurnEvent,
} from "@/lib/mobileApi";

export type Entry =
  | { kind: "user"; key: string; text: string; at: string }
  | {
      kind: "event";
      key: string;
      event: EventKind;
      at: string;
      gift: string | null;
      keepsakeId: number | null;
      affinity: AffinityChange | null;
      outing?: OutingCard | null;
    }
  | {
      kind: "character";
      key: string;
      segments: Segment[];
      pending: boolean;
      at: string;
      affinity: AffinityChange | null;
      photo: Photo | null;
      photosUsedUp?: string;
      reachOut?: true;
      appealed?: true;
    };

export type Turn = { confirmed: boolean; userKey: string; replyKey: string };

export type ConversationLog = { entries: Entry[]; turn: Turn | null };

export type LogAction =
  | { type: "loaded"; messages: Recorded[] }
  | { type: "submitted"; text: string; at: string }
  | (Extract<TurnEvent, { type: "user" }> & { at: string })
  | Exclude<TurnEvent, { type: "user" }>
  | { type: "interrupted" }
  | { type: "event"; event: ConversationEvent }
  | { type: "photo-status"; id: string; status: PhotoStatus };

export const emptyLog: ConversationLog = { entries: [], turn: null };

export function readableKey(entry: Entry): string | null {
  if (entry.kind !== "character" || entry.pending || entry.segments.length === 0) return null;
  return /^[mr]\d+$/.test(entry.key) ? entry.key : null;
}

export function pendingPhotos(log: ConversationLog): string[] {
  return log.entries.flatMap((e) =>
    e.kind === "character" && e.photo?.status === "pending" ? [e.photo.id] : [],
  );
}

export function conversationLog(log: ConversationLog, action: LogAction): ConversationLog {
  switch (action.type) {
    case "loaded":
      return { entries: action.messages.filter((m) => !isBlankUserMessage(m)).map(toEntry), turn: null };
    case "submitted":
      return opened(withoutTurn(log), action.text, action.at, false);
    case "user":
      if (log.turn && !log.turn.confirmed) {
        return { ...log, turn: { ...log.turn, confirmed: true } };
      }
      return opened(withoutTurn(log), action.text, action.at, true);
    case "photo": {
      const turn = log.turn;
      if (!turn) return log;
      const photo = { id: action.id, status: action.status, reason: null };
      return { ...log, entries: replaced(log.entries, turn.replyKey, (e) => withPhoto(e, photo)) };
    }
    case "delta": {
      const turn = log.turn;
      if (!turn) return log;
      return { ...log, entries: replaced(log.entries, turn.replyKey, (e) => withDelta(e, action)) };
    }
    case "photos-used-up": {
      const turn = log.turn;
      if (!turn) return log;
      const usedUp = (e: Entry): Entry =>
        e.kind === "character" ? { ...e, photosUsedUp: action.retry_at } : e;
      return { ...log, entries: replaced(log.entries, turn.replyKey, usedUp) };
    }
    case "done": {
      const turn = log.turn;
      if (!turn) return log;
      const reply = toEntry(action.message);
      const entries = replaced(log.entries, turn.replyKey, (e) =>
        withUsedUp(withPhoto(reply, settledOf(e, reply)), e),
      );
      return { entries: action.ended ? [...entries, toEntry(action.ended)] : entries, turn: null };
    }
    case "error":
    case "interrupted":
      return withoutTurn(log);
    case "event":
      return { ...log, entries: [...log.entries, toEntry(action.event)] };
    case "photo-status": {
      if (action.status.status === "pending") return log;
      const photo = { id: action.id, ...action.status };
      const entries = log.entries.map((e) =>
        e.kind === "character" && e.photo?.id === action.id && e.photo.status === "pending"
          ? withPhoto(e, photo)
          : e,
      );
      return { ...log, entries };
    }
  }
}

function opened(log: ConversationLog, text: string, at: string, confirmed: boolean): ConversationLog {
  const position = log.entries.length;
  const turn = { confirmed, userKey: `new-${position}`, replyKey: `new-${position + 1}` };
  return {
    entries: [
      ...log.entries,
      ...(text ? [{ kind: "user" as const, key: turn.userKey, text, at }] : []),
      {
        kind: "character",
        key: turn.replyKey,
        segments: [],
        pending: true,
        at,
        affinity: null,
        photo: null,
      },
    ],
    turn,
  };
}

function withoutTurn(log: ConversationLog): ConversationLog {
  const turn = log.turn;
  if (!turn) return log;
  return {
    entries: log.entries.filter((e) => e.key !== turn.userKey && e.key !== turn.replyKey),
    turn: null,
  };
}

function replaced(entries: Entry[], key: string, update: (entry: Entry) => Entry): Entry[] {
  return entries.map((entry) => (entry.key === key ? update(entry) : entry));
}

function withPhoto(entry: Entry, photo: Photo | null): Entry {
  return entry.kind === "character" ? { ...entry, photo } : entry;
}

function withUsedUp(recorded: Entry, shown: Entry): Entry {
  return recorded.kind === "character" && shown.kind === "character" && shown.photosUsedUp
    ? { ...recorded, photosUsedUp: shown.photosUsedUp }
    : recorded;
}

function settledOf(shown: Entry, recorded: Entry): Photo | null {
  const photo = recorded.kind === "character" ? recorded.photo : null;
  const before = shown.kind === "character" ? shown.photo : null;
  return before && photo && before.id === photo.id && before.status !== "pending" ? before : photo;
}

function withDelta(entry: Entry, event: TurnEvent & { type: "delta" }): Entry {
  if (entry.kind !== "character") return entry;
  const segments = [...entry.segments];
  const current = segments[event.segment] ?? { ja: "", zh: "" };
  segments[event.segment] = { ...current, [event.lang]: current[event.lang] + event.text };
  return { ...entry, segments };
}

function isBlankUserMessage(message: Recorded): boolean {
  return !("type" in message) && message.role === "user" && !message.text;
}

function toEntry(message: Recorded): Entry {
  if ("type" in message && message.type === "reach_out") {
    return {
      kind: "character",
      key: `r${message.id}`,
      segments: message.segments,
      pending: false,
      at: message.created_at,
      affinity: null,
      photo: message.photo ?? null,
      reachOut: true,
    };
  }
  if ("type" in message) {
    return {
      kind: "event",
      key: `e${message.id}`,
      event: message.kind,
      at: message.created_at,
      gift: message.gift_name ?? null,
      keepsakeId: message.keepsake_id ?? null,
      affinity: message.affinity,
      ...(message.outing ? { outing: message.outing } : {}),
    };
  }
  return message.role === "user"
    ? { kind: "user", key: `m${message.id}`, text: message.text ?? "", at: message.created_at }
    : {
        kind: "character",
        key: `m${message.id}`,
        segments: message.segments,
        pending: false,
        at: message.created_at,
        affinity: message.affinity,
        photo: message.photo ?? null,
        ...(message.appealed ? { appealed: true as const } : {}),
      };
}
