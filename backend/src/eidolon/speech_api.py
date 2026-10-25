"""这部署现在能不能听、能不能说（GLOSSARY.md「语音」）：约会和偶遇据此决定用哪一套界面。

`GET /api/speech` 说两件事：`tts` 是她的话能不能用她的声音合成出来（部署者配了语音合成），
`stt` 是能不能听制作人说话（部署者配了语音识别）。两个都按**当前生效**的配置算，不写死某一家；
用户自己带了密钥的情况以后一并算进来（`own_keys`）。
"""

import logging

from fastapi import FastAPI

from eidolon.assembly import Backend
from eidolon.sessions import UserId

log = logging.getLogger(__name__)


def add_speech_routes(app: FastAPI, backend: Backend) -> None:
    reading, config = backend.read_aloud, backend.config

    @app.get("/api/speech")
    async def speech(user_id: UserId) -> dict:
        """她能不能说、能不能听：约会和偶遇按这个决定界面。"""
        return {
            "tts": reading.available(),
            "stt": config.stt_key is not None,
        }
