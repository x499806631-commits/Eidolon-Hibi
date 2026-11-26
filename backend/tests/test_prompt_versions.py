"""This fork's prompts in two versions (GLOSSARY.md「提示词版本」): the tuned one by default, the
lean one with the user's switch for it off; neither calls the producer 「他」."""

import re

from eidolon import occasions
from eidolon.config import Settings
from eidolon.hazuki import make_up_rules, tease_rules, ticket_delivery_rules, unlock_rules
from tests.conftest import ClientFactory
from tests.fakes import context_of
from tests.test_encounters import SURPRISED, at_lesson
from tests.test_producer_profile import REPLY
from tests.test_text_turn import send_turn

HE = re.compile("他(?![们人])")


async def ran_into_her(make_client: ClientFactory, settings: Settings, tuned: bool) -> tuple[str, str]:
    client, llm, _ = await at_lesson(make_client, settings, SURPRISED, REPLY)
    switched = await client.put("/api/account/features/tuned_prompts", json={"on": tuned})
    assert switched.status_code == 204
    met = (await client.post("/api/outings/encounter", json={"character_id": "mano"})).json()
    opening = str(llm.prompts[-1])
    await send_turn(client, met["conversation_id"], "路过看看你")
    return opening, context_of(llm.prompts[-1])


async def test_tuned_by_default_lean_with_the_switch_off(make_client: ClientFactory, settings: Settings):
    tuned_opening, tuned_turn = await ran_into_her(make_client, settings, True)
    lean_opening, lean_turn = await ran_into_her(make_client, settings, False)

    assert "「制作人怎么会在这里？」" in tuned_opening and "「制作人怎么会在这里？」" not in lean_opening
    assert "# 偶遇中" in tuned_turn and "# 偶遇中" in lean_turn
    assert "不是约好的" in tuned_turn and "不是约好的" not in lean_turn
    tuned = tuned_turn.split("# 偶遇中")[1]
    lean = lean_turn.split("# 偶遇中")[1]
    assert len(lean) < len(tuned)


def test_neither_version_calls_the_producer_he():
    for lean in (False, True):
        texts = [
            occasions.say_rules("t", "s", "a", lean=lean, action=True),
            occasions.encounter_rules("练习室", "", lean=lean),
            occasions.outing_rules("看水母", 0, 3, "入口大厅", "", 30, lean=lean),
            occasions.producer_home_rules([("真乃", "早点睡", "10月24日")], lean=lean),
            unlock_rules(lean=lean),
            make_up_rules("一个回合", 2, "饼干", lean=lean),
            tease_rules("一起去了水族馆", "真乃", lean=lean),
            ticket_delivery_rules(["call"], None, {}, lean=lean),
        ]
        assert [t for t in texts if HE.search(t)] == []
    assert not HE.search(occasions.PHOTO_RULES + occasions.WITH_YOU + occasions.WITH_YOU_THIS_TIME)
    assert not HE.search(occasions.fridge_note_rules("真乃", "去了水族馆"))
