"""听制作人说话（GLOSSARY.md「约会」）：`POST /api/voice/listen` 收一段麦克风录的 PCM，
返回它被识别成的那句话。

识别用的是**这个部署当前配的那一家**，和打电话同一把钥匙。Soniox 走它的文件识别接口（把这段
音频包成 WAV 传上去，等它转完取文本）——开会话流那套在约会里不好用，一次一句更稳。

几条离线要守住的事：请求边收边看大小，超了就不收了；音量用 `audioop` 一次算完，不在事件循环里
逐个采样；每小时有上限；传上去的录音用完就删掉。没配语音识别时 409；没听清时返回空字符串。
"""

import asyncio
import io
import logging
import time
import wave

import audioop
import httpx
from fastapi import FastAPI, HTTPException, Query, Request

from eidolon.assembly import Backend
from eidolon.sessions import UserId

log = logging.getLogger(__name__)

SAMPLE_RATE = 16000
"""Hz the browser hands its microphone audio over in."""

MAX_SECONDS = 30
"""The longest stretch listened to at once: a date's line, not a lecture."""

PER_HOUR = 120
"""How many lines one producer's microphone may hand over in an hour."""

SONIOX_API = "https://api.soniox.com/v1"
SONIOX_MODEL = "stt-async-preview"
"""Soniox's file model, for a stretch of speech transcribed in one go."""

_recent: dict[str, list[float]] = {}
"""When each producer's last lines came in, for `PER_HOUR`."""


def _allow(user_id: str, now: float) -> bool:
    """Count this line against the hour's ceiling, refusing it once it is spent."""
    mine = [at for at in _recent.get(user_id, []) if now - at < 3600]
    if len(mine) >= PER_HOUR:
        _recent[user_id] = mine
        return False
    mine.append(now)
    _recent[user_id] = mine
    return True


def as_wav(pcm: bytes, rate: int) -> bytes:
    """`pcm` (16-bit mono) in a WAV container, which file recognizers want."""
    out = io.BytesIO()
    with wave.open(out, "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(rate)
        wav.writeframes(pcm)
    return out.getvalue()


async def received(request: Request, most: int) -> bytes:
    """The body, reading it in pieces and stopping once it is past `most` bytes."""
    said = bytearray()
    async for piece in request.stream():
        said.extend(piece)
        if len(said) > most:
            raise HTTPException(413, "这段太长了")
    return bytes(said)


def loudest_of(pcm: bytes) -> int:
    """The loudest sample in `pcm`, counted in C rather than one sample at a time."""
    if len(pcm) < 2:
        return 0
    return audioop.max(pcm[: len(pcm) - len(pcm) % 2], 2)


async def soniox_transcript(api_key: str, wav: bytes) -> str:
    """`wav` as Soniox's file recognition hears it; '' when it heard no words.

    The upload is deleted on the way out either way: their storage is not somewhere to
    leave the producer's voice.
    """
    async with httpx.AsyncClient(timeout=60.0) as client:
        headers = {"Authorization": f"Bearer {api_key}"}
        upload = await client.post(
            f"{SONIOX_API}/files",
            headers=headers,
            files={"file": ("line.wav", wav, "audio/wav")},
        )
        upload.raise_for_status()
        file_id = upload.json()["id"]
        try:
            made = await client.post(
                f"{SONIOX_API}/transcriptions",
                headers=headers,
                json={"file_id": file_id, "model": SONIOX_MODEL, "language_hints": ["zh", "ja"]},
            )
            made.raise_for_status()
            transcription_id = made.json()["id"]
            for _ in range(60):
                await asyncio.sleep(0.3)
                state = await client.get(
                    f"{SONIOX_API}/transcriptions/{transcription_id}", headers=headers
                )
                state.raise_for_status()
                if state.json().get("status") == "completed":
                    break
            else:
                log.warning("soniox did not finish transcribing in time")
                return ""
            text = await client.get(
                f"{SONIOX_API}/transcriptions/{transcription_id}/transcript", headers=headers
            )
            text.raise_for_status()
            return str(text.json().get("text") or "").strip()
        finally:
            try:
                await client.delete(f"{SONIOX_API}/files/{file_id}", headers=headers)
            except Exception:
                log.warning("could not delete the uploaded recording", exc_info=True)


def add_listen_routes(app: FastAPI, backend: Backend) -> None:
    config = backend.config

    @app.post("/api/voice/listen")
    async def listen(
        request: Request,
        user_id: UserId,
        rate: int = Query(SAMPLE_RATE, ge=8000, le=48000),
    ) -> dict:
        """一段麦克风录音（`audio/pcm`，16 位小端、单声道）识别成一句话。"""
        key = config.stt_key
        if key is None:
            raise HTTPException(409, "没有配语音识别")
        if not _allow(user_id, time.monotonic()):
            raise HTTPException(429, "说得太密了，歇一会儿")
        body = await received(request, rate * 2 * MAX_SECONDS)
        if not body:
            return {"text": ""}
        said = loudest_of(body)
        if getattr(key, "provider", "") != "soniox":
            raise HTTPException(502, "这一家的识别还没接")
        try:
            text = await soniox_transcript(key.api_key, as_wav(body, rate))
        except HTTPException:
            raise
        except Exception:
            log.warning("listening to the producer failed", exc_info=True)
            raise HTTPException(502, "没听清，再说一次") from None
        log.info("listened: %d bytes, %d Hz, peak %d, %d chars", len(body), rate, said, len(text))
        return {"text": text}
