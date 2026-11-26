"""Going out with her on the day of a day out (GLOSSARY.md「约会」): the producer meets her, and
they go through the stops of where they went (`outing_spots`), talking as in a text turn,
in her conversation, she told where they are each turn; a photo or two of them together on the
way; and when it is over, what happened written down for her to keep (a summary, kept as one of
her own doings, a moment for her diary, word of mouth, a card in the conversation).

A day out is met on its day, from `OPENS` to `CLOSES` in the producer's time zone, best within
`BEST`: met later than that, she says she waited. One never met by `CLOSES` is missed, and she
says so (`TripPhotos` asks `played`). Each day out is gone through once.
"""

import asyncio
import json
import logging
import re
import sqlite3
from collections.abc import Awaitable, Callable, Mapping
from dataclasses import dataclass
from datetime import UTC, date, datetime, time
from zoneinfo import ZoneInfo

from eidolon.activity import ActivityLog, image_origin, timed
from eidolon.characters import Character
from eidolon.city_map import spot_of
from eidolon.data_access import Database
from eidolon.database import by_name
from eidolon.emotion import SaidSegment, SegmentToJudge, decide
from eidolon import occasions
from eidolon.engine import ConversationEngine
from eidolon.experiences import Experiences, NewExperience
from eidolon.features import AllOn, Switches
from eidolon.image_generation import ImageFailed
from eidolon.live_config import LiveConfig
from eidolon.llm import ChatLLM, ChatMessage
from eidolon.outing_spots import STOPS, Stop, stops_of
from eidolon.photo_prompt import outing_prompt
from eidolon.producer import effective_timezone
from eidolon.relations import Relations
from eidolon.reply_format import Segment
from eidolon.speaking import occasion_record, with_chat_llm
from eidolon.store import Conversation, Message, Store, add_outing_card, read_profile
from eidolon.affinity import Affinities
from eidolon.trip_photos import DATE_FROM, TripPhotos

log = logging.getLogger(__name__)

OPENS = time(10)
"""From when on the day a day out can be met."""
BEST = (DATE_FROM, time(18))
"""When she expects to be met; later, she waited."""
CLOSES = time(22)
"""Past this, a day out not met is missed."""
MAX_PHOTOS = 2
"""Photos of them together a day out may take."""
MAX_SCORE = 10
"""The most a day out moves her affinity, either way, by how she liked it."""
MAX_ENCOUNTER_SCORE = 5
"""The most running into her moves her affinity, either way (GLOSSARY.md「偶遇」)."""
ENCOUNTERS_A_DAY = 1
"""How many times a day the user may run into one of them, before titles add to it."""
ENCOUNTER_PLACES = ("office", "lesson", "school", "studio", "venue", "town")
"""Where on the map the producer may run into her (GLOSSARY.md「偶遇」)."""
OUTING_TITLE = "{month}月{day}日 · 和{name}约会：{what}"
ENCOUNTER_TITLE = "{month}月{day}日 · 在{where}偶遇{name}"
"""The titles of a day out's own conversation, and running into her's, as her past
conversations list them."""
BACKGROUND_TIME_LIMIT = 90.0
"""How long drawing a stop's background may take, in seconds."""

_SCHEMA = """
-- Each day out met (GLOSSARY.md「约会」): where, which stop they are at, when it began and
-- ended, how many photos were taken, and what was written down of it as it ended.
CREATE TABLE IF NOT EXISTS outings (
    id INTEGER PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id),
    character_id TEXT NOT NULL,
    day TEXT NOT NULL,
    what TEXT NOT NULL,
    spot TEXT,
    conversation_id TEXT NOT NULL,
    home_conversation_id TEXT,
    stop INTEGER NOT NULL DEFAULT 0,
    started_at TEXT NOT NULL,
    late_minutes INTEGER NOT NULL DEFAULT 0,
    after_message INTEGER NOT NULL DEFAULT 0,
    ended_at TEXT,
    photos INTEGER NOT NULL DEFAULT 0,
    summary TEXT,
    kind TEXT NOT NULL DEFAULT 'date',
    UNIQUE (user_id, character_id, day, kind)
);
-- 来过家里的偶像留下的便签（GLOSSARY.md「冰箱」）。
CREATE TABLE IF NOT EXISTS fridge_notes (
    user_id TEXT NOT NULL REFERENCES users(id),
    character_id TEXT NOT NULL,
    day TEXT NOT NULL,
    note TEXT NOT NULL,
    message TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (user_id, character_id, day)
);
-- The backgrounds drawn for each stop of each place, for a user (with image generation).
CREATE TABLE IF NOT EXISTS outing_backgrounds (
    user_id TEXT NOT NULL REFERENCES users(id),
    spot TEXT NOT NULL,
    stop TEXT NOT NULL,
    image BLOB NOT NULL,
    drawn INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (user_id, spot, stop)
);
"""


def _fridge_notes_of(db: sqlite3.Connection, user_id: str) -> list[tuple[str, str, str]]:
    """The last five notes left on the fridge, newest first: whose, what, which day."""
    rows = db.execute(
        "SELECT character_id, note, day FROM fridge_notes WHERE user_id = ?"
        " ORDER BY created_at DESC LIMIT 5",
        (user_id,),
    ).fetchall()
    return [(row[0], row[1], row[2]) for row in rows]


def _keep_note(
    db: sqlite3.Connection, user_id: str, character_id: str, day: str, note: str, message: str,
    at: str,
) -> None:
    db.execute(
        "INSERT OR REPLACE INTO fridge_notes (user_id, character_id, day, note, message, created_at)"
        " VALUES (?, ?, ?, ?, ?, ?)",
        (user_id, character_id, day, note, message, at),
    )


class NoDateToday(Exception):
    def __init__(self) -> None:
        super().__init__("今天没有和她约好的约会")


class NotYet(Exception):
    def __init__(self) -> None:
        super().__init__(f"还没到时间，{OPENS.strftime('%H:%M')} 以后才能去赴约")


class TooLate(Exception):
    def __init__(self) -> None:
        super().__init__("太晚了，今天的约会已经错过了")


class NoSuchOuting(Exception):
    def __init__(self) -> None:
        super().__init__("没有这次约会")


class OutingOver(Exception):
    def __init__(self) -> None:
        super().__init__("这次约会已经结束了")


class NoMorePhotos(Exception):
    def __init__(self) -> None:
        super().__init__(f"这次约会已经拍了 {MAX_PHOTOS} 张合照了")


class CannotMeetThere(Exception):
    """She is somewhere the producer cannot run into her: at home, away, asleep, in the bath."""


class TooColdToMeet(Exception):
    """She is cold with the user (GLOSSARY.md「好感度」): she does not want to see them."""

    def __init__(self) -> None:
        super().__init__("她现在对你很冷淡，不想见你")


class NoMoreEncounters(Exception):
    def __init__(self, a_day: int) -> None:
        super().__init__(f"今天的偶遇用完了（一天 {a_day} 次）")


class CannotDraw(Exception):
    def __init__(self) -> None:
        super().__init__("现在没有生图服务，画不了")


@dataclass(frozen=True)
class Outing:
    id: int
    user_id: str
    character_id: str
    day: date
    what: str
    spot: str | None
    conversation_id: str
    """The conversation of its own the day out is in."""
    stop: int
    started_at: datetime
    late_minutes: int
    after_message: int
    """The conversation's last message before they met: those after it are the day out's."""
    ended_at: datetime | None
    photos: int
    summary: dict | None
    home_conversation_id: str | None = None
    """Her current conversation as they met, where the card of the day out is put."""
    kind: str = "date"
    """A day out planned (`date`), or running into her where she is (`encounter`, GLOSSARY.md「偶遇」)."""

    @property
    def stops(self) -> tuple[Stop, ...]:
        return stops_of(self.spot)  # pyright: ignore[reportArgumentType]

    @property
    def here(self) -> Stop:
        return self.stops[min(self.stop, len(self.stops) - 1)]

    def shown(self) -> dict:
        return {
            "id": self.id, "character_id": self.character_id, "day": self.day.isoformat(),
            "what": self.what, "spot": self.spot, "conversation_id": self.conversation_id,
            "stops": [{"id": s.id, "name": s.name} for s in self.stops], "stop": self.stop,
            "started_at": self.started_at.isoformat(), "late_minutes": self.late_minutes,
            "ended_at": self.ended_at.isoformat() if self.ended_at else None,
            "photos": self.photos, "max_photos": MAX_PHOTOS,
            "recap": (self.summary or {}).get("recap"),
            "kind": self.kind,
        }


class Outings:
    """Every user's days out met, in `db` beside the users they belong to (ADR-0028)."""

    def __init__(
        self,
        db: Database,
        store: Store,
        engine: ConversationEngine,
        characters: Mapping[str, Character],
        config: LiveConfig,
        activity: ActivityLog,
        clock: Callable[[], datetime],
        trip_photos: TripPhotos,
        experiences: Experiences | None,
        moment: Callable[[str, str, str, datetime], Awaitable[None]] | None,
        relations: Relations | None,
        features: Switches = AllOn(),
        affinities: Affinities | None = None,
    ) -> None:
        self._db = db
        self._store = store
        self._engine = engine
        self._characters = characters
        self._config = config
        self._activity = activity
        self._clock = clock
        self._trip_photos = trip_photos
        self._experiences = experiences
        self._moment = moment
        self._relations = relations
        self._features = features
        self._affinities = affinities
        self._encounters_a_day: Callable[[str], Awaitable[int]] | None = None
        db.prepare(_open)
        engine.with_outings(self.prompt_for)

    async def _zone(self, user_id: str) -> ZoneInfo:
        profile = await self._db.read(read_profile, user_id)
        return ZoneInfo(effective_timezone(profile, None))

    async def today(self, user_id: str, character_id: str) -> dict:
        """The day out with her today, if there is one: what, where, when best, whether it
        can be met now, and the outing if met; and whether stops can be drawn."""
        zone = await self._zone(user_id)
        now = self._clock().astimezone(zone)
        planned = await self._db.read(_planned_on, user_id, character_id, now.date())
        outing = await self._db.read(_met_on, user_id, character_id, now.date(), "date")
        can_draw = self._config.image_generator() is not None
        met = await self._db.read(_met_on, user_id, character_id, now.date(), "encounter")
        if met is not None and met.ended_at is None and (outing is None or outing.ended_at is not None):
            # 正在偶遇（GLOSSARY.md「偶遇」）：画面打开的是这一次
            return {"date": None, "outing": met.shown(), "can_draw": can_draw}
        if planned is None:
            return {"date": None, "outing": None, "can_draw": can_draw}
        what = planned["what"]
        return {
            "date": {
                "day": now.date().isoformat(), "what": what, "spot": spot_of(what),
                "opens": OPENS.strftime("%H:%M"), "best_from": BEST[0].strftime("%H:%M"),
                "best_until": BEST[1].strftime("%H:%M"), "closes": CLOSES.strftime("%H:%M"),
                "can_start": outing is None and OPENS <= now.time() < CLOSES,
            },
            "outing": outing.shown() if outing else None,
            "can_draw": can_draw,
        }

    async def start(self, user_id: str, character_id: str) -> Outing:
        """Meet her for today's day out, in a conversation of its own, she speaking first;
        the one met already if they met. Raises NoDateToday, NotYet, TooLate."""
        zone = await self._zone(user_id)
        now = self._clock().astimezone(zone)
        planned = await self._db.read(_planned_on, user_id, character_id, now.date())
        if planned is None:
            raise NoDateToday()
        met = await self._db.read(_met_on, user_id, character_id, now.date(), "date")
        if met is not None:
            return met
        if now.time() < OPENS:
            raise NotYet()
        if now.time() >= CLOSES:
            raise TooLate()
        best_until = datetime.combine(now.date(), BEST[1], zone)
        late = max(0, int((now - best_until).total_seconds() // 60))
        what = planned["what"]
        spot = spot_of(what)
        character = self._characters.get(character_id)
        title = OUTING_TITLE.format(
            month=now.month, day=now.day, name=character.name if character else "", what=what
        )
        met, conversation = await self._meet(
            user_id, character_id, now, "date", what, spot, title, late
        )
        where = stops_of(spot)[0].name
        await self._say_first(
            met, conversation,
            lambda llm: occasions.outing_opening(self._engine, conversation, llm, what, where, late),
        )
        return met

    async def encounter(self, user_id: str, character_id: str, place: str) -> Outing:
        """Run into her at `place`, where her schedule has her now (GLOSSARY.md「偶遇」), in a
        conversation of its own, she speaking first; the one today if they ran into each other
        already and it is not over. Raises NoMoreEncounters once today's are used up,
        CannotMeetThere, TooColdToMeet."""
        zone = await self._zone(user_id)
        now = self._clock().astimezone(zone)
        a_day = await self.encounters_a_day(user_id)
        met = await self._db.read(_met_on, user_id, character_id, now.date(), "encounter")
        if met is not None:
            if met.ended_at is None:
                return met
            raise NoMoreEncounters(a_day)
        if await self._db.read(_encounters_on, user_id, now.date()) >= a_day:
            raise NoMoreEncounters(a_day)
        if place not in ENCOUNTER_PLACES:
            raise CannotMeetThere()
        where = STOPS[place][0].name
        character = self._characters.get(character_id)
        name = character.name if character else ""
        title = ENCOUNTER_TITLE.format(month=now.month, day=now.day, name=name, where=where)
        met, conversation = await self._meet(
            user_id, character_id, now, "encounter", f"在{where}偶遇", place, title
        )
        scene = met.here.scene
        await self._say_first(
            met, conversation,
            lambda llm: occasions.encounter_opening(self._engine, conversation, llm, where, scene),
        )
        return met

    async def _meet(
        self, user_id: str, character_id: str, now: datetime, kind: str, what: str,
        spot: str | None, title: str, late: int = 0,
    ) -> tuple["Outing", Conversation]:
        """Meet her, a day out or running into her (`kind`), in a conversation of its own
        titled `title`: listed with her past ones, her current conversation still current,
        where its card is put as it ends. Raises TooColdToMeet."""
        if self._affinities is not None and await self._affinities.too_cold(user_id, character_id):
            raise TooColdToMeet()
        home = await self._conversation(user_id, character_id)
        conversation = await self._store.create_side_conversation(user_id, character_id, home, title)
        await self._db.write(
            _start, user_id, character_id, now.date(), kind, what, spot, conversation.id, now,
            late, home.id,
        )
        met = await self._db.read(_met_on, user_id, character_id, now.date(), kind)
        assert met is not None
        return met, conversation

    async def encounters_a_day(self, user_id: str) -> int:
        """How many times a day the user may run into one of them (GLOSSARY.md「偶遇」)."""
        if self._encounters_a_day is not None:
            return await self._encounters_a_day(user_id)
        return ENCOUNTERS_A_DAY

    def with_encounters_a_day(self, how_many: Callable[[str], Awaitable[int]]) -> None:
        self._encounters_a_day = how_many

    async def _say_first(
        self, outing: "Outing", conversation: Conversation,
        ask: Callable[[ChatLLM], Awaitable[list[Segment]]],
    ) -> None:
        """She speaks first as they meet, as `ask` has her; nothing said if the model fails."""
        recording = occasion_record(self._activity, outing.user_id, outing.character_id)
        try:
            said = await with_chat_llm(self._config, ask, recording)
        except Exception as e:
            log.warning("her first words as they met failed: %s", type(e).__name__)
            return
        await self._store.add_photo_reach_out(conversation.id, said, None)
        await recording.finish("success")

    async def _conversation(self, user_id: str, character_id: str) -> Conversation:
        for conversation, _, _ in await self._store.latest_conversations(user_id):
            if conversation.character_id == character_id:
                if await self._store.ended(conversation.id) is None:
                    return conversation
                break
        return await self._store.create_conversation(user_id, character_id)

    async def of(self, user_id: str, outing_id: int) -> Outing:
        found = await self._db.read(_outing, user_id, outing_id)
        if found is None:
            raise NoSuchOuting()
        return found

    async def next_stop(self, user_id: str, outing_id: int) -> Outing:
        """On to the next stop; at the last, nowhere further. Raises OutingOver."""
        outing = await self.of(user_id, outing_id)
        if outing.ended_at is not None:
            raise OutingOver()
        if outing.stop + 1 < len(outing.stops):
            await self._db.write(_set_stop, outing_id, outing.stop + 1)
        return await self.of(user_id, outing_id)

    async def prompt_for(self, conversation: Conversation) -> str | None:
        """What her text turn is told while she is out with the producer in `conversation`:
        where they are, and how to be there; None otherwise."""
        outing = await self._db.read(_active_in, conversation.id)
        if outing is None:
            return None
        here = outing.here
        stops = outing.stops
        lean = not await self._engine.tuned_prompts(conversation.user_id)
        if outing.kind == "encounter":
            return occasions.encounter_rules(here.name, here.scene, lean=lean)
        home = ""
        if outing.spot == "producer_home":
            notes = await self._db.read(_fridge_notes_of, conversation.user_id)
            home = occasions.producer_home_rules([
                (self._characters[c].name if c in self._characters else c, note, day)
                for c, note, day in notes
            ], lean=lean)
        late = outing.late_minutes if outing.stop == 0 else 0
        return occasions.outing_rules(
            outing.what, outing.stop, len(stops), here.name, here.scene, late, lean=lean
        ) + home

    async def photo(self, user_id: str, outing_id: int, wish: str) -> str:
        """Take a photo of them together at the stop they are at, as `wish` asks (may be
        empty), sent in the conversation as she takes it, drawn after: the conversation.
        Raises OutingOver, NoMorePhotos, CannotDraw, and what the model raises."""
        outing = await self.of(user_id, outing_id)
        if outing.ended_at is not None:
            raise OutingOver()
        if outing.photos >= MAX_PHOTOS or outing.kind != "date":
            raise NoMorePhotos()
        if self._config.image_generator() is None or not await self._features.on(user_id, "photos"):
            raise CannotDraw()
        conversation = await self._store.get_conversation(outing.conversation_id)
        if conversation is None:
            raise NoSuchOuting()
        recording = occasion_record(self._activity, user_id, outing.character_id)
        here = outing.here
        said, tag = await with_chat_llm(
            self._config,
            lambda llm: occasions.outing_photo(
                self._engine, conversation, llm, here.name, here.tags, wish.strip()
            ),
            recording,
        )
        assert tag is not None  # `outing_photo` raises without one
        await self._db.write(_took_photo, outing_id)
        await self._trip_photos.send_outing_photo(conversation, said, tag, recording)
        return conversation.id

    async def background(self, user_id: str, spot: str, stop: str) -> bytes | None:
        return await self._db.read(_background, user_id, spot, stop)

    async def draw_background(self, user_id: str, outing_id: int, again: bool = False) -> bool:
        """Draw the background of the stop they are at, unless drawn already (or `again`):
        whether there is one. Raises CannotDraw."""
        outing = await self.of(user_id, outing_id)
        spot = outing.spot or "around"
        if not again and await self.background(user_id, spot, outing.here.id) is not None:
            return True
        generator = self._config.image_generator()
        if generator is None or not await self._features.on(user_id, "images"):
            raise CannotDraw()
        settings = generator.settings
        until = asyncio.get_running_loop().time() + BACKGROUND_TIME_LIMIT
        recording = occasion_record(self._activity, user_id, outing.character_id)
        try:
            with recording.current():
                image = await timed(
                    self._activity, image_origin(settings),
                    generator.generate(outing_prompt(outing.here.tags, settings.style), until), (),
                )
        except (ImageFailed, TimeoutError) as e:
            log.warning("a stop's background was not drawn: %s", e)
            await recording.finish("failed")
            return False
        await recording.finish("success")
        await self._db.write(_keep_background, user_id, spot, outing.here.id, image.webp)
        return True

    async def emotions(self, character_id: str, user_said: str, segments: list[tuple[str, str]]) -> list[dict]:
        """How she feels saying each segment of a reply on the way, for her stand, as calls
        judge it; calm for all without a judge model."""
        lease = self._config.lease()
        try:
            judging = lease.keys.emotions
            character = self._characters.get(character_id)
            if judging is None or character is None:
                return [{"emotion": "calm", "nod": None} for _ in segments]
            said = [SaidSegment(ja, zh) for ja, zh in segments]

            async def one(i: int) -> dict:
                try:
                    answer = await asyncio.wait_for(
                        judging.judge.judge_emotion(SegmentToJudge(character, user_said, said[:i], said[i])),
                        judging.timeout,
                    )
                except Exception:
                    return {"emotion": "calm", "nod": None}
                emotion, nod = decide(answer, judging.min_probability)
                return {"emotion": emotion, "nod": nod}

            return list(await asyncio.gather(*(one(i) for i in range(len(said)))))
        finally:
            lease.release()

    async def end(self, user_id: str, outing_id: int) -> Outing:
        """End the day out: what happened written down by the background model, kept as one
        of her own doings, a moment for her diary, word of mouth, and a card in the
        conversation. Raises OutingOver."""
        outing = await self.of(user_id, outing_id)
        if outing.ended_at is not None:
            raise OutingOver()
        now = self._clock()
        messages = [
            m for m in await self._store.list_messages(outing.conversation_id)
            if m.id > outing.after_message
        ]
        character = self._characters.get(outing.character_id)
        summary = await self._summary(outing, character, messages) if character else None
        did = f"一起{outing.what}" if outing.kind == "date" else outing.what
        summary = summary or {
            "recap": f"今天和制作人{did}。", "memory": "", "news": "", "moment": "",
        }
        zone = await self._zone(user_id)
        card = {
            "outing_id": outing.id, "spot": outing.spot, "what": outing.what,
            "day": outing.day.isoformat(), "recap": summary.get("recap", ""),
            "started_at": outing.started_at.astimezone(UTC).isoformat(),
            "photos": outing.photos, "kind": outing.kind,
        }
        await self._db.write(
            _end, outing_id, outing.home_conversation_id or outing.conversation_id, now,
            json.dumps(summary, ensure_ascii=False), card,
        )
        score = summary.get("score")
        most = MAX_SCORE if outing.kind == "date" else MAX_ENCOUNTER_SCORE
        if outing.spot == "producer_home" and isinstance(score, int | float):
            score = max(0, score)  # 上门的约会不管她多生气，好感都不会减
        if isinstance(score, int | float) and self._affinities is not None:
            await self._affinities.moved_by(
                user_id, outing.character_id, float(max(-most, min(most, score)))
            )
        if outing.kind == "date":
            await self._trip_photos.date_met(user_id, outing.character_id, outing.day.isoformat())
        name = character.name if character else ""
        local = now.astimezone(zone)
        if self._experiences is not None and summary.get("memory"):
            await self._experiences.record(
                user_id, outing.character_id,
                [NewExperience(summary["memory"][:200], summary.get("recap", "")[:300])], now,
            )
        if self._moment is not None:
            try:
                await self._moment(
                    user_id, outing.character_id, summary.get("moment") or f"和制作人{did}", local
                )
            except Exception:
                log.exception("noting a day out for the diary failed")
        if outing.spot == "producer_home" and character is not None:
            try:
                await self._leave_note(outing, character, summary, now)
            except Exception:
                log.warning("leaving a note on the fridge failed", exc_info=True)
        if self._relations is not None:
            await self._relations.tell(
                user_id, outing.character_id,
                summary.get("news") or f"{name}和制作人{did}", now,
            )
        return await self.of(user_id, outing_id)

    async def _summary(
        self, outing: Outing, character: Character, messages: list[Message]
    ) -> dict | None:
        lines = []
        for m in messages:
            if m.role == "user":
                lines.append(f"制作人：{m.text}")
            else:
                lines.append(f"{character.name}：" + "".join(s.zh for s in m.segments))
        if not lines:
            return None
        prompt = [
            ChatMessage("system", occasions.OUTING_SUMMARY.format(
                name=character.name,
                what=outing.what, event="约会" if outing.kind == "date" else "碰巧遇到",
                max_score=MAX_SCORE if outing.kind == "date" else MAX_ENCOUNTER_SCORE,
            )),
            ChatMessage("user", "\n".join(lines)[-12000:]),
        ]
        try:
            read = await self._ask_json(prompt)
        except Exception:
            log.warning("summing up a day out failed", exc_info=True)
            return None
        if read is None or not read.get("recap"):
            return None
        kept: dict = {k: str(read.get(k) or "")[:300] for k in ("recap", "memory", "news", "moment")}
        score = read.get("score")
        kept["score"] = int(score) if isinstance(score, int | float) else 0
        return kept

    async def _leave_note(
        self, outing: "Outing", character: Character, summary: dict, now: datetime
    ) -> None:
        """她离开时在冰箱上留下的一张便签（GLOSSARY.md「冰箱」）。"""
        read = await self._ask_json(
            [ChatMessage("system", occasions.fridge_note_rules(character.name, summary.get("recap", "")))]
        )
        if read is None:
            return
        note = str(read.get("note") or "").strip()[:80]
        message = str(read.get("message") or "").strip()[:400]
        if not note:
            return
        await self._db.write(
            _keep_note, outing.user_id, character.id, outing.day.isoformat(), note, message,
            now.astimezone(UTC).isoformat(),
        )

    async def _ask_json(self, prompt: list[ChatMessage]) -> dict | None:
        """The JSON object the background model answers `prompt` with; None if it writes none."""
        lease = self._config.lease()
        try:
            llm: ChatLLM = lease.keys.memory_llm
            answer = "".join([c async for c in llm.stream(prompt) if isinstance(c, str)])
        finally:
            lease.release()
        found = re.search(r"\{.*\}", answer, re.S)
        if not found:
            return None
        try:
            read = json.loads(found.group(0))
        except ValueError:
            return None
        return read if isinstance(read, dict) else None

    async def played(self, user_id: str, character_id: str, day: str) -> bool:
        """Whether the day out of `day` was met."""
        return await self._db.read(_met_on, user_id, character_id, date.fromisoformat(day), "date") is not None

    @staticmethod
    def closes(day: date, zone: ZoneInfo) -> datetime:
        return datetime.combine(day, CLOSES, zone)


def _open(db: sqlite3.Connection) -> None:
    db.executescript(_SCHEMA)
    columns = {row[1] for row in db.execute("PRAGMA table_info(outings)")}
    if "home_conversation_id" not in columns:
        db.execute("ALTER TABLE outings ADD COLUMN home_conversation_id TEXT")
    if "kind" not in columns:
        db.execute("ALTER TABLE outings ADD COLUMN kind TEXT NOT NULL DEFAULT 'date'")


def _planned_on(db: sqlite3.Connection, user_id: str, character_id: str, day: date) -> sqlite3.Row | None:
    return by_name(db).execute(
        "SELECT what FROM dates WHERE user_id = ? AND character_id = ? AND day = ?",
        (user_id, character_id, day.isoformat()),
    ).fetchone()


def _row(row: sqlite3.Row | None) -> Outing | None:
    if row is None:
        return None
    return Outing(
        row["id"], row["user_id"], row["character_id"], date.fromisoformat(row["day"]),
        row["what"], row["spot"], row["conversation_id"], row["stop"],
        datetime.fromisoformat(row["started_at"]), row["late_minutes"], row["after_message"],
        datetime.fromisoformat(row["ended_at"]) if row["ended_at"] else None,
        row["photos"], json.loads(row["summary"]) if row["summary"] else None,
        row["home_conversation_id"], row["kind"],
    )


def _met_on(
    db: sqlite3.Connection, user_id: str, character_id: str, day: date, kind: str
) -> Outing | None:
    return _row(by_name(db).execute(
        "SELECT * FROM outings WHERE user_id = ? AND character_id = ? AND day = ? AND kind = ?",
        (user_id, character_id, day.isoformat(), kind),
    ).fetchone())


def _encounters_on(db: sqlite3.Connection, user_id: str, day: date) -> int:
    (count,) = db.execute(
        "SELECT COUNT(*) FROM outings WHERE user_id = ? AND day = ? AND kind = 'encounter'",
        (user_id, day.isoformat()),
    ).fetchone()
    return count


def _outing(db: sqlite3.Connection, user_id: str, outing_id: int) -> Outing | None:
    return _row(by_name(db).execute(
        "SELECT * FROM outings WHERE id = ? AND user_id = ?", (outing_id, user_id)
    ).fetchone())


def _active_in(db: sqlite3.Connection, conversation_id: str) -> Outing | None:
    return _row(by_name(db).execute(
        "SELECT * FROM outings WHERE conversation_id = ? AND ended_at IS NULL"
        " ORDER BY id DESC LIMIT 1",
        (conversation_id,),
    ).fetchone())


def _start(
    db: sqlite3.Connection, user_id: str, character_id: str, day: date, kind: str, what: str,
    spot: str | None, conversation_id: str, now: datetime, late: int, home_conversation_id: str,
) -> None:
    db.execute(
        "INSERT OR IGNORE INTO outings (user_id, character_id, day, kind, what, spot,"
        " conversation_id, started_at, late_minutes, home_conversation_id)"
        " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        (user_id, character_id, day.isoformat(), kind, what, spot, conversation_id,
         now.astimezone(UTC).isoformat(), late, home_conversation_id),
    )


def _set_stop(db: sqlite3.Connection, outing_id: int, stop: int) -> None:
    db.execute("UPDATE outings SET stop = ? WHERE id = ?", (stop, outing_id))


def _took_photo(db: sqlite3.Connection, outing_id: int) -> None:
    db.execute("UPDATE outings SET photos = photos + 1 WHERE id = ?", (outing_id,))


def _end(
    db: sqlite3.Connection, outing_id: int, conversation_id: str, now: datetime, summary: str,
    card: dict,
) -> None:
    db.execute(
        "UPDATE outings SET ended_at = ?, summary = ? WHERE id = ?",
        (now.astimezone(UTC).isoformat(), summary, outing_id),
    )
    add_outing_card(db, conversation_id, card, now.astimezone(UTC).isoformat())


def _background(db: sqlite3.Connection, user_id: str, spot: str, stop: str) -> bytes | None:
    row = db.execute(
        "SELECT image FROM outing_backgrounds WHERE user_id = ? AND spot = ? AND stop = ?",
        (user_id, spot, stop),
    ).fetchone()
    return row[0] if row else None


def _keep_background(db: sqlite3.Connection, user_id: str, spot: str, stop: str, image: bytes) -> None:
    db.execute(
        "INSERT INTO outing_backgrounds (user_id, spot, stop, image) VALUES (?, ?, ?, ?)"
        " ON CONFLICT (user_id, spot, stop) DO UPDATE SET image = excluded.image,"
        " drawn = drawn + 1",
        (user_id, spot, stop, image),
    )

