"""She, the office clerk, makes up for the producer's daily tasks of yesterday (GLOSSARY.md
「叶月补领」, this fork): `GET /api/hazuki/make-up` says which of yesterday's were missed and
what she would take for her trouble, `POST /api/hazuki/make-up` has her do it.

She takes one of the most ordinary gifts in the backpack (`Gifts.ordinary_gift`), and gives
the rewards of yesterday's tasks not done today, once a day; whether or not the user came
yesterday, as yesterday's tasks are worked out, not kept (`day_tasks`). She always grumbles
as she does it, her teasing switched off or not.
"""

import sqlite3

from fastapi import FastAPI, HTTPException

from eidolon.assembly import Backend
from eidolon.sessions import UserId


def add_hazuki_routes(app: FastAPI, backend: Backend) -> None:
    gifts, happenings, hazuki = backend.gifts, backend.happenings, backend.hazuki
    names = backend.gift_catalog

    @app.get("/api/hazuki/make-up")
    async def make_up_state(user_id: UserId) -> dict:
        """Which of yesterday's tasks she could make up for, and the gift she would take for
        it (None if the backpack is empty)."""
        if not hazuki.here:
            raise HTTPException(404, "没有七草叶月")
        missed = await happenings.missed_yesterday(user_id)
        gift = await gifts.ordinary_gift(user_id)
        done = await happenings.made_up_today(user_id)
        return {
            "missed": [t.id for t in missed],
            "draws": sum(t.draws for t in missed),
            "gift": names[gift].name if gift and gift in names else None,
            "done": done,
            "can": bool(missed) and gift is not None and not done,
        }

    @app.post("/api/hazuki/make-up")
    async def make_up(user_id: UserId) -> dict:
        """She makes up for yesterday's tasks, taking one ordinary gift for it."""
        if not hazuki.here:
            raise HTTPException(404, "没有七草叶月")
        gift = await gifts.ordinary_gift(user_id)
        if gift is None:
            raise HTTPException(409, "背包里没有礼物了，先去抽一次吧")

        def pay(db: sqlite3.Connection) -> object:
            return gifts.take_gift(db, user_id, gift)

        rewarded, tasks = await happenings.make_up(user_id, pay)
        if rewarded is None:
            raise HTTPException(409, "昨天没有要补的任务，或者今天已经补过了")
        gift_name = names[gift].name if gift in names else gift
        task_names = "、".join(TASK_NAMES.get(t, t) for t in tasks)
        said = await hazuki.made_up(user_id, task_names, rewarded.draws, gift_name)
        return {
            "said": [{"ja": s.ja, "zh": s.zh} for s in said or []],
            "draws": rewarded.draws,
            "tasks": tasks,
            "gift": gift_name,
        }


TASK_NAMES: dict[str, str] = {
    "one_turn": "和一位偶像说句话",
    "ten_turns": "今天一共聊 10 句",
    "talk_three": "和三位不同的偶像说话",
    "talk_while": "去找一位三天以上没聊的偶像说句话",
    "one_gift": "送出一份礼物",
    "gift_liked": "送一份她喜欢的礼物",
    "call": "和一位偶像打通一次电话",
    "read_letter": "读一封来信",
    "read_diary": "读一篇日记",
    "view_map": "在地图上看看她们在哪",
    "encounter": "在地图上偶遇一位偶像",
    "focus": "和她一起专心一次",
    "view_keepsakes": "看看纪念品柜",
    "view_home": "回家看看",
    "view_calendar": "看看日历",
}
"""What each daily task is called, as she speaks of it (`day_tasks.POOL`)."""
