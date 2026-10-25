"""好感度的数值（GLOSSARY.md「好感度」）：`GET /api/affinity` 把每位她的好感度数值给浏览器，
约会里「制作人的家」要满 100 才能选。"""

import asyncio

from fastapi import FastAPI

from eidolon.assembly import Backend
from eidolon.sessions import UserId


def add_affinity_routes(app: FastAPI, backend: Backend) -> None:
    affinities, characters = backend.affinities, backend.characters

    @app.get("/api/affinity")
    async def values(user_id: UserId) -> dict:
        """每位她现在的好感度，按它的数值。"""
        pairs = await asyncio.gather(
            *[affinities.value(user_id, character_id) for character_id in characters]
        )
        return {"values": dict(zip(characters, pairs))}
