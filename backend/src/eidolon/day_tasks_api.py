"""This fork's daily tasks and choice tickets over HTTP (GLOSSARY.md「每日任务」「自选券」):

- `POST /api/day-tasks/swap` `{"task_id"}`: swap one of today's tasks for another, once a day.
- `POST /api/day-tasks/did` `{"event"}`: the user did something only the browser sees (looked
  at the map, the keepsakes, home, the calendar; focused with her), towards today's tasks.
- `POST /api/tickets/choice` `{"kind"}`: make one choice ticket a ticket of `kind`.
- `POST /api/visits`: the user came today: kept towards the choice ticket every few days
  give, and the office clerk may tease them (GLOSSARY.md「叶月的吐槽」).

Today's tasks themselves are read with what the user has (`GET /api/gifts`).
"""

import logging

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from eidolon.assembly import Backend
from eidolon.day_tasks import FROM_THE_BROWSER
from eidolon.gifts import NoTickets
from eidolon.sessions import UserId

log = logging.getLogger(__name__)


class Swap(BaseModel):
    task_id: str = Field(max_length=40)


class Did(BaseModel):
    event: str = Field(max_length=40)


class Choice(BaseModel):
    kind: str = Field(max_length=40)


def add_day_task_routes(app: FastAPI, backend: Backend) -> None:
    happenings, gifts = backend.happenings, backend.gifts

    @app.post("/api/day-tasks/swap")
    async def swap(user_id: UserId, body: Swap) -> dict:
        swapped = await happenings.swap(user_id, body.task_id)
        if swapped is None:
            raise HTTPException(409, "今天已经换过一次了")
        return swapped.shown()

    @app.post("/api/day-tasks/did")
    async def did(user_id: UserId, body: Did) -> dict:
        if body.event not in FROM_THE_BROWSER:
            raise HTTPException(422, "不认识的事")
        rewarded = await happenings.did(user_id, body.event)
        return {"rewarded": rewarded.shown() if rewarded else None}

    @app.post("/api/tickets/choice")
    async def choose(user_id: UserId, body: Choice) -> dict:
        try:
            left = await gifts.choose(user_id, body.kind)
        except NoTickets:
            raise HTTPException(409, "没有自选券，或者现在用不了这种券") from None
        return {"left": left, "kind": body.kind}

    @app.post("/api/visits")
    async def visited(user_id: UserId) -> dict:
        choices = await gifts.visited(user_id)
        teased = False
        try:
            teased = await backend.hazuki.tease(user_id)
        except Exception:
            log.warning("the office clerk could not tease the producer", exc_info=True)
        return {"choices": choices, "teased": teased}
