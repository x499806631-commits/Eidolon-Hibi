"""What happens between the user and the characters, as it happens (GLOSSARY.md「每日任务」):
a turn recorded, typed or in a call alike, and a gift given, each with the tier it leaves her
affinity in; a call that connected ended; and drawing. Each is kept here once, a gift given,
a call kept and drawing here altogether, and whatever it counts towards is kept and rewarded
with it: today's daily tasks, turns and gifts alone, and the achievements (`achievements`).

The daily tasks are three of a pool each day (`day_tasks`, this fork), the day in Beijing
wherever the user is (`affinity.day_of`), by the clock as each happens: what was done the day
before counts not, but what was not done then may be made up for once, a day late
(`make_up`, GLOSSARY.md「叶月补领」). Each done gives its draw chances through the gifts (`Gifts.reward`), once a day, in the
same transaction as what was done is kept, so that two done at once are rewarded once. So
does each achievement's stage unlocked, and each character complete.

The achievements were worked out once as they launched, from what was recorded before
(`achievements.launch`): rewarded open or not, logged, with no activity record.

Only what is told here counts: a turn refused or failed is never recorded, so never told; a
data package's turns and gifts are put in the database, not told; deleting a past
conversation takes nothing back. Nothing is kept while affinity and gifts are closed
(`LiveConfig.affinity_on`); what was kept before stays. What happened is kept in the same
transaction as the turn, the gift, the call or the draw it was told of: keeping it failing,
none of them is kept either (ADR-0028).

Each task done, once its reward is given, has an activity record (`ActivityLog.daily_task_done`)
for the dashboard to count, and so has each stage unlocked and each character complete
(`ActivityLog.achievement_unlocked`, `ActivityLog.character_complete`): written apart, once
what it records is kept, writing them failing is only logged.

Each user's progress today and with the achievements is theirs, deleted with them
(`database.USER_DATA`), and goes in no data package."""

import logging
import sqlite3
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from datetime import date, datetime
from datetime import timedelta

from eidolon import achievements, day_tasks
from eidolon.achievements import Completed, Hers, Progress, Tally, Unlocked
from eidolon.activity import ActivityLog
from eidolon.affinity import Tier, day_of, next_day
from eidolon.day_tasks import DayTask, Needs
from eidolon.clock import Clock
from eidolon.data_access import Database
from eidolon.gifts import HAZUKI_TICKET, Drawn, Given, Gifts, Reward
from eidolon.hazuki import HAZUKI
from eidolon.store import keep_call

log = logging.getLogger(__name__)

_SCHEMA = """
-- One row per user who has done anything towards a daily task: the day it was last on
-- (`affinity.day_of`), and how many turns and gifts that day.
CREATE TABLE IF NOT EXISTS daily_task_progress (
    user_id TEXT PRIMARY KEY REFERENCES users(id),
    day TEXT NOT NULL,
    turns INTEGER NOT NULL,
    gifts INTEGER NOT NULL,
    warm REAL NOT NULL DEFAULT 0,
    warm_with TEXT
);
-- One row each day the user had yesterday's daily tasks made up for (GLOSSARY.md「叶月补领」).
CREATE TABLE IF NOT EXISTS day_task_make_ups (
    user_id TEXT NOT NULL REFERENCES users(id),
    day TEXT NOT NULL,
    made_up_at TEXT NOT NULL,
    PRIMARY KEY (user_id, day)
);
"""


@dataclass(frozen=True)
class Counts:
    """What a user did in a day that daily tasks count: turns and gifts given."""

    turns: int
    gifts: int
    warm: float = 0.0
    """The most any one of them has been warmed towards today by turns alone."""
    warm_with: str | None = None
    """Whose that was, if anyone's."""

    def __add__(self, other: "Counts") -> "Counts":
        return Counts(
            self.turns + other.turns,
            self.gifts + other.gifts,
            max(self.warm, other.warm),
            self.warm_with or other.warm_with,
        )


DAILY_TASKS: tuple[DayTask, ...] = day_tasks.POOL
"""Every daily task there is (`day_tasks.POOL`): the day's are three of them."""


def progress_of(task: DayTask, counts: Counts, events: list[str]) -> int:
    """How far the day's `counts` and `events` take `task`, past its goal or not."""
    if task.counts == "turns":
        return counts.turns
    if task.counts == "gifts":
        return counts.gifts
    return day_tasks.event_count(task, events)


@dataclass(frozen=True)
class Rewarded:
    """What something the user did was rewarded with: draw chances, choice tickets, the daily
    tasks it did, the achievements' stages it unlocked and the characters it completed; and
    when, by the time the rewards are kept by, for the browser to tell what it has seen."""

    draws: int
    choices: int
    """Choice tickets given with it (GLOSSARY.md「自选券」): a character complete gives one."""
    daily_tasks: list[str]
    rewarded_at: datetime
    achievements: list[Unlocked] = field(default_factory=list)
    completed: list[Completed] = field(default_factory=list)
    tickets: list[str] = field(default_factory=list)
    hazuki_unlocked: bool = False
    """Whether the office clerk's ticket came with it, first time she was close enough."""
    """The tickets given with it, by kind, as the day's tasks came to them."""
    warm_with: str | None = None
    """Who warmed towards the user enough to call for one of them, if that is why."""

    def shown(self) -> dict:
        """As the browser is told it."""
        return {
            "draws": self.draws,
            "choices": self.choices,
            "daily_tasks": self.daily_tasks,
            "achievements": [u.shown() for u in self.achievements],
            "completed": [c.shown() for c in self.completed],
            "rewarded_at": self.rewarded_at.isoformat(),
        }


@dataclass(frozen=True)
class DailyTasks:
    """How far the user is with today's daily tasks, and when they begin again."""

    progress: list[tuple[DayTask, float]]
    """Each task, and how far towards its goal, no further than it."""
    renews_at: datetime
    can_swap: bool = False
    """Whether the user may still swap one of today's for another (once a day)."""

    def shown(self) -> dict:
        """As the browser is told it."""
        return {
                "tasks": [
                {
                    "id": t.id, "done": p >= t.goal, "progress": p, "goal": t.goal,
                    "draws": t.draws,
                }
                for t, p in self.progress
            ],
            "renews_at": self.renews_at.isoformat(),
            "can_swap": self.can_swap,
        }


class Happenings:
    """What happens between users and characters, kept in the database next to the gifts
    they are rewarded with. What a turn, a gift, a call or a draw counts towards is kept and
    rewarded in the transaction the turn, the gift, the call or the draw is kept in, with it
    or not at all: a turn's is a body of the write task the turn is recorded in
    (`turn_recorded`); giving a gift, keeping a call and drawing are each such a task here
    (`give`, `call_ended`, `draw`)."""

    def __init__(
        self,
        db: Database,
        clock: Clock,
        is_open: Callable[[], bool],
        gifts: Gifts,
        activity: ActivityLog,
        needs: Needs = lambda _db, _user: (),
    ) -> None:
        """`is_open` tells whether affinity and gifts are open now; `needs`, what the user has
        on of what daily tasks need (`day_tasks.Needs`)."""
        self._needs = needs
        self._db = db
        self._clock = clock
        self._is_open = is_open
        self._gifts = gifts
        self._activity = activity
        db.prepare(_open)
        self._unlocked_listeners: list[Callable[[str], Awaitable[None]]] = []
        self._launch()

    @property
    def open(self) -> bool:
        """Whether affinity and gifts are open now, so that what happens is kept towards
        them: told on the event loop, before handing in the write task it is kept in
        (`turn_recorded`)."""
        return self._is_open()

    def _launch(self) -> None:
        """Reward everyone, once ever, for how far they had come before the achievements
        launched, open or not: no activity record, as it did not happen now."""
        what: dict[tuple[str, str], Unlocked | Completed] = {}
        """Each stage unlocked or character completed, by the user and key it is rewarded
        by."""
        launched = False

        def due(db: sqlite3.Connection, now: datetime) -> list[tuple[str, Reward]]:
            nonlocal launched
            unlocked = achievements.launch(db, now)
            launched = unlocked is not None
            what.update({(u, r.key): w for u, (r, w) in unlocked or []})
            return [(u, r) for u, (r, _) in unlocked or []]

        given = self._db.prepare(self._gifts.reward_everyone, due)
        if launched:
            log.info(
                "achievements launched: %d users, %d stages, %d draw chances, %d choice tickets",
                len({u for u, _ in given}),
                sum(isinstance(what[u, r.key], Unlocked) for u, r in given),
                sum(r.draws for _, r in given),
                sum(r.choices for _, r in given),
            )

    def turn_recorded(
        self,
        db: sqlite3.Connection,
        user_id: str,
        character_id: str,
        tier: Tier | None,
        open: bool,
    ) -> Rewarded | None:
        """A turn of the user's with the character is recorded, now, leaving her affinity in
        `tier` (None if not known), through `db`, in the transaction it is recorded in, while
        affinity and gifts are `open` or not, as `open` told as it was handed in: what it is
        rewarded with; None if nothing. Its activity records are `write_records`'s."""
        if not open:
            return None
        return self._happened(db, user_id, character_id, Counts(turns=1, gifts=0), tier=tier)

    async def give(
        self, user_id: str, gift_id: str, character_id: str
    ) -> tuple[Given, Rewarded | None]:
        """Give the character one of the gift (`Gifts.give`), and keep it towards the daily
        tasks and the achievements, in one transaction: what giving it did, and what it was
        rewarded with (None if nothing). Raises GiftsClosed if gifts are not open,
        NoSuchCharacter for no such character, NoneLeft if the user has none of it."""
        await self._gifts.refuse_unless_open()
        self._gifts.refuse_unknown(gift_id, character_id)
        given, rewarded = await self._db.write(self._give, user_id, gift_id, character_id)
        await self.write_records(user_id, rewarded)
        if rewarded is not None and rewarded.hazuki_unlocked:
            for tell in self._unlocked_listeners:
                try:
                    await tell(user_id)
                except Exception:
                    log.exception("telling of her being close enough failed")
        await self._gifts.after_giving(user_id, character_id, gift_id, given)
        return given, rewarded

    async def call_ended(
        self,
        conversation_id: str,
        user_id: str,
        character_id: str,
        connected_at: datetime,
        seconds: float,
    ) -> Rewarded | None:
        """A call of the user's with the character in the conversation, that connected at
        `connected_at`, ended, now, having lasted `seconds` once it had: kept for stats
        (`store.keep_call`) and towards the achievements, in one transaction; what it was
        rewarded with, None if nothing, or if the conversation is gone meanwhile."""
        rewarded = await self._db.write(
            self._call_ended,
            conversation_id, user_id, character_id, connected_at, seconds, self.open,
        )
        await self.write_records(user_id, rewarded)
        return rewarded

    async def draw(self, user_id: str, *, all: bool = False) -> tuple[Drawn, Rewarded | None]:
        """Draw once, or every chance if `all` (`Gifts.draw`), and keep it towards the
        achievements, in one transaction: what drawing gave, and what it was rewarded with
        (None if nothing). Raises GiftsClosed if gifts are not open, NoDraws if there are no
        chances to draw."""
        await self._gifts.refuse_unless_open()
        drawn, rewarded = await self._db.write(self._draw, user_id, all)
        await self.write_records(user_id, rewarded)
        return drawn, rewarded

    async def write_records(self, user_id: str, rewarded: Rewarded | None) -> None:
        """Write the activity records of what the user was `rewarded` for, once it is kept:
        each daily task done, each stage unlocked and each character complete, each a write
        task of its own, apart from what it records; failing, only logged. Only what happens
        is recorded: those the launch works out from before it are rewarded without coming
        here."""
        if rewarded is None:
            return
        at = rewarded.rewarded_at
        for task in rewarded.daily_tasks:
            await self._activity.daily_task_done(user_id, task, at)
        for stage in rewarded.achievements:
            await self._activity.achievement_unlocked(
                user_id, stage.character_id, stage.achievement, stage.stage, at
            )
        for complete in rewarded.completed:
            await self._activity.character_complete(user_id, complete.character_id, at)

    async def daily_tasks(self, user_id: str) -> DailyTasks | None:
        """How far the user is with today's daily tasks; None while closed."""
        if not self._is_open():
            return None
        now = self._clock()
        return await self._db.read(self._daily_tasks, user_id, now)

    def _daily_tasks(self, db: sqlite3.Connection, user_id: str, now: datetime) -> DailyTasks:
        today = day_of(now)
        counts = _counts(db, user_id, today)
        events = day_tasks.events_of(db, user_id, today)
        rewarded = _rewarded_tasks(db, user_id, today)
        return DailyTasks(
            [
                (t, t.goal if t.id in rewarded else min(progress_of(t, counts, events), t.goal))
                for t in day_tasks.picked(db, user_id, today, self._needs(db, user_id))
            ],
            next_day(now),
            day_tasks.can_swap(db, user_id, today),
        )

    async def swap(self, user_id: str, task_id: str) -> DailyTasks | None:
        """Swap one of today's tasks for another, once a day: today's tasks then; None if it
        could not be swapped."""
        if not self._is_open():
            return None
        now = self._clock()

        def body(db: sqlite3.Connection) -> DailyTasks | None:
            if day_tasks.swap_for(
                db, user_id, day_of(now), self._needs(db, user_id), task_id
            ) is None:
                return None
            return self._daily_tasks(db, user_id, now)

        return await self._db.write(body)

    async def did(self, user_id: str, event: str) -> Rewarded | None:
        """The user did `event` (`day_tasks`), now: kept towards today's tasks and rewarded
        if it does one, in one transaction; what it was rewarded with, None if nothing."""
        if not self._is_open():
            return None
        rewarded = await self._db.write(
            lambda db: self._happened(db, user_id, None, Counts(0, 0), events=[event])
        )
        await self.write_records(user_id, rewarded)
        return rewarded

    async def missed_yesterday(self, user_id: str) -> list[DayTask]:
        """Yesterday's tasks the user was not rewarded for, whether or not they came."""
        yesterday = day_of(self._clock()) - timedelta(days=1)
        return await self._db.read(self._missed, user_id, yesterday)

    def _missed(self, db: sqlite3.Connection, user_id: str, day: date) -> list[DayTask]:
        rewarded = _rewarded_tasks(db, user_id, day)
        return [
            t for t in day_tasks.picked(db, user_id, day, self._needs(db, user_id))
            if t.id not in rewarded
        ]

    async def made_up_today(self, user_id: str) -> bool:
        """Whether yesterday's tasks were made up for today already."""
        today = day_of(self._clock())
        return await self._db.read(
            lambda db: db.execute(
                "SELECT 1 FROM day_task_make_ups WHERE user_id = ? AND day = ?",
                (user_id, today.isoformat()),
            ).fetchone() is not None
        )

    async def make_up(
        self, user_id: str, pay: Callable[[sqlite3.Connection], object]
    ) -> tuple[Rewarded | None, list[str]]:
        """Reward the user for yesterday's tasks they were not rewarded for, now, once a day,
        `pay` taking what it costs in the same transaction (GLOSSARY.md「叶月补领」): what it
        was rewarded with, and which tasks; (None, []) if there was nothing to make up for,
        or it was made up for today already."""
        if not self._is_open():
            return None, []
        result = await self._db.write(self._make_up, user_id, pay)
        await self.write_records(user_id, result[0])
        return result

    def _make_up(
        self, db: sqlite3.Connection, user_id: str, pay: Callable[[sqlite3.Connection], object]
    ) -> tuple[Rewarded | None, list[str]]:
        now = self._clock()
        today = day_of(now)
        yesterday = today - timedelta(days=1)
        if db.execute(
            "SELECT 1 FROM day_task_make_ups WHERE user_id = ? AND day = ?",
            (user_id, today.isoformat()),
        ).fetchone():
            return None, []
        missed = self._missed(db, user_id, yesterday)
        if not missed:
            return None, []
        pay(db)
        db.execute(
            "INSERT INTO day_task_make_ups (user_id, day, made_up_at) VALUES (?, ?, ?)",
            (user_id, today.isoformat(), now.isoformat()),
        )
        given, at, tickets = self._gifts.reward(
            db, user_id, lambda _db, _now: [Reward(_key(yesterday, t), t.draws) for t in missed]
        )
        if not given:
            return None, []
        ids = [t.id for t in missed if _key(yesterday, t) in {r.key for r in given}]
        return (
            Rewarded(
                sum(r.draws for r in given), 0, [], at, tickets=tickets,
            ),
            ids,
        )

    def on_hazuki_unlocked(self, listener: Callable[[str], Awaitable[None]]) -> None:
        """Have `listener` told, with the user, the first time she is close enough, however he
        got there — a turn or a gift."""
        self._unlocked_listeners.append(listener)

    async def hers(self, user_id: str, character_id: str) -> Hers | None:
        """How far the user has come with the character's own achievements; None while
        closed."""
        if not self._is_open():
            return None
        return await self._db.read(achievements.hers, user_id, character_id)

    async def of_all(self, user_id: str) -> list[Progress] | None:
        """How far the user has come with the achievements of all the characters together;
        None while closed."""
        if not self._is_open():
            return None
        return await self._db.read(achievements.of_all, user_id)

    async def tally(self, user_id: str) -> Tally | None:
        """How many stages the user has unlocked and how many characters are complete;
        None while closed."""
        if not self._is_open():
            return None
        return await self._db.read(achievements.tally, user_id)

    def _give(
        self, db: sqlite3.Connection, user_id: str, gift_id: str, character_id: str
    ) -> tuple[Given, Rewarded | None]:
        given = self._gifts.give(db, user_id, gift_id, character_id)
        liked = self._gifts.likes(character_id, gift_id)
        return given, self._happened(
            db, user_id, character_id, Counts(turns=0, gifts=1), tier=given.affinity.tier,
            events=["gift_liked"] if liked else [],
        )

    def _call_ended(
        self,
        db: sqlite3.Connection,
        conversation_id: str,
        user_id: str,
        character_id: str,
        connected_at: datetime,
        seconds: float,
        open: bool,
    ) -> Rewarded | None:
        if not keep_call(db, conversation_id, connected_at, seconds) or not open:
            return None
        return self._happened(
            db, user_id, character_id, Counts(0, 0), call_time=seconds, events=["call"]
        )

    def _draw(
        self, db: sqlite3.Connection, user_id: str, all: bool
    ) -> tuple[Drawn, Rewarded | None]:
        drawn = self._gifts.draw(db, user_id, all=all)
        return drawn, self._happened(db, user_id, None, Counts(0, 0), draws=len(drawn.drawn))

    def _happened(
        self,
        db: sqlite3.Connection,
        user_id: str,
        character_id: str | None,
        happened: Counts,
        *,
        call_time: float = 0,
        draws: int = 0,
        tier: Tier | None = None,
        events: list[str] | None = None,
    ) -> Rewarded | None:
        """Keep what `happened` with the character (None for none) towards today's daily
        tasks, if anything, and with it the time talked in a call, the times drawn and the
        tier her affinity was left in towards the achievements, and give the rewards for the
        tasks it did and the stages it unlocked, through `db`, in the transaction what
        happened is kept in, affinity and gifts open: what it was rewarded with; None if
        nothing."""
        done: dict[str, str | Unlocked | Completed] = {}
        """Each task's id, stage unlocked or character completed, by the key it is rewarded
        by."""
        unlocked_hazuki = False

        def due(db: sqlite3.Connection, now: datetime) -> list[Reward]:
            nonlocal unlocked_hazuki
            today = day_of(now)
            if character_id == HAZUKI:
                theirs = db.execute(
                    "SELECT value FROM affinities WHERE user_id = ? AND character_id = ?",
                    (user_id, HAZUKI),
                ).fetchone()
                if theirs is not None and theirs[0] >= HAZUKI_TICKET:
                    row = db.execute(
                        "SELECT 1 FROM hazuki_unlocked WHERE user_id = ?", (user_id,)
                    ).fetchone()
                    if row is None:
                        db.execute(
                            "INSERT OR IGNORE INTO hazuki_unlocked (user_id, unlocked_at)"
                            " VALUES (?, ?)",
                            (user_id, now.isoformat()),
                        )
                        unlocked_hazuki = True
            rewards = []
            did = list(events or [])
            if character_id is not None and happened.turns:
                did.append(f"talked:{character_id}")
                if _after_a_while(db, user_id, character_id, now):
                    did.append("talked_after_while")
            for event in did:
                day_tasks.did(db, user_id, today, event)
            if happened != Counts(0, 0) or did:
                counts = _counts(db, user_id, today) + happened
                if character_id is not None and happened.turns:
                    # Her affinity is kept before this, in the same transaction: the day's
                    # gains it now holds are what the day's warming is.
                    warm = _warm_of(db, user_id, today, character_id)
                    if warm > counts.warm:
                        counts = Counts(counts.turns, counts.gifts, warm, character_id)
                db.execute(
                    "INSERT INTO daily_task_progress (user_id, day, turns, gifts, warm, warm_with)"
                    " VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (user_id) DO UPDATE"
                    " SET day = excluded.day, turns = excluded.turns, gifts = excluded.gifts,"
                    " warm = excluded.warm, warm_with = excluded.warm_with",
                    (
                        user_id, today.isoformat(), counts.turns, counts.gifts,
                        counts.warm, counts.warm_with,
                    ),
                )
                todays = day_tasks.picked(db, user_id, today, self._needs(db, user_id))
                events_today = day_tasks.events_of(db, user_id, today)
                done.update({_key(today, t): t.id for t in todays})
                rewards = [
                    Reward(_key(today, t), t.draws) for t in todays
                    if progress_of(t, counts, events_today) >= t.goal
                ]
            unlocked = achievements.keep(
                db, user_id, character_id, now, today,
                turns=happened.turns, gifts=happened.gifts,
                call_time=call_time, draws=draws, tier=tier,
            )
            done.update({reward.key: what for reward, what in unlocked})
            return rewards + [reward for reward, _ in unlocked]

        given, at, tickets = self._gifts.reward(db, user_id, due)
        if not given:
            return None
        what = [done[r.key] for r in given]
        warm_with = None
        if "warm_day" in [w for w in what if isinstance(w, str)]:
            counts = _counts(db, user_id, day_of(at))
            warm_with = counts.warm_with
        return Rewarded(
            sum(r.draws for r in given), sum(r.choices for r in given),
            [w for w in what if isinstance(w, str)], at,
            [w for w in what if isinstance(w, Unlocked)],
            [w for w in what if isinstance(w, Completed)],
            tickets=tickets, warm_with=warm_with, hazuki_unlocked=unlocked_hazuki,
        )


def _open(db: sqlite3.Connection) -> None:
    db.executescript(_SCHEMA + achievements.SCHEMA + day_tasks.SCHEMA)
    columns = {row[1] for row in db.execute("PRAGMA table_info(daily_task_progress)")}
    if "warm" not in columns:
        db.execute(
            "ALTER TABLE daily_task_progress ADD COLUMN warm REAL NOT NULL DEFAULT 0"
        )
    if "warm_with" not in columns:
        db.execute("ALTER TABLE daily_task_progress ADD COLUMN warm_with TEXT")


def _counts(db: sqlite3.Connection, user_id: str, today: date) -> Counts:
    """The user's turns, gifts and warming kept for `today`; none if kept another day."""
    row = db.execute(
        "SELECT day, turns, gifts, warm, warm_with FROM daily_task_progress WHERE user_id = ?",
        (user_id,),
    ).fetchone()
    if row is None or row[0] != today.isoformat():
        return Counts(0, 0)
    return Counts(row[1], row[2], row[3], row[4])


def _rewarded_tasks(db: sqlite3.Connection, user_id: str, day: date) -> set[str]:
    """Which of `day`'s tasks the user was rewarded for, then or made up for later."""
    prefix = f"daily_task:{day.isoformat()}:"
    rows = db.execute(
        "SELECT key FROM gift_rewards WHERE user_id = ? AND key LIKE ?",
        (user_id, prefix + "%"),
    ).fetchall()
    return {row[0].removeprefix(prefix) for row in rows}


def _after_a_while(db: sqlite3.Connection, user_id: str, character_id: str, now: datetime) -> bool:
    """Whether the turn being kept now is the first in `AFTER_A_WHILE_DAYS` days with her:
    her turns before the last minute all older than that, if there are any."""
    since = (now - timedelta(minutes=1)).isoformat()
    [last] = db.execute(
        "SELECT MAX(m.created_at) FROM messages m JOIN conversations c ON c.id = m.conversation_id"
        " WHERE c.user_id = ? AND c.character_id = ? AND m.created_at < ?",
        (user_id, character_id, since),
    ).fetchone()
    if last is None:
        return False
    return datetime.fromisoformat(last) < now - timedelta(days=day_tasks.AFTER_A_WHILE_DAYS)


def _warm_of(db: sqlite3.Connection, user_id: str, today: date, character_id: str) -> float:
    """How much turns have warmed the character towards the user `today`; none if another
    day's."""
    row = db.execute(
        "SELECT gained_today, gained_on FROM affinities WHERE user_id = ? AND character_id = ?",
        (user_id, character_id),
    ).fetchone()
    if row is None or row[1] != today.isoformat():
        return 0.0
    return float(row[0])


def _key(day: date, task: DayTask) -> str:
    """The key the task's reward is given by on `day`."""
    return f"daily_task:{day.isoformat()}:{task.id}"
