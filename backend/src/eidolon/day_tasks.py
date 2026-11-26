"""This fork's daily tasks (GLOSSARY.md「每日任务」): 「今天能做点什么？」. A pool of small things to do
(`POOL`), three of them each day (`PER_DAY`), each giving `DRAWS` draw chances once done.

Which three is worked out, not kept: from the user and the day (`picked`), among those the
user can do with what the deployer and they have on (`Needs`), so that any day's, yesterday's
too, is known whether or not the user came that day (GLOSSARY.md「叶月补领」). Once a day the
user may swap one of them for the next in the day's order (`swap`); that alone is kept.

A task is done by turns and gifts as the day's counts reach its goal, or by things the user
does as they are told (`Happenings.did`): each kept once a day by its name, some with whom it
was with (`talked:<id>`), counted apart."""

import hashlib
import sqlite3
from collections.abc import Callable, Collection, Mapping
from dataclasses import dataclass
from datetime import date
from typing import Literal

PER_DAY = 3
"""How many tasks a day gives."""
DRAWS = 2
"""How many draw chances each gives, once done."""

Need = Literal["letters", "diary", "schedules", "keepsakes", "calls"]
"""What a task needs on, by the deployer and the user, to be done at all."""

Needs = Callable[[sqlite3.Connection, str], Collection[Need]]
"""What the user has on of what tasks need, read through the connection given."""


@dataclass(frozen=True)
class DayTask:
    """A task: done as the day's turns, gifts, or things done of `event` reach `goal`."""

    id: str
    counts: Literal["turns", "gifts", "event"]
    goal: int = 1
    event: str | None = None
    """What is done towards it, as told; `talked` counts whom with, each once."""
    needs: Need | None = None

    @property
    def draws(self) -> int:
        """How many draw chances it gives once done (`DRAWS`)."""
        return DRAWS


POOL: tuple[DayTask, ...] = (
    DayTask("one_turn", "turns"),
    DayTask("ten_turns", "turns", 10),
    DayTask("talk_three", "event", 3, event="talked"),
    DayTask("talk_while", "event", event="talked_after_while"),
    DayTask("one_gift", "gifts"),
    DayTask("gift_liked", "event", event="gift_liked"),
    DayTask("call", "event", event="call", needs="calls"),
    DayTask("read_letter", "event", event="letter_read", needs="letters"),
    DayTask("read_diary", "event", event="diary_read", needs="diary"),
    DayTask("view_map", "event", event="view_map", needs="schedules"),
    DayTask("encounter", "event", event="encounter", needs="schedules"),
    DayTask("focus", "event", event="focus"),
    DayTask("view_keepsakes", "event", event="view_keepsakes", needs="keepsakes"),
    DayTask("view_home", "event", event="view_home"),
    DayTask("view_calendar", "event", event="view_calendar"),
)
"""Every task there is: the day's are three of them."""

BY_ID: Mapping[str, DayTask] = {t.id: t for t in POOL}

FROM_THE_BROWSER = frozenset({"view_map", "view_keepsakes", "view_home", "view_calendar", "focus"})
"""What the browser may say the user did; the rest the backend tells as it happens."""

AFTER_A_WHILE_DAYS = 3
"""How long since they were last in touch makes talking to her `talked_after_while`."""


def order_of(user_id: str, day: date) -> list[DayTask]:
    """Every task, in the order the day draws them for the user: the same each time asked."""
    seed = f"{user_id}:{day.isoformat()}"
    return sorted(POOL, key=lambda t: hashlib.sha256(f"{seed}:{t.id}".encode()).hexdigest())


FIXED: tuple[str, ...] | None = None
"""The tasks every day gives, in order, instead of drawing them: the original's three, for its
tests (conftest)."""


def every_id() -> tuple[str, ...]:
    """Every task a day may give, in the pool's order."""
    return FIXED if FIXED is not None else tuple(t.id for t in POOL)


def picked(
    db: sqlite3.Connection, user_id: str, day: date, has: Collection[Need]
) -> list[DayTask]:
    """The user's tasks of `day`: the first `PER_DAY` they can do in the day's order, with
    the one they swapped, if they did, for the next of those after them."""
    if FIXED is not None:
        return [BY_ID[t] for t in FIXED]
    able = [t for t in order_of(user_id, day) if t.needs is None or t.needs in has]
    chosen = able[:PER_DAY]
    swapped = _swapped(db, user_id, day)
    if swapped is not None:
        out, into = swapped
        chosen = [BY_ID[into] if t.id == out and into in BY_ID else t for t in chosen]
    return chosen


def swap_for(
    db: sqlite3.Connection, user_id: str, day: date, has: Collection[Need], task_id: str
) -> DayTask | None:
    """Swap the user's task `task_id` of `day` for the next they can do in the day's order,
    once a day, through `db`: the task swapped in; None if they swapped already, or it is
    not one of the day's, or there is none to swap in."""
    if _swapped(db, user_id, day) is not None:
        return None
    chosen = picked(db, user_id, day, has)
    if task_id not in {t.id for t in chosen}:
        return None
    able = [t for t in order_of(user_id, day) if t.needs is None or t.needs in has]
    rest = [t for t in able if t not in chosen]
    if not rest:
        return None
    db.execute(
        "INSERT INTO day_task_swaps (user_id, day, out_task, in_task) VALUES (?, ?, ?, ?)",
        (user_id, day.isoformat(), task_id, rest[0].id),
    )
    return rest[0]


def can_swap(db: sqlite3.Connection, user_id: str, day: date) -> bool:
    return _swapped(db, user_id, day) is None


def _swapped(db: sqlite3.Connection, user_id: str, day: date) -> tuple[str, str] | None:
    row = db.execute(
        "SELECT out_task, in_task FROM day_task_swaps WHERE user_id = ? AND day = ?",
        (user_id, day.isoformat()),
    ).fetchone()
    return (row[0], row[1]) if row else None


def did(db: sqlite3.Connection, user_id: str, day: date, event: str) -> None:
    """Keep that the user did `event` on `day`, once, through `db`."""
    db.execute(
        "INSERT OR IGNORE INTO day_task_events (user_id, day, event) VALUES (?, ?, ?)",
        (user_id, day.isoformat(), event),
    )


def events_of(db: sqlite3.Connection, user_id: str, day: date) -> list[str]:
    return [
        row[0] for row in db.execute(
            "SELECT event FROM day_task_events WHERE user_id = ? AND day = ?",
            (user_id, day.isoformat()),
        )
    ]


def event_count(task: DayTask, events: Collection[str]) -> int:
    """How far the day's `events` take an event task: `talked` counts whom with."""
    if task.event is None:
        return 0
    return sum(1 for e in events if e == task.event or e.startswith(f"{task.event}:"))


SCHEMA = """
-- This fork's daily tasks (GLOSSARY.md「每日任务」): what each user did each day towards them,
-- each once by its name, and the one task a day they swapped, if they did.
CREATE TABLE IF NOT EXISTS day_task_events (
    user_id TEXT NOT NULL REFERENCES users(id),
    day TEXT NOT NULL,
    event TEXT NOT NULL,
    PRIMARY KEY (user_id, day, event)
);
CREATE TABLE IF NOT EXISTS day_task_swaps (
    user_id TEXT NOT NULL REFERENCES users(id),
    day TEXT NOT NULL,
    out_task TEXT NOT NULL,
    in_task TEXT NOT NULL,
    PRIMARY KEY (user_id, day)
);
"""
