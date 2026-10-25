"""Her heart (GLOSSARY.md「她的心」): what makes each idol happy and what hurts her, weighed by
the judge model, and how she shows each tier of affinity, and the romance of
the closer tiers, told apart for a male and a female producer; for an idol under age, never
romance, whatever her file says. A broken heart keeps the backend from starting, and the
repository's own hearts load against the repository's characters."""

from dataclasses import replace
from pathlib import Path

import pytest

from eidolon.affinity import affinity_prompt
from eidolon.affinity_judge import LEVEL, QUESTIONS, questions_for
from eidolon.characters import load_characters
from eidolon.config import Settings
from eidolon.hearts import Heart, HeartsError, hearts_path, load_hearts
from tests.conftest import CharacterConfig, ClientFactory
from tests.fakes import level
from tests.test_affinity_prompt import about_now, prompted
from tests.test_affinity_prompt import settings  # noqa: F401  # the fixture: affinity on
from tests.test_retrieval_services import MANO

REPO_CHARACTERS = Path(__file__).parents[2] / "characters" / "characters.toml"

WITH_ROMANCE = Heart(
    pleased=("被叫名字",),
    hurt=("被说虚伪",),
    tiers={"trust": "平时嘴毒。", "close": "嘴硬地关心。", "intimate": "卸下防备。"},
    romance={
        "close_male": "心动却不承认（男）。",
        "close_female": "心动却不承认（女）。",
        "intimate_male": "承认喜欢（男）。",
        "intimate_female": "承认喜欢（女）。",
    },
)
WITHOUT_ROMANCE = Heart(tiers={"close": "撒娇要夸。", "intimate": "说出心事。"})


def test_the_repositorys_hearts_load_and_every_one_writes_its_romance():
    characters = load_characters(REPO_CHARACTERS, require_sheets=False)

    hearts = load_hearts(hearts_path(REPO_CHARACTERS), characters.values())

    assert set(hearts) >= {"amana", "tenka", "hana", "fuyuko"}
    for id, heart in hearts.items():
        assert heart.pleased and heart.hurt and set(heart.tiers) == {
            "cold", "distant", "trust", "close", "intimate"
        }, id
        assert len(heart.romance) == 4, id


@pytest.mark.parametrize(
    ("file", "said"),
    [
        ('[romance]\nnearly = "心动"\n', "不认识"),
        ('[tiers]\nbest = "x"\n', "没有这些档位"),
        ('pleased = "x"\n', "一列文字"),
        ("pleased = [", "读不出来"),
    ],
)
def test_a_broken_heart_keeps_the_backend_from_starting(
    characters: CharacterConfig, file: str, said: str
):
    characters.write("hearts/mano.toml", file)

    with pytest.raises(HeartsError, match=said):
        load_hearts(hearts_path(characters.path), [MANO])


def test_a_heart_for_no_character_is_refused(characters: CharacterConfig):
    characters.write("hearts/nobody.toml", 'pleased = ["x"]\n')

    with pytest.raises(HeartsError, match="nobody"):
        load_hearts(hearts_path(characters.path), [MANO])


def test_without_a_heart_the_tiers_are_as_they_were():
    assert affinity_prompt("trust", None) == []
    assert affinity_prompt("close", None) == affinity_prompt("close", None, heart=None)


def test_she_shows_her_tier_as_her_heart_says_trust_too():
    trust = affinity_prompt("trust", None, heart=WITH_ROMANCE)
    cold = affinity_prompt("cold", None, heart=WITH_ROMANCE)  # not in her file: the generic wording

    assert trust[0].startswith("平时嘴毒。")
    assert cold == affinity_prompt("cold", None)


def test_her_closer_tiers_are_romance_by_the_producers_gender():
    close_female = "\n".join(affinity_prompt("close", None, heart=WITH_ROMANCE, female_producer=True))
    intimate_male = "\n".join(affinity_prompt("intimate", None, heart=WITH_ROMANCE))

    assert "心动却不承认（女）。" in close_female and "（男）" not in close_female
    assert "承认喜欢（男）。" in intimate_male and "（女）" not in intimate_male
    for told in (close_female, intimate_male):
        assert "人设里的硬性规则照旧" in told


def test_an_idol_whose_heart_writes_romance_has_it():
    written = replace(WITHOUT_ROMANCE, romance={"close_female": "心动"})

    told = "\n".join(affinity_prompt("close", None, heart=written, female_producer=True))
    assert "撒娇要夸。" in told and "心动" in told

    without = "\n".join(affinity_prompt("close", None, heart=WITHOUT_ROMANCE, female_producer=True))
    assert "撒娇要夸。" in without and "心动" not in without

    assert written.romance_in("intimate", True) is None  # 只写了 close 那一档


def test_the_judge_weighs_her_by_her_heart():
    hearted = replace(MANO, heart=WITH_ROMANCE)

    asked = questions_for(hearted)[LEVEL]["instructions"]

    assert "被叫名字" in asked and "被说虚伪" in asked
    assert asked.startswith(QUESTIONS[LEVEL]["instructions"])
    assert questions_for(MANO) is QUESTIONS  # no heart: as every other


async def test_a_turn_with_her_in_a_close_tier_tells_her_heart(
    make_client: ClientFactory, settings: Settings, characters: CharacterConfig
):
    characters.write(
        "hearts/mano.toml",
        'pleased = ["被夸"]\nhurt = ["被催"]\n[tiers]\nclose = "会小声说喜欢和你聊天。"\n',
    )

    llm, _ = await prompted(make_client, [level(2)], kept=70, settings=settings)

    section = about_now(llm)
    assert "会小声说喜欢和你聊天。" in section


def test_the_repositorys_hearts_say_how_each_plays_her_scenes():
    characters = load_characters(REPO_CHARACTERS, require_sheets=False)
    hearts = load_hearts(hearts_path(REPO_CHARACTERS), characters.values())

    for heart in hearts.values():
        assert set(heart.scenes) == {"close", "intimate"}


def test_a_scene_for_no_door_is_refused(characters: CharacterConfig):
    characters.write("hearts/mano.toml", '[scenes]\ntrust = "x"\n')

    with pytest.raises(HeartsError, match="scenes"):
        load_hearts(hearts_path(characters.path), load_characters(characters.path).values())
