"""Reading her messages aloud over HTTP (GLOSSARY.md「朗读」): `GET /api/voice/<key>` is her
message `key` (`m<id>`, `r<id>`, as the conversation's record has them) said in her voice,
mp3 or WAV, kept by the browser too. 404 for no such message of hers, 409 where there is no
speech synthesis, 429 past the hour's readings, 502 where the engine did not read it."""

import logging

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field
from fastapi.responses import Response

from eidolon.assembly import Backend
from eidolon.read_aloud import CannotRead, NothingToRead, ReadingTooOften
from eidolon.sessions import UserId

log = logging.getLogger(__name__)


MAX_SAY = 400


class Said(BaseModel):
    """一句话，用她的声音念出来（约会／偶遇里她的每段话）。"""

    character_id: str
    text: str = Field(min_length=1, max_length=MAX_SAY)


def add_read_aloud_routes(app: FastAPI, backend: Backend) -> None:
    reading = backend.read_aloud

    @app.post("/api/voice/say")
    async def say(user_id: UserId, body: Said) -> Response:
        """她的一句话用她的声音说出来：约会、偶遇里逐句播放用。
        没配合成就 409，说得太频繁就 429，引擎没说出来就 502。"""
        try:
            said = await reading.speak(user_id, body.character_id, body.text)
        except NothingToRead:
            raise HTTPException(404, "没有可以读的内容") from None
        except CannotRead as e:
            raise HTTPException(409, str(e)) from None
        except ReadingTooOften as e:
            raise HTTPException(429, str(e)) from None
        except Exception:
            log.warning("saying a segment in her voice failed")
            raise HTTPException(502, "没说出来，稍后再试") from None
        return Response(
            content=said.audio,
            media_type=said.media_type,
            headers={"Cache-Control": "private, max-age=31536000, immutable"},
        )

    @app.get("/api/voice/{key}")
    async def read_aloud(key: str, user_id: UserId) -> Response:
        try:
            said = await reading.read(user_id, key)
        except NothingToRead:
            raise HTTPException(404, "没有这条消息") from None
        except CannotRead as e:
            raise HTTPException(409, str(e)) from None
        except ReadingTooOften as e:
            raise HTTPException(429, str(e)) from None
        except Exception as e:
            # Not with what was raised: a service's error may repeat what it was asked.
            log.warning("reading a message aloud failed: %s", type(e).__name__)
            raise HTTPException(502, "没能念出来，稍后再试") from None
        return Response(
            said.audio, media_type=said.media_type,
            headers={"Cache-Control": "private, max-age=86400"},
        )
