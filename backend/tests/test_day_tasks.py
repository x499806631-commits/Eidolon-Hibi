"""This fork's daily tasks (GLOSSARY.md「每日任务」「自选券」「叶月补领」): three of a pool each day,
worked out from the user and the day, only those they can do, one swappable a day, two draw
chances each; a choice ticket every twenty draws and every three days come; yesterday's
missed tasks made up for once, whether or not the user came yesterday."""

import sqlite3
from dataclasses import replace
from datetime import UTC, datetime

import httpx
import pytest

import eidolon.day_tasks
from eidolon.config import Settings
from eidolon.hazuki import _open as open_teases
from eidolon.hazuki import _pick
from tests.conftest import ClientFactory
from tests.fakes import FAKE_JUDGE, FakeClock, FakeLLM
from tests.test_delete_account import user_id
from tests.test_reach_outs import backend_of
from tests.test_text_turn import send_turn, start_conversation

REPLY = ["<ja>はい</ja><zh>好的</zh>"]


@pytest.fixture
def settings(settings: Settings) -> Settings:
    return replace(settings, judge=FAKE_JUDGE, affinity_and_gifts=True)


@pytest.fixture(autouse=True)
def the_pool(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(eidolon.day_tasks, "FIXED", None)
    monkeypatch.setattr(eidolon.day_tasks, "DRAWS", 2)


async def today(client: httpx.AsyncClient) -> dict:
    return (await client.get("/api/gifts")).json()["daily_tasks"]


def write(database, sql: str, *args: object) -> None:
    with sqlite3.connect(database) as db:
        db.execute(sql, args)


async def test_three_of_the_pool_the_same_all_day_and_only_ones_they_can_do(
    make_client: ClientFactory, settings: Settings
):
    clock = FakeClock()
    client = make_client(FakeLLM(), clock=clock, settings=replace(settings, letters=False))

    first = [t["id"] for t in (await today(client))["tasks"]]
    again = [t["id"] for t in (await today(client))["tasks"]]
    days = set()
    for _ in range(8):
        clock.advance(days=1)
        days |= {t["id"] for t in (await today(client))["tasks"]}

    assert len(first) == 3 and first == again
    assert all(t["draws"] == 2 for t in (await today(client))["tasks"])
    assert "read_letter" not in days and len(days) > 3


async def test_a_thing_done_in_the_browser_does_its_task_once_and_one_may_be_swapped_a_day(
    make_client: ClientFactory, settings: Settings
):
    client = make_client(FakeLLM(), clock=FakeClock())
    tasks = (await today(client))["tasks"]
    before = (await client.get("/api/gifts")).json()["draws"]

    browser = next((t["id"] for t in tasks if t["id"] in eidolon.day_tasks.FROM_THE_BROWSER), None)
    swapped = await client.post("/api/day-tasks/swap", json={"task_id": tasks[0]["id"]})
    again = await client.post("/api/day-tasks/swap", json={"task_id": tasks[1]["id"]})
    odd = await client.post("/api/day-tasks/did", json={"event": "letter_read"})

    assert swapped.status_code == 200 and again.status_code == 409 and odd.status_code == 422
    assert swapped.json()["can_swap"] is False
    assert [t["id"] for t in swapped.json()["tasks"]][1:] == [t["id"] for t in tasks][1:]
    assert swapped.json()["tasks"][0]["id"] != tasks[0]["id"]
    if browser is not None and browser != tasks[0]["id"]:
        did = (await client.post("/api/day-tasks/did", json={"event": browser})).json()
        twice = (await client.post("/api/day-tasks/did", json={"event": browser})).json()
        after = (await client.get("/api/gifts")).json()["draws"]
        assert did["rewarded"]["draws"] == 2 and twice["rewarded"] is None
        assert after == before + 2


async def test_a_turn_does_the_talking_ones(make_client: ClientFactory, settings: Settings):
    client = make_client(FakeLLM(REPLY), clock=FakeClock())
    conversation = await start_conversation(client, "mano")
    await send_turn(client, conversation, "你好")
    backend = backend_of(client)
    me = user_id(settings.database_path, "producer")

    def events(db: sqlite3.Connection) -> list[str]:
        return [r[0] for r in db.execute("SELECT event FROM day_task_events WHERE user_id = ?", (me,))]

    assert "talked:mano" in await backend.database.read(events)


async def test_yesterdays_missed_tasks_are_made_up_for_once_even_if_they_never_came(
    make_client: ClientFactory, settings: Settings
):
    clock = FakeClock()
    client = make_client(FakeLLM(), clock=clock)
    await client.get("/api/gifts")
    happenings = backend_of(client).happenings
    me = user_id(settings.database_path, "producer")
    clock.advance(days=2)  # 昨天没来

    missed = await happenings.missed_yesterday(me)
    paid: list[int] = []
    rewarded, tasks = await happenings.make_up(me, lambda _db: paid.append(1))
    again = await happenings.make_up(me, lambda _db: paid.append(1))

    assert len(missed) == 3 and rewarded is not None and rewarded.draws == 6
    assert tasks == [t.id for t in missed] and paid == [1]
    assert again == (None, []) and await happenings.missed_yesterday(me) == []


async def test_the_most_ordinary_gift_is_what_she_takes(make_client: ClientFactory, settings: Settings):
    client = make_client(FakeLLM(), clock=FakeClock())
    await client.get("/api/gifts")
    gifts = backend_of(client).gifts
    me = user_id(settings.database_path, "producer")
    catalog = backend_of(client).gift_catalog
    common = [g for g, gift in catalog.items() if gift.rarity == "common"][:2]
    rare = next(g for g, gift in catalog.items() if gift.rarity == "rare")
    for gift, count in [(rare, 5), (common[0], 1), (common[1], 3)]:
        write(settings.database_path, "INSERT INTO gift_backpacks (user_id, gift_id, count) VALUES (?, ?, ?)", me, gift, count)

    assert await gifts.ordinary_gift(me) == common[1]


async def test_every_twenty_draws_give_a_choice_ticket_made_any_kind_they_can_use(
    make_client: ClientFactory, settings: Settings
):
    client = make_client(FakeLLM(), clock=FakeClock())
    await client.get("/api/gifts")
    me = user_id(settings.database_path, "producer")
    write(settings.database_path, "UPDATE gift_balances SET draws = 25 WHERE user_id = ?", me)

    drawn = (await client.post("/api/gifts/draws", json={"all": True})).json()
    held = {t["kind"]: t["count"] for t in (await client.get("/api/gifts")).json()["tickets"]}
    chosen = await client.post("/api/tickets/choice", json={"kind": "favor"})
    odd = await client.post("/api/tickets/choice", json={"kind": "choice"})

    assert drawn["choices"] == 1 and held["choice"] == 1
    assert chosen.status_code == 200 and chosen.json()["left"] == 0 and odd.status_code == 409


async def test_every_three_days_come_give_a_choice_ticket(make_client: ClientFactory, settings: Settings):
    clock = FakeClock()
    client = make_client(FakeLLM(), clock=clock)
    given = []
    for _ in range(7):
        given.append((await client.post("/api/visits")).json()["choices"])
        given.append((await client.post("/api/visits")).json()["choices"])  # 同一天再来不算
        clock.advance(days=1)

    assert given == [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0]


def test_she_teases_about_what_went_about_before_today_once_a_day_not_the_same_one_twice():
    db = sqlite3.connect(":memory:")
    db.execute("CREATE TABLE relation_news (id INTEGER PRIMARY KEY, user_id TEXT, about_id TEXT, text TEXT, at TEXT)")
    db.execute("CREATE TABLE users (id TEXT PRIMARY KEY)")
    open_teases(db)
    for about, text, at in [
        ("mano", "真乃和制作人去水族馆约会了。", "2026-10-20T03:00:00+00:00"),
        ("kogane", "恋钟收到了制作人送的礼物。", "2026-10-21T03:00:00+00:00"),
        ("mano", "今天的事。", "2026-10-22T17:00:00+00:00"),  # 北京 10/23 当天
    ]:
        db.execute("INSERT INTO relation_news (user_id, about_id, text, at) VALUES ('u', ?, ?, ?)", (about, text, at))
    now = datetime(2026, 10, 23, 4, tzinfo=UTC)

    first = _pick(db, "u", now, {"mano", "kogane"})
    twice = _pick(db, "u", now, {"mano", "kogane"})
    next_day = _pick(db, "u", datetime(2026, 10, 24, 4, tzinfo=UTC), {"mano", "kogane"})

    assert first is not None and first[1] != "今天的事。" and twice is None
    assert next_day is not None and next_day[0] != first[0]
