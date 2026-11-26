"""What she says of her own accord on this fork's occasions, and what she is told while one goes
on: a photo from her trip (GLOSSARY.md「外景照片」) or the one asked of her with a ticket
(「体验券」), an invitation answered and a day out told of after (「邀约」), the day out itself as
it begins, as she waits or is let down, a photo on the way, and the turns of it, at the
producer's home too (「约会」「制作人的家」), running into the producer (「偶遇」), and a favor
answered (「拜托」).

Each of what she says is a reach-out of hers with its own rules
(`ConversationEngine.speak_first`). Each rule comes in two versions (GLOSSARY.md「提示词版本」):
the tuned one, in full, and the lean one, shorter, which the user gets with their switch for
the tuned prompts off (`tuned_prompts`), to compare the two. Neither calls the producer 「他」:
the producer may be a woman (设置 → 档案)."""

from collections.abc import Sequence

from eidolon.engine import ConversationEngine, EmptyReply
from eidolon.llm import ChatLLM
from eidolon.reply_format import Segment
from eidolon.speaking import say_rules
from eidolon.store import Conversation

async def lean_for(engine: ConversationEngine, conversation: Conversation) -> bool:
    """Whether the conversation's user has the lean prompts."""
    return not await engine.tuned_prompts(conversation.user_id)


PHOTO_RULES = """# {title}
{situation}
在回复的最前面、第一个 <ja> 之前写一个照片标签，一行一栏：
<photo>
shot: selfie 或 other（别人帮你拍）
framing: portrait、upper body、cowboy shot、full body 选一个；自拍只能选 portrait 或 upper body
place: 2–4 个英文 tag，写这里是什么地方、室内还是室外、时段或天气、光线{place}
outfit: {outfit}
action: 2–4 个英文 tag，你的动作、表情
{others}{you}scene: 一句简短的英文，写画面怎么摆：谁在画面哪一边、看着哪里、手里拿着什么、背景里有什么
words: （可以不写）照片里真的会有的字，一个完整的词或短语，日语或英语都可以，越短越稳，最好四个字以内，例如招牌、站名
words_on: 有 words 时写这段字在哪里，英文短语
note: 一句中文，写这是一张什么样的照片，只给你自己回看
</photo>
- scene 和 tag 只写画面里真的有的东西：不用比喻，不写否定（不想要的就别提），左右写成画面的左右（on the left side of the picture），颜色用纯颜色词（red、pink，不用 peach、brick red 这种带着东西的颜色名）。
- 不写发色、瞳色、发型、身材，也不写画风或画师；{nobody}
- 照片只有全年龄的内容。
- 标签后面用 <ja><zh> 写一到两段：{talk}照你的性格和口吻。
- 不说要给制作人打电话。"""
"""How she is to send the producer a photo unasked, or asked with a ticket: what for
(`title`, `situation`), and what to tell of it. The tag is what the picture is drawn from, so
both versions have all of it."""

OUTFIT_FREE = "1–4 个英文 tag，你穿的衣服"
WITH_YOU = """you: 制作人今天也在。想和制作人一起留个纪念、把制作人也拍进去，就写 yes，再加 1–3 个英文 tag 写制作人在照片里做什么（例如 yes, standing next to you, peace sign）；只拍你们就写 no。制作人的样子不用写
"""
"""What she is told of having the producer in the photo, where they were there with her."""
WITH_YOU_THIS_TIME = """you: 制作人今天也在，这次把制作人也拍进去：写 yes，再加 1–3 个英文 tag 写制作人在照片里做什么（例如 yes, standing next to you, peace sign）。制作人的样子不用写
"""
"""What she is told where the producer is to be in the photo this time."""
ALONE = "照片里只有你一个人。"


def photo_rules(
    title: str, situation: str, talk: str, *, place: str = "", outfit: str = OUTFIT_FREE,
    others: str = "", nobody: str = ALONE, you: str = "",
) -> str:
    """`PHOTO_RULES` for one kind of photo she sends; with `you` (`WITH_YOU`), where the
    producer was there and may be in it."""
    return PHOTO_RULES.format(
        title=title, situation=situation, place=place, outfit=outfit, others=others,
        you=you, nobody=nobody, talk=talk,
    )


TRIP_PHOTO_SITUATION = "你今天在{where}出外景，现在是空下来的一会儿。{together}你想给制作人发一张这里的照片，再说几句。"
"""What she is told of her trip, sending a photo from it (GLOSSARY.md「外景照片」)."""

TRIP_PHOTO_TOGETHER = "和你一起来的有{names}，照片可以是你一个人的，也可以是和她们的合照。"
TRIP_PHOTO_ALL_TOGETHER = "和你一起来的有{names}，这次拍一张和她们的合照（group 写 yes）。"

TRIP_PHOTO_OTHERS = """group: 和她们的合照写 yes，只拍你自己写 no
others: 合照时每个人分开写，用括号里的英文名开头、斜杠隔开，各 2–4 个英文 tag，写她穿什么、在做什么，大家的衣服和动作要不一样，例如 hiori: navy coat, holding camera / meguru: yellow hoodie, waving
合照要拍得近一点，大家的脸才看得清：两个人 framing 最远写 cowboy shot，三个人以上写 upper body，不要拍全身远景；scene 里写大家挨着站、凑在一起
"""
"""What she is told of the others on the trip with her."""

WANTS_TO_SEND_TRIP_PHOTO = "（制作人这会儿没在和你说话。你想给制作人发一张外景的照片。）"
WANTS_TO_SEND_ASKED_PHOTO = "（制作人用拍照券拜托你拍一张照片。）"
WANTS_TO_ANSWER_DATE = "（制作人刚刚约你出去。）"
WANTS_TO_TAKE_OUTING_PHOTO = "（制作人举起手机，说要和你拍一张合照。）"
WANTS_TO_SAY_WAITING = "（约好的时间到了，你已经到了约会的地方。你想给制作人发几句。）"
WANTS_TO_GREET_ENCOUNTER = "（你碰巧遇到了制作人，制作人就在你面前。你先开口。）"
WANTS_TO_GREET_ON_DATE = "（制作人刚刚到了约会的地方，就在你面前。你先开口。）"
WANTS_TO_TALK_MISSED_DATE = "（今天约好的约会，制作人一直没有来。你想给制作人发几句。）"
WANTS_TO_TALK_AFTER_DATE = "（今天和制作人一起出去回来了。制作人这会儿没在和你说话。你想先给制作人发几句。）"
"""What stands where the user's words would be, as she speaks first on each occasion."""


def _photo_tag(said: tuple[list[Segment], str | None]) -> tuple[list[Segment], str]:
    words, tag = said
    if tag is None:
        raise EmptyReply("对话模型没有写照片标签")
    return words, tag


async def outing_photo(
    engine: ConversationEngine, conversation: Conversation, llm: ChatLLM, where: str,
    place_tags: str, wish: str,
) -> tuple[list[Segment], str]:
    """A photo of her and the producer taken out together now (GLOSSARY.md「约会」), at
    `where`, drawn with `place_tags`, as the user wished it (`wish`, may be empty): what
    she says as it is taken, and its tag, by what they were doing as the history has it.
    Raises EmptyReply if she says nothing or writes no photo tag."""
    rules = photo_rules(
        "约会中的合照",
        f"你和制作人正在约会，现在在{where}。制作人拿出手机，要和你拍一张合照。"
        "照片里你们在做的事、你的表情，照最近这几句里你们正在做的事来写。"
        + (f"制作人想要的样子：{wish}。" if wish else ""),
        "拍完照随口说的一两句。",
        place=f"（这里是：{place_tags}）",
        you=WITH_YOU_THIS_TIME,
        nobody="照片里只有你和制作人，没有别的人。",
    )
    return _photo_tag(await engine.speak_first(conversation, llm, rules, WANTS_TO_TAKE_OUTING_PHOTO))


async def encounter_opening(
    engine: ConversationEngine, conversation: Conversation, llm: ChatLLM, where: str, scene: str
) -> list[Segment]:
    """What she says first as she runs into the producer at `where` (GLOSSARY.md「偶遇」),
    surprised to: as she would, by her heart and her affinity. Raises EmptyReply."""
    lean = await lean_for(engine, conversation)
    rules = say_rules(
        "偶遇",
        f"你正在{where}做自己的事，{scene}没想到碰巧遇到了制作人，你们现在面对面。",
        "先开口，照你的性格和你对制作人现在的好感，表现出意外（比如「制作人怎么会在这里？」"
        "「没想到在这里遇到你」），再顺着说点什么。"
        if not lean else "先开口，照性格和好感表现出意外，再顺着说点什么。",
        lean=lean, action=True,
    )
    said, _ = await engine.speak_first(conversation, llm, rules, WANTS_TO_GREET_ENCOUNTER)
    return said


async def waiting_for_date(
    engine: ConversationEngine, conversation: Conversation, llm: ChatLLM, what: str
) -> list[Segment]:
    """What she says first on the day out (`what`, GLOSSARY.md「约会」) as its time comes:
    that she is there already, waiting for the producer. Raises EmptyReply."""
    lean = await lean_for(engine, conversation)
    rules = say_rules(
        "约会的日子",
        f"今天你和制作人约好了一起{what}，约好的时间到了，你已经到了约好的地方。",
        "照你的性格和现在的心情，问制作人还记不记得今天的约定，告诉制作人你已经在那里等着了。"
        if not lean else "问制作人还记不记得今天的约定，说你已经在等了。",
        lean=lean,
    )
    said, _ = await engine.speak_first(conversation, llm, rules, WANTS_TO_SAY_WAITING)
    return said


async def outing_opening(
    engine: ConversationEngine, conversation: Conversation, llm: ChatLLM, what: str, where: str,
    late_minutes: int,
) -> list[Segment]:
    """What she says first as the producer meets her for the day out (`what`) at `where`
    (GLOSSARY.md「约会」): a greeting as she would, by her heart and her affinity, and how
    they might spend it, she proposing or asking the producer, as she is. Raises EmptyReply."""
    lean = await lean_for(engine, conversation)
    late = (
        f"制作人比约好的时间晚到了 {late_minutes} 分钟，你等了很久，可以按你的性格先说一句。"
        if late_minutes > 0 else ""
    )
    rules = say_rules(
        "约会开始",
        f"你和制作人约好了今天一起{what}。你在{where}等着，制作人刚刚到了，你们现在面对面。{late}",
        "先打招呼，招呼的样子照你的性格和你对制作人现在的好感；再商量今天怎么玩：性格开朗主动的"
        "可以自己说想先去哪、想玩什么；内向的可以问制作人想去哪、让制作人来决定。"
        if not lean else "照性格和好感打招呼，再商量今天怎么玩（主动的自己提，内向的问制作人）。",
        lean=lean, paragraphs="一到三段", action=True,
    )
    said, _ = await engine.speak_first(conversation, llm, rules, WANTS_TO_GREET_ON_DATE)
    return said


async def missed_date(
    engine: ConversationEngine, conversation: Conversation, llm: ChatLLM, what: str
) -> list[Segment]:
    """What she says first when the producer never came to the day out they had planned
    for today (`what`, GLOSSARY.md「约会」). Raises EmptyReply if she says nothing."""
    lean = await lean_for(engine, conversation)
    rules = say_rules(
        "约会落空了",
        f"今天你和制作人约好了一起{what}，你等了很久，制作人一直没来，也没有消息。",
        "照你的性格：失落、委屈或生气，也可以问制作人怎么了。"
        if not lean else "照性格失落、委屈或生气，也可以问怎么了。",
        lean=lean, paragraphs="一到三段",
    )
    said, _ = await engine.speak_first(conversation, llm, rules, WANTS_TO_TALK_MISSED_DATE)
    return said


async def send_trip_photo(
    engine: ConversationEngine, conversation: Conversation, llm: ChatLLM, place: str,
    with_names: Sequence[str], all_together: bool = False,
) -> tuple[list[Segment], str]:
    """What she says first in `conversation` on a trip to `place` (GLOSSARY.md「外景照片」),
    with the others of her unit named in `with_names` if any, sending the producer a
    photo from there: its segments and the photo tag she wrote. Raises EmptyReply if
    she says nothing, or writes no photo tag."""
    together = bool(with_names)
    rules = photo_rules(
        "外景的照片",
        TRIP_PHOTO_SITUATION.format(
            where=place,
            together=(
                (TRIP_PHOTO_ALL_TOGETHER if all_together else TRIP_PHOTO_TOGETHER).format(
                    names="、".join(with_names)
                ) if together else ""
            ),
        ),
        "这是哪里、在干什么、有什么想跟制作人分享的。",
        place=f"，要看得出是{place}",
        others=TRIP_PHOTO_OTHERS if together else "",
        nobody="照片里只有你，或者你和一起来的她们，没有别的人。" if together else ALONE,
    )
    return _photo_tag(await engine.speak_first(conversation, llm, rules, WANTS_TO_SEND_TRIP_PHOTO))


async def send_asked_photo(
    engine: ConversationEngine, conversation: Conversation, llm: ChatLLM, wish: str,
    outfit_tags: str | None,
) -> tuple[list[Segment], str]:
    """The photo the producer asked her for with a ticket (GLOSSARY.md「体验券」), what
    they asked for said in `wish`, the outfit's tags, if known, to write as its
    `outfit`: what she says sending it and her photo tag. Raises EmptyReply if she says
    nothing, or writes no photo tag."""
    rules = photo_rules(
        "制作人想要的照片",
        f"制作人用拍照券拜托你拍一张照片：{wish}。你很乐意，现在就拍一张发给制作人，再说几句。",
        "拍了什么、穿着它的感觉、想对制作人说的话。",
        outfit=f"照抄这几个 tag：{outfit_tags}" if outfit_tags else OUTFIT_FREE,
    )
    return _photo_tag(await engine.speak_first(conversation, llm, rules, WANTS_TO_SEND_ASKED_PHOTO))


async def accept_date(
    engine: ConversationEngine, conversation: Conversation, llm: ChatLLM, when: str, what: str
) -> list[Segment]:
    """What she says, the producer having just invited her to `what` on `when` with a
    ticket (GLOSSARY.md「体验券」「邀约」). Raises EmptyReply if she says nothing."""
    lean = await lean_for(engine, conversation)
    rules = say_rules(
        "邀约",
        f"制作人用邀约券约你{when}一起{what}。",
        "照你的性格和你们现在的关系回应：可以开心、害羞、嘴硬，但你会去。"
        "可以说说你期待什么、想穿什么、想先做什么。"
        if not lean else "照性格和关系回应（开心、害羞、嘴硬都行），但你会去。",
        lean=lean,
    )
    said, _ = await engine.speak_first(conversation, llm, rules, WANTS_TO_ANSWER_DATE)
    return said


async def after_date(
    engine: ConversationEngine, conversation: Conversation, llm: ChatLLM, what: str,
    with_photo: bool, with_you: bool = False,
) -> tuple[list[Segment], str | None]:
    """What she says first, back from `what` with the producer today (GLOSSARY.md
    「邀约」): how it was, and, `with_photo`, a photo taken there and its tag, the
    producer in it if she likes, or, `with_you`, this time. Raises EmptyReply if she
    says nothing, or writes no photo tag where she is to."""
    talk = "今天过得怎么样、印象最深的一刻、想对制作人说的话。"
    situation = f"今天下午你和制作人一起{what}，刚刚分开回到家。"
    if with_photo:
        rules = photo_rules(
            "约会之后", situation + "你想发一张今天拍的照片给制作人，再聊聊今天。", talk,
            you=WITH_YOU_THIS_TIME if with_you else WITH_YOU,
            nobody="照片里只有你，或者你和制作人，没有别的人。",
        )
    else:
        lean = await lean_for(engine, conversation)
        rules = say_rules(
            "约会之后", situation + "你想聊聊今天。", talk, lean=lean, paragraphs="一到三段"
        )
    said, tag = await engine.speak_first(conversation, llm, rules, WANTS_TO_TALK_AFTER_DATE)
    if with_photo and tag is None:
        raise EmptyReply("对话模型没有写照片标签")
    return said, tag


async def favor_reply(
    engine: ConversationEngine, conversation: Conversation, llm: ChatLLM, rules: str, wants: str,
    with_photo: bool = False,
) -> tuple[list[Segment], str | None, str]:
    """What she says first in `conversation` about a favor the producer asked
    (GLOSSARY.md「拜托」), as `rules` say, `wants` where the user's words would be; and,
    `with_photo`, the photo tag she wrote; and all the model wrote, for what she answered
    outside her lines (`<answer>`). Raises EmptyReply if she says nothing, or writes no
    photo tag where she is to."""
    raw: list[str] = []
    said, tag = await engine.speak_first(conversation, llm, rules, wants, raw)
    if with_photo and tag is None:
        raise EmptyReply("对话模型没有写照片标签")
    return said, tag, "".join(raw)


FACE_TO_FACE = "- 制作人用（动作：……）写的是制作人当面做的事，自然地回应。"


def encounter_rules(where: str, scene: str, *, lean: bool = False) -> str:
    """What her text turns are told while she and the producer ran into each other at `where`
    (GLOSSARY.md「偶遇」)."""
    if lean:
        return (
            f"# 偶遇中\n你在{where}碰巧遇到了制作人，面对面说话。{scene}\n"
            "- 当面的口吻，可用（）写小动作；（动作：……）是制作人做的事。由制作人决定什么时候走。"
        )
    return (
        f"# 偶遇中\n你在{where}碰巧遇到了制作人，你们现在面对面。{scene}\n"
        "- 不是约好的，是碰巧遇到的；你本来在这里做自己的事。用当面说话的口吻；做了什么小动作，"
        "可以在中文字幕里用（）简短写一句。\n"
        f"{FACE_TO_FACE}\n"
        "- 不要自己说要走或者结束，由制作人决定。"
    )


def outing_rules(
    what: str, stop: int, stops: int, where: str, scene: str, late: int, *, lean: bool = False
) -> str:
    """What her text turns are told while she is out with the producer (GLOSSARY.md「约会」), at
    the `stop`th (from 0) of `stops`, `where`; `late` the minutes the producer was late, to
    say once."""
    if lean:
        late_line = f"制作人晚到了 {late} 分钟，见面说一句就别再提。" if late > 0 else ""
        return (
            f"# 约会中\n你和制作人正在约会：{what}。第 {stop + 1}/{stops} 站：{where}。{scene}\n"
            "- 面对面，不是发消息；可用（）写小动作；（动作：……）是制作人做的事。"
            f"聊这一站的事，偶尔发生点小事；去下一站、结束由制作人决定。{late_line}"
        )
    late_line = (
        f"\n- 制作人比约好的时间晚到了 {late} 分钟，你等了很久；见面时按你的性格说一句，之后就不要再提。"
        if late > 0 else ""
    )
    return (
        f"# 约会中\n你和制作人正在约会：{what}。"
        f"现在在第 {stop + 1} 站（共 {stops} 站）：{where}。{scene}\n"
        "- 你们是面对面在一起，不是在发消息或打电话。用当面说话的口吻；看到什么、做了什么小动作，"
        "可以在台词的中文字幕里用（）简短写一句。\n"
        f"{FACE_TO_FACE}\n"
        "- 围绕这一站能看到、能做的事聊；隔几轮可以自然地发生一点小事，不要每轮都有。\n"
        "- 不要自己说去下一站或结束约会，由制作人决定。"
        f"{late_line}"
    )


def producer_home_rules(notes: Sequence[tuple[str, str, str]], *, lean: bool = False) -> str:
    """What is added while the day out is at the producer's home (GLOSSARY.md「制作人的家」):
    a visit; the `notes` the others left on the fridge (GLOSSARY.md「冰箱」), whose, what, which
    day, newest first."""
    told = "".join(f"\n- 冰箱上贴着{name}写的便签：「{note}」（{day}）" for name, note, day in notes)
    if lean:
        mention = "看到别人的便签可能会提（按你的性格和与那人的关系）。" if notes else ""
        return (
            "\n# 在制作人家里\n你来做客：比平常放松，也有点新鲜和紧张；"
            f"可以随口提家里的东西，关心制作人吃得好不好、睡得够不够。{mention}{told}"
        )
    mention = (
        "\n- 看到冰箱上别人的便签时，可能会提起来（感叹、惊讶、吃醋、或装作没看见），按你的性格和与那人的关系。"
        if notes else ""
    )
    return (
        "\n# 在制作人家里\n你来制作人家里做客。\n"
        "- 比平常放松，也有一点新鲜和紧张；怎么相处照你的性格和你们现在的关系。\n"
        "- 制作人家里的东西、生活的痕迹都看得见，可以随口提一提，"
        "也可以关心一下制作人平时吃得好不好、睡得够不够。"
        f"{told}{mention}"
    )


OUTING_SUMMARY = """下面是{name}和制作人今天{event}（{what}）时的全部对话。请整理成 JSON，只输出 JSON：
{{"recap": "用{name}自己的口吻、第一人称写两三句，回顾今天的{event}：去了哪、印象最深的瞬间、心情",
"memory": "第三人称一句话，以「{name}」开头，写她和制作人今天{event}的事和最重要的一两个细节，以后她能想起来",
"news": "第三人称一句话，以「{name}」开头，写成别的偶像会听说的样子，只说大概，不写私密的细节",
"moment": "以「{name}」开头的一句话，写今天对她来说最重要的一刻，给她写日记用",
"score": 一个 -{max_score} 到 {max_score} 的整数，{name}对这次{event}有多满意：很开心、被好好对待是正数，被冷落、被惹生气是负数，普通就是 0 附近}}
只写对话里真的发生过的事，不要编。不满意的时候，recap 和 moment 最多写到对制作人有一点小埋怨，不要写得更重。"""
"""How the background model sums a day out up as it ends, for both versions: what it writes
is kept, so it is asked for in full."""


def fridge_note_rules(name: str, recap: str) -> str:
    """How she, `name`, writes the note she leaves on the producer's fridge as she goes
    (GLOSSARY.md「冰箱」), the day's `recap` told her. Asked of the background model, which has
    nothing else of her, so her name is told it."""
    return (
        "# 在冰箱上留一张便签\n"
        f"你是{name}。你刚从制作人的家里回来，走的时候在制作人的冰箱上贴了一张便签。\n"
        f"今天发生的事：{recap}\n"
        "- 便签的核心是关心制作人的生活：吃饭、睡觉、熬夜、天气、"
        "身体、下次见面前要做的事——越具体越好，像真正记得对方怎么过日子的人写的。\n"
        "- 在关心之外，再少量表达一点你自己的情绪（不舍、开心、有点在意、"
        "害羞——适可而止，一两句就够，别把它写成告白）。\n"
        "- 只写 JSON：{\"note\": \"便签上那几行字，不超过 40 字，用你的口吻\", "
        "\"message\": \"点开才看得到的整段，先叮嘱制作人的生活，"
        "再带一点自己的心情，2~4 句\"}\n"
        "- 一定要是**你写的**：用你自己的说话方式（口癖、对制作人的称呼、"
        "句子长短、是不是爱开玩笑），带上你自己的习惯和生活里的细节"
        "（工作、作息、平时在忙什么），让制作人一眼就能认出是你写的；"
        "不要写成放之四海而皆准的祝福语。\n"
        "- 别写接下来要约会的事。"
    )
