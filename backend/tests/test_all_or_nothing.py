"""All or nothing (ADR-0028): a turn, a gift given and a reset card used are each kept in one
transaction, with what they change of her affinity and what they count towards, the daily
tasks and the achievements. Should any of it fail part-way, nothing of it is left: the turn
fails with no record and her affinity as it was, the gift and the card are still the user's.
Driven through the backend's external API, the failure made in the database itself."""

import sqlite3
from dataclasses import replace
from pathlib import Path

import pytest

from eidolon.config import Settings
from tests.conftest import ClientFactory
from tests.fakes import FAKE_JUDGE, FakeClock, FakeLLM, FakeServiceClients, level
from tests.test_affinity import keep, status
from tests.test_conversation_events import record
from tests.test_delete_account import user_id
from tests.test_daily_tasks import state, tasks
from tests.test_gift_giving import CAKE, backpack, catalog, draw_them, give, holding  # noqa: F401
from tests.test_text_turn import send_turn, start_conversation

REPLY = ["<ja>はい</ja><zh>好的</zh>"]


@pytest.fixture
def settings(settings: Settings) -> Settings:
    """With the judge model, and affinity and gifts on in `.env`."""
    return replace(settings, judge=FAKE_JUDGE, affinity_and_gifts=True)


def failing(database: Path, table: str, on: str = "INSERT") -> None:
    """Have every `on` of `table` fail from now on, as if writing it went wrong."""
    with sqlite3.connect(database) as db:
        db.execute(
            f"CREATE TRIGGER failing BEFORE {on} ON {table}"
            " BEGIN SELECT RAISE(ABORT, 'failing on purpose'); END"
        )


async def test_a_turn_whose_daily_tasks_fail_to_be_kept_fails_leaving_nothing(
    make_client: ClientFactory, settings: Settings
):
    clients = FakeServiceClients()
    clients.judge.judgings = [level(0)]  # hurts her
    client = make_client(FakeLLM(REPLY), clients=clients, clock=FakeClock())
    await state(client)
    conversation = await start_conversation(client)
    failing(settings.database_path, "daily_task_progress")

    events = await send_turn(client, conversation, "随便你")

    assert events[-1]["type"] == "error"
    assert await record(client, conversation) == []
    assert (await status(client)).json() == {"tier": "trust", "cooldown_until": None}
    got = await state(client)
    assert got["daily_tasks"]["tasks"] == tasks()
    assert got["draws"] == 1


async def test_a_gift_whose_daily_tasks_fail_to_be_kept_is_not_given(
    make_client: ClientFactory, settings: Settings
):
    clock = FakeClock()
    client = holding(make_client, clock, CAKE)
    await draw_them(client, clock, 1)
    conversation = await start_conversation(client)
    keep(settings.database_path, "producer", 25, clock.now)
    failing(settings.database_path, "daily_task_progress")

    with pytest.raises(sqlite3.IntegrityError):
        await give(client, "cake")

    assert await backpack(client) == {"cake": 1}
    assert kept(settings.database_path, "mano") == (25, False)
    assert await record(client, conversation) == []
    assert (await state(client))["daily_tasks"]["tasks"] == tasks()


def kept(database: Path, character: str) -> tuple[float, bool]:
    """The producer's affinity with the character as kept, and whether in a cooldown."""
    with sqlite3.connect(database) as db:
        value, cooling = db.execute(
            "SELECT value, cooling FROM affinities WHERE user_id = ? AND character_id = ?",
            (user_id(database, "producer"), character),
        ).fetchone()
    return value, bool(cooling)
