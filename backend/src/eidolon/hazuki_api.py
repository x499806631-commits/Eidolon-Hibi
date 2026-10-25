"""她替制作人做每天的每日任务（GLOSSARY.md「叶月的事务」）：页首那个按钮问一句能不能现在拜托她，
`POST /api/hazuki/errand` 请她做。她的好感满了就不用券，没满用一张拜托券。

代做是无视前提直接领奖励：不因此有任何角色涨好感，也不写经历、日记、传话。奖励（每日任务的
抽奖次数，以及「纯聊天 +6」那张券）在同一个事务里发，一天只发一次，谁做的都一样。
"""

from fastapi import FastAPI, HTTPException

from eidolon.assembly import Backend
from eidolon.engine import HAZUKI, WANTS_TO_HAVE_DONE_TASKS, errand_rules
from eidolon.happenings import Rewarded
from eidolon.sessions import UserId
from eidolon.tickets import TICKET_NAMES


def add_hazuki_routes(app: FastAPI, backend: Backend) -> None:
    gifts, affinities, happenings = (
        backend.gifts, backend.affinities, backend.happenings
    )
    engine, characters = backend.engine, backend.characters

    @app.get("/api/hazuki/errand")
    async def errand_state(user_id: UserId) -> dict:
        """Whether she may be asked to do today's daily tasks now: whether she is there at all,
        whether her being close enough makes it free, how many favor tickets are left, and
        whether it is done already today (then she may not be asked again)."""
        if characters.get(HAZUKI) is None:
            raise HTTPException(404, "没有七草叶月")
        free = await affinities.value(user_id, HAZUKI) >= 100.0
        tasks = await happenings.daily_tasks(user_id)
        done = bool(tasks and all(p >= t.goal for t, p in tasks.progress))
        return {
            "free": free,
            "tickets": await gifts.tickets(user_id, "favor"),
            "done": done,
            "can": not done and (free or await gifts.tickets(user_id, "favor") > 0),
        }

    @app.post("/api/hazuki/errand")
    async def errand(user_id: UserId) -> dict:
        """She does today's daily tasks for the producer. Without her being close enough, one
        of the user's favor tickets is used; it is given back should she do nothing."""
        if characters.get(HAZUKI) is None:
            raise HTTPException(404, "没有七草叶月")
        tasks = await happenings.daily_tasks(user_id)
        if tasks is None:
            raise HTTPException(409, "现在没有每日任务")
        if all(p >= t.goal for t, p in tasks.progress):
            raise HTTPException(409, "今天的每日任务已经做完了")
        free = await affinities.value(user_id, HAZUKI) >= 100.0
        took = False
        if not free:
            if await gifts.tickets(user_id, "favor") <= 0:
                raise HTTPException(409, "没有拜托券了")
            await gifts.take_ticket(user_id, "favor")
            took = True
        rewarded, done = await happenings.errand(user_id)
        if not done:
            if took:
                await gifts.put_back_ticket(user_id, "favor")
            raise HTTPException(409, "今天的每日任务已经做完了")
        given = rewards_text(rewarded)
        lease = backend.config.lease()
        try:
            said = await engine.hazuki_says(
                user_id, errand_rules(given, free), WANTS_TO_HAVE_DONE_TASKS, lease.keys.chat_llm
            )
        finally:
            lease.release()
        return {
            "said": [{"ja": s.ja, "zh": s.zh} for s in said or []],
            "draws": rewarded.draws if rewarded else 0,
            "tickets": [TICKET_NAMES.get(k, k) for k in (rewarded.tickets if rewarded else [])],
            "free": free,
        }


def rewards_text(rewarded: Rewarded | None) -> str:
    """What she did, said to her: the tasks, and what he was given for them."""
    names: dict[str, str] = {
        "one_turn": "跟人说上一句",
        "one_gift": "送一份礼物",
        "ten_turns": "聊满十句",
        "warm_day": "把人聊得高高兴兴的",
    }
    done_items = rewarded.daily_tasks if rewarded else []
    ticket_items = rewarded.tickets if rewarded else []
    draws = rewarded.draws if rewarded else 0
    done = "、".join([names.get(t) or t for t in done_items])
    tickets = "、".join([TICKET_NAMES.get(k) or k for k in ticket_items])
    given = []
    if draws:
        given.append(f"{draws} 次抽奖")
    if tickets:
        given.append(f"一张{tickets}")
    return f"{done}（给他的奖励：{'、'.join(given)}）"
