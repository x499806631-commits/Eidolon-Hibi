"""This fork's way of having her say something of her own accord with the deployer's chat
model: the keys held for as long as she takes, her doing recorded as one of hers.

Dates, encounters, trip photos and the office clerk all do it the same way; `with_chat_llm`
is that way, once, and `say_rules` the shape of the rules they give her."""

from collections.abc import Awaitable, Callable
from typing import TypeVar

from eidolon.activity import ActivityLog, Recording
from eidolon.llm import ChatLLM
from eidolon.own_keys import Deployer

T = TypeVar("T")


async def with_chat_llm(
    config: Deployer, ask: Callable[[ChatLLM], Awaitable[T]], recording: Recording | None = None
) -> T:
    """What `ask` gives, asked with the deployer's chat model, its keys held meanwhile; with
    `recording`, the service calls kept in it, and it finished as failed if `ask` raises (it
    is left open otherwise, for what the caller keeps of it after)."""
    lease = config.lease()
    try:
        if recording is None:
            return await ask(lease.keys.chat_llm)
        try:
            with recording.current():
                return await ask(lease.keys.chat_llm)
        except BaseException:
            await recording.finish("failed")
            raise
    finally:
        lease.release()


def occasion_record(activity: ActivityLog, user_id: str, character_id: str) -> Recording:
    """The record of one of her occasions (a trip photo, a day out, running into the producer),
    on the deployer's keys and counting towards no limit."""
    return activity.begin("trip_photo", user_id, character_id, own_llm=False, exempt=False)


NO_PHOTO_NO_CALL = "- 不发照片，也不说要给制作人打电话。"
ACTION = "- 可以在中文字幕里用（）简短写一句你的动作。"


def say_rules(
    title: str, situation: str, ask: str, *, lean: bool, paragraphs: str = "一到两段",
    action: bool = False,
) -> str:
    """The rules of something she says first, in the lean version or the tuned one
    (GLOSSARY.md「提示词版本」): what is going on (`situation`), and what to say (`ask`), in
    `paragraphs`, a line of what she does too if `action`; no photo, no call."""
    if lean:
        extra = "，可用（）写一句动作" if action else ""
        return f"# {title}\n{situation}\n- <ja><zh> {paragraphs}{extra}：{ask}不发照片，不提打电话。"
    lines = [f"# {title}", situation, f"- 用 <ja><zh> 写{paragraphs}：{ask}"]
    if action:
        lines.append(ACTION)
    lines.append(NO_PHOTO_NO_CALL)
    return "\n".join(lines)
