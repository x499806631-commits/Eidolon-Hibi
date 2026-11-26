"""The office clerk, 七草はづき (this fork): what she says to the producer of her own accord, in
her conversation with them, made if they have none yet. She brings the tickets the day's
tasks earned (GLOSSARY.md「叶月券」), says so the first time she is close enough to be asked
anything, grumbles as she makes up for yesterday's tasks (「叶月补领」), and, the first time
the user comes in a day, teases them about something between them and one of the idols that
went about the office (「叶月的吐槽」, `relations` word of mouth, from before that day).

What she teases about is picked from the user and the day, so the same each time asked, one
idol, and not the one she teased them about last if there is another; only with reach-outs
on, the user's own switch too, and their switch for her teasing (`hazuki_teasing`). The rest
she always says. Where the model says nothing she can say, a line of her own stands in."""

import hashlib
import logging
import sqlite3
from collections.abc import Awaitable, Callable, Mapping
from datetime import UTC, datetime, time, timedelta
from typing import TYPE_CHECKING
from zoneinfo import ZoneInfo

from eidolon.affinity import DAY_TIMEZONE, day_of
from eidolon.characters import Character
from eidolon.clock import Clock
from eidolon.data_access import Database
from eidolon.features import Switches
from eidolon.own_keys import Deployer
from eidolon.reply_format import Segment
from eidolon.speaking import say_rules, with_chat_llm
from eidolon.store import Conversation, Store, read_last_contact
from eidolon.tickets import TICKET_NAMES

if TYPE_CHECKING:
    from eidolon.engine import ConversationEngine

log = logging.getLogger(__name__)

HAZUKI = "hazuki"
"""The office clerk's id (GLOSSARY.md「叶月券」)."""

WANTS_TO_BRING_TICKETS = (
    "（今天制作人的每日任务做出了成绩，你今天顺路把换来的券给制作人送过去。你先开口。）"
)
"""Told her as she brings the ticket the day's tasks earned."""

WANTS_TO_SAY_UNLOCKED = (
    "（制作人这段时间一直很努力，你对制作人的好感已经满了。你想主动来找制作人，告诉对方以后有事可以找你。）"
)
"""Told her as she first finds the producer close enough for the ticket that asks her anything."""

WANTS_TO_HAVE_MADE_UP = (
    "（制作人刚拜托你把昨天没做完的每日任务补上，你已经补好了。你先开口，跟制作人说一声，顺便吐槽两句。）"
)
"""Told her as she has just made up for the producer's tasks of yesterday (GLOSSARY.md「叶月补领」)."""

WANTS_TO_TEASE = "（制作人今天第一次来事务所。你想趁机调侃制作人两句。）"
"""Told her as she teases the producer, the first time they come in a day (GLOSSARY.md「叶月的吐槽」)."""


def unlock_rules(*, lean: bool = False) -> str:
    """How she tells the producer they may ask her anything from now on."""
    return say_rules(
        "可以找我帮忙了",
        "你和制作人的关系走到了最亲近的地方，你手里的事务员工牌从今天起可以一直借给制作人用。",
        "告诉制作人：为了这么努力的制作人，你想奖励一下；以后换称呼、叫起床、托人去和好、"
        "补上昨天没做完的每日任务，都可以直接找你，不用券也不用礼物。照你的性格说话，"
        "可以嘴上嫌弃两句，但别说得太郑重；不要提券的编号，也不要说让制作人来事务所拿。"
        if not lean else
        "告诉制作人以后换称呼、叫起床、托人和好、补昨天的任务都能直接找你，不用券；"
        "嘴上嫌弃两句就好，别太郑重。",
        lean=lean,
    )


def make_up_rules(tasks: str, draws: int, gift: str, *, lean: bool = False) -> str:
    """How she is to answer having made up for the producer's `tasks` of yesterday, `draws`
    draw chances given for them, taking `gift` from the backpack for her trouble."""
    return say_rules(
        "帮制作人补上昨天的任务",
        f"你刚帮制作人把昨天没做完的每日任务补上了：{tasks}。奖励是 {draws} 次抽奖，已经给制作人了。"
        f"作为跑腿费，你从制作人的背包里拿走了一件「{gift}」。",
        "告诉制作人补好了，再照你的性格吐槽两句：你本来就爱偷懒、爱睡觉，被叫起来干活总有点不情愿"
        "（比如「明明是昨天的事……」）。好感高的时候是嘴上嫌弃、心里乐意；好感低的时候抱怨多一点、别太亲热。"
        if not lean else "说补好了，再吐槽两句（爱偷懒的你有点不情愿；好感高就嘴上嫌弃心里乐意）。",
        lean=lean,
    )


def tease_rules(news: str, name: str, *, lean: bool = False) -> str:
    """How she is to tease the producer about `news` of them and `name`, heard about the office
    (GLOSSARY.md「叶月的吐槽」)."""
    return say_rules(
        "调侃制作人",
        f"你在事务所听说了制作人和{name}之间的事：{news}",
        "照你的性格，用听说的口吻轻轻调侃制作人一下（比如「听说你前几天……」），像事务员之间的闲聊。"
        "只说听说的这件事，不编别的细节，也不说你是怎么知道得这么清楚的；"
        "如果这件事听起来让人难过或者是闹别扭了，就别开玩笑，换成关心一句。"
        if not lean else "用听说的口吻轻轻调侃一句，不编细节；难过或闹别扭的事就改成关心。",
        lean=lean,
    )


def ticket_delivery_rules(
    tickets: list[str], about: str | None, characters: Mapping[str, Character], *, lean: bool = False
) -> str:
    """How she is to bring the producer the `tickets` the day's tasks earned, teasing them
    about `about` (her id) if that is why they earned them."""
    names = "、".join(f"『{TICKET_NAMES.get(k, k)}』" for k in tickets)
    who = characters.get(about) if about else None
    if who is not None and about == HAZUKI:
        why = "今天制作人一直赖在你这边聊天，把你聊得高高兴兴的，这才换来了这张券。拿这件事打趣两句。"
    elif who is not None:
        why = (
            f"今天制作人一直和{who.name}聊得很起劲，把{who.name}聊得高高兴兴的，这才换来了这张券。"
            f"拿这件事打趣两句：比方说制作人今天心思全在{who.name}身上、为了{who.name}这么卖力之类。"
        )
    else:
        why = "今天制作人把该做的事都做完了，这才换来了这张券。"
    return say_rules(
        "送券",
        f"你是 283 事务所的事务员，负责发给人东西。今天你顺路把{names}给制作人送过去。{why}",
        "说清楚这是什么券、让制作人收好，再打趣一句（像平时说话那样，别写得过分）。"
        "券已经放进制作人的仓库里了，不用签收，也不要说让制作人来事务所拿。"
        if not lean else "说清是什么券、让制作人收好（已经放进仓库了），再打趣一句。",
        lean=lean,
    )


NEWS_DAYS = 7
"""How far back what went about the office may be teased about."""

BRINGS_TICKETS = "这是今天换来的券，收好了哦～"
SAYS_UNLOCKED = "制作人这段时间辛苦了，以后有事就直接找我吧～"
MADE_UP = "はいはい、昨日の分、済ませておきましたよ〜"
"""What she says where the model says nothing she can say."""

_SCHEMA = """
-- Each day the office clerk teased each user (GLOSSARY.md「叶月的吐槽」), and about whom.
CREATE TABLE IF NOT EXISTS hazuki_teases (
    user_id TEXT NOT NULL REFERENCES users(id),
    day TEXT NOT NULL,
    about_id TEXT,
    PRIMARY KEY (user_id, day)
);
"""


class Hazuki:
    def __init__(
        self,
        db: Database,
        clock: Clock,
        store: Store,
        characters: Mapping[str, Character],
        engine: "ConversationEngine",
        config: Deployer,
        features: Switches,
        reach_outs_on: Callable[[str], Awaitable[bool | None]],
    ) -> None:
        """`reach_outs_on` tells the user's own switch for reach-outs, None where the deployer
        has them off."""
        self._db = db
        self._clock = clock
        self._store = store
        self._characters = characters
        self._engine = engine
        self._config = config
        self._features = features
        self._reach_outs_on = reach_outs_on
        db.prepare(_open)

    @property
    def here(self) -> bool:
        """Whether this deployment has her at all."""
        return HAZUKI in self._characters

    async def says(
        self, user_id: str, rules: str, wants: str, fallback: str = ""
    ) -> list[Segment] | None:
        """What she says to the producer first, as `rules` say, `wants` where the user's words
        would be, kept in her conversation with them: `fallback` if the model says nothing
        she can say. None if there is no her, or nothing said."""
        if not self.here:
            return None
        conversation = await self._conversation(user_id)
        try:
            said, _ = await with_chat_llm(
                self._config, lambda llm: self._engine.speak_first(conversation, llm, rules, wants)
            )
        except Exception:
            log.warning("the office clerk could not say anything", exc_info=True)
            said = []
        if not said and fallback:
            said = [Segment(ja=fallback, zh=fallback)]
        if not said:
            return None
        try:
            # 她上一次和他们联系的时间要和库里对上，不然这段搭话会被拒绝（发不出去）；
            # 还没跟她说过话时是 None，也照发，让她成为「先开口的那一条」。
            contact = await self._db.read(read_last_contact, user_id, HAZUKI)
            await self._store.add_reach_out(conversation.id, said, contact, False)
        except Exception:
            log.warning("the office clerk's line could not be kept", exc_info=True)
        return said

    async def bring_tickets(self, user_id: str, kinds: list[str], about: str | None) -> None:
        """Bring the producer the tickets the day's tasks earned, with their card, whatever
        her conversation and the reach-out switches (GLOSSARY.md「叶月券」)."""
        if not self.here:
            return
        lean = await self._lean(user_id)
        await self.says(
            user_id, ticket_delivery_rules(kinds, about, self._characters, lean=lean),
            WANTS_TO_BRING_TICKETS, BRINGS_TICKETS,
        )
        conversation = await self._conversation(user_id)
        names = [TICKET_NAMES.get(kind, kind) for kind in kinds]
        await self._store.add_ticket_card(conversation.id, {"tickets": names})

    async def say_unlocked(self, user_id: str) -> None:
        """Tell the producer, the first time she is close enough, that they may ask her
        anything (GLOSSARY.md「叶月券」)."""
        rules = unlock_rules(lean=await self._lean(user_id))
        await self.says(user_id, rules, WANTS_TO_SAY_UNLOCKED, SAYS_UNLOCKED)

    async def made_up(self, user_id: str, tasks: str, draws: int, gift: str) -> list[Segment] | None:
        """What she grumbles having made up for the producer's `tasks` of yesterday
        (GLOSSARY.md「叶月补领」)."""
        rules = make_up_rules(tasks, draws, gift, lean=await self._lean(user_id))
        return await self.says(user_id, rules, WANTS_TO_HAVE_MADE_UP, MADE_UP)

    async def tease(self, user_id: str) -> bool:
        """Have her tease the user, if it is their first time today and there is something to
        tease them about: whether she did."""
        if not self.here:
            return False
        if not await self._reach_outs_on(user_id):
            return False
        if not await self._features.on(user_id, "hazuki_teasing"):
            return False
        picked = await self._db.write(_pick, user_id, self._clock(), set(self._characters))
        if picked is None:
            return False
        about_id, text = picked
        rules = tease_rules(text, self._characters[about_id].name, lean=await self._lean(user_id))
        return bool(await self.says(user_id, rules, WANTS_TO_TEASE))

    async def _lean(self, user_id: str) -> bool:
        return not await self._engine.tuned_prompts(user_id)

    async def _conversation(self, user_id: str) -> Conversation:
        """Her conversation with the producer, the current one, made if she has none yet."""
        listed = await self._store.list_conversations(user_id, HAZUKI)
        if listed:
            return listed[0][0]
        return await self._store.create_conversation(user_id, HAZUKI)


def _pick(
    db: sqlite3.Connection, user_id: str, now: datetime, known: set[str]
) -> tuple[str, str] | None:
    """Keep that she teases the user today, about what, if she has not yet: that; None if she
    did today already, or there is nothing to tease them about."""
    today = day_of(now)
    if db.execute(
        "SELECT 1 FROM hazuki_teases WHERE user_id = ? AND day = ?", (user_id, today.isoformat())
    ).fetchone():
        return None
    day_began = datetime.combine(today, time(), ZoneInfo(DAY_TIMEZONE)).astimezone(UTC)
    since = day_began - timedelta(days=NEWS_DAYS)
    rows = db.execute(
        "SELECT about_id, text FROM relation_news WHERE user_id = ? AND at >= ? AND at < ?"
        " ORDER BY id",
        (user_id, since.isoformat(), day_began.isoformat()),
    ).fetchall()
    news = [(a, t) for a, t in rows if a in known and a != HAZUKI]
    if not news:
        return None
    last = db.execute(
        "SELECT about_id FROM hazuki_teases WHERE user_id = ? ORDER BY day DESC LIMIT 1",
        (user_id,),
    ).fetchone()
    others = [n for n in news if last is None or n[0] != last[0]] or news
    seed = int(hashlib.sha256(f"{user_id}:{today.isoformat()}".encode()).hexdigest(), 16)
    about_id, text = others[seed % len(others)]
    db.execute(
        "INSERT INTO hazuki_teases (user_id, day, about_id) VALUES (?, ?, ?)",
        (user_id, today.isoformat(), about_id),
    )
    return about_id, text


def _open(db: sqlite3.Connection) -> None:
    db.executescript(_SCHEMA)
