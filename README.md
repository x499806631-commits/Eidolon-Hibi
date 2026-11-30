# Eidolon Hibi

一份 Eidolon 的二次创作 fork：把「线上聊天」扩展成「能面对面待在一起」。

上游项目：[Sallyn0225/eidolon-sc](https://github.com/Sallyn0225/eidolon-sc) · 许可证：AGPL-3.0。
本仓库是它之上的改动，**不含**官方素材、语料与声音样本。

![status](https://img.shields.io/badge/license-AGPL--3.0-blue)

---

## 这个 fork 多了什么

- **约会与偶遇的语音**：她的每句话都可以念出来；你也可以**直接说话**代替打字——
  麦克风全程开着、停顿即断句；她出声时不收音，避免把她自己的话当成你说的。没配语音就退回纯文字。
- **制作人的家**：地图上的新地点。好感满 100 才能约她来，单站、气氛更近、触摸可用
  （多一处「胸口」），而且**这场约会好感只增不减**。
- **冰箱便签**：她走时在冰箱上留一张便签——以关心你的生活为主，按她的性格写。
  冰箱上最多五张、点开看全文；**所有来过家里的人都看得到彼此的便签**，她可能在聊天里提起。
- **通知中心**：对话页首的铃铛汇总未读的来信与日记（时间混排、红点、点开即已读并跳转），
  公告单独一个小喇叭。
- **约会当天的日记上锁**：那一天的日记整篇要用日记钥匙才能打开。
- **每日任务**：每天三个、可换一次、有自选券；漏掉的可以让她「补领」。
- **出图画风**：统一成 galgame CG 风格（可在配置里换）。
- **SC Line 安卓手机伴侣 APP（`mobile-app/`）**：把 283 事务所装进口袋，与电脑端共用同一份聊天、好感与记忆存档。
  支持左下角「手机伴侣」弹窗扫码直下 APK 与 6 位码绑定、纯语音 / Spine 3.6 动态立绘视频通话中途无缝互切、锁屏语音保活、纯语音听筒贴耳自动息屏、安卓锁屏主动搭话系统通知，以及 Windows `start.bat` 启动前防火墙与防休眠一键自检修复。
  👉 **安装、同 Wi-Fi 直连与出门免费异地组网（EasyTier / 贝锐蒲公英 / Tailscale）保姆级教程**：[**`手机APP使用与组网教程.md`**](手机APP使用与组网教程.md)

上面这些之外，引擎本身也被拆开了：叶月的发言、她的自主发言（照片／约会／偶遇）、
借模型钥匙的记录流程各自独立成模块，`engine.py` 只留对话引擎。

## 快速开始（Docker）

```bash
cp .env.example .env          # 按需填写；什么都不填也能跑纯文字版
docker compose up -d --build
# 打开 http://127.0.0.1:3000
```

默认用开发登录（`.env` 里的 `EIDOLON_DEV_LOGIN=1`），只适合本机自己玩；
对外部署请按 [`docs/deploy.md`](docs/deploy.md) 配好登录方式与反代。

## 可选的服务（都能不配）

| 想要 | 需要配 | 不配的后果 |
|---|---|---|
| 她说话有声音 | `FISH_AUDIO_API_KEY` + `FISH_AUDIO_VOICE_ID`（或用本地 GPT-SoVITS） | 只有文字 |
| 你能对着麦克风说话 | `STT_PROVIDER` + 对应 key（Soniox / 阿里百炼） | 只能打字 |
| 照片与背景图 | `NOVELAI_API_KEY`（或兼容接口） | 用纯色占位，不画图 |
| 她「记得」原作剧情 | 语料 + 向量化 key（见下） | 回答更泛、细节少 |

语音识别还额外要求 `EIDOLON_PROXY_SERVICES` 里包含 `stt`（或直连）。

## 语料：不随仓库分发，自己拉

剧情数据按 [ADR-0003](docs/adr/0003-corpus-and-voices-stay-private.md) 不进仓库。
它来自**公开**的两个来源：

```bash
# 1) 汉化剧情（公开仓库）
git clone --depth 1 https://github.com/ShinyGroup/SCTranslationData.git corpus/SCTranslationData

# 2) 同步进数据库（首次会补齐镜像上缺的原文剧情，约 1~2 小时；之后每次几分钟）
docker compose exec backend eidolon story sync
```

细节见 [`docs/configuration.md`](docs/configuration.md) 的「Story corpus」一节与
[ADR-0004](docs/adr/0004-untranslated-episodes-from-shinycolorsdb-mirror.md)。

## 本地音色（可选）

想用自己跑的 [GPT-SoVITS](https://github.com/RVC-Boss/GPT-SoVITS) 而不是云端声音时，
在 `local-voices/` 里放每位偶像 3–10 秒的参考音频与对应文本，格式见
[`docs/configuration.md`](docs/configuration.md) 的「本地语音」。用 Fish Audio 时不需要这个目录。

## 角色与内容

- `characters/` 下是角色配置：`characters.toml`、`sheets/`（她的性格与说话方式）、
  `hearts/`（她在意什么、每个好感档怎么说话）、`facts/`（设定资料整理）。
- 这些内容是同人性质的整理，**角色与素材的权利属于其各自的权利方**；请勿用于商业用途。
- 本项目**不附带**任何官方素材、语料库或声音样本。

## 目录

```
backend/     FastAPI + pipecat 后端（含 tests/）
frontend/    Next.js 前端（含 tests/）
mobile-app/  SC Line 安卓伴侣 APP 源码（Capacitor 7 + React + Kotlin 原生保活与通知）
characters/  角色配置
docs/        GLOSSARY、DESIGN、配置、部署、ADR
deploy/      Dockerfile、入口脚本与 Windows 启动前自检面板（preflight-check.ps1）
scripts/     运维脚本
start.bat    Windows 一键启动器（自动执行防火墙/休眠/IP 自检）
build-apk.bat 通过 Docker 一键编译签名版安卓安装包
手机APP使用与组网教程.md  手机伴侣安装、局域网与异地组网（EasyTier / 蒲公英 / Tailscale）教程
corpus/      语料（空，自行准备）
local-voices/ 本地音色（空，自行准备）
```

## 文档

- [`DESIGN.md`](DESIGN.md) —— 设计说明（为什么这么做）
- [`GLOSSARY.md`](GLOSSARY.md) —— 名词表（每个概念在代码里叫什么）
- [`docs/configuration.md`](docs/configuration.md) —— 全部配置项
- [`docs/deploy.md`](docs/deploy.md) —— 部署与运维
- [`docs/adr/`](docs/adr) —— 架构决策记录

## 许可证

AGPL-3.0，沿用上游。见 [LICENSE](LICENSE) 与 [NOTICE](NOTICE)。
本项目是粉丝作品，与权利方无关联，也不代表其立场。

---

## 上游 README（原文）

下面是上游 Eidolon 的说明，本 fork 沿用其主体设计。

---

<div align="center">

# 幻灵日比 · Eidolon Hibi

**让 283 事务所的偶像，过着她自己的日子。**

基于 [eidolon-sc](https://github.com/Sallyn0225/eidolon-sc) 的玩法 fork · 作者：山茶日记 · 全年龄

[她的日子](#-她的日子) · [完整说明（FORK.md）](FORK.md) · [怎么用](#-怎么用) · [原项目说明](#原项目-eidolon-sc-的说明)

</div>

## 🌸 她的日子

原版的偶像已经能和你聊天、打电话、记住你说过的话。幻灵日比想再往前走一步：**她不只是在等你说话，她有她自己的一天。**

- 🌙 **她会睡觉**：每天有自己的作息。半夜找她，她会迷迷糊糊地回你，偶尔小声抱怨一句；睡着时打电话过去，她会先接起来，声音还带着睡意。
- 🛁 **她会洗澡**：洗澡时发消息，她洗完出来才回你；泡澡的偶像会在浴缸里接你的电话，声音里带着浴室的回响。
- 📅 **她有每天的安排**：每天早上新排一份行程，每天还会有一点小意外。对话页她名字下面一行写着她现在大概在干嘛——「舞蹈课 · 事务所的练习室」「准备睡了」「在睡觉 💤」。
- 💗 **28 位偶像，28 颗不同的心**：什么让她开心、什么会让她受伤、每一档好感她怎么对你，都按她自己的性格写。
- 🚪 **重要的一幕**：好感度第一次走到「亲近」「亲密」门口时，不会直接跨过去——她会约你好好聊一次，把藏在心里的话说出来，然后你们的关系才往前走。
- 📔 **只写重要日子的日记**：关系变近的那天、收到喜欢的礼物的那天、你守约或失约的那天，她会写进日记。能看多少，取决于你们现在有多亲近。
- ✉️ **她会给你写信**：平时偶尔、你的生日、她的生日、节日，信纸是她的印象色。
- 📸 **出外景时她会给你发照片**：一趟外景一张现场照片，有时是和同组合队友的合照。
- 🎁 **她也会送你东西**：收到喜欢的礼物会回礼，纪念日、你的生日、旅行回来都会带点什么，收在你的纪念品柜里。
- 🤝 **她记得你答应过的事**：前一天提醒你别忘了，到了那天会问起；做到了她会开心，忘了她会小小地不满。
- 🎧 **更贴近的通话**：ASMR 模式、雨声暖炉海浪的环境音，还能按时间、季节和天气自动挑。
- ⚙️ **每项玩法都能自己关掉**：不喜欢的，在设置的「玩法」里关掉就好，只影响你自己。

> 关系走到最亲近时，她可以有恋爱的心意；怎么写在她自己的「她的心」里，按制作人的性别分两版。

每个功能是什么、怎么打开，见 **[FORK.md](FORK.md)**。

## 🚀 怎么用

和原项目一样部署（见下面原项目的「快速开始」），然后：

```bash
git checkout my-features
```

在 `.env` 里打开想要的玩法：

```
EIDOLON_SCHEDULES=1   # 行程、作息、洗澡
EIDOLON_DIARY=1       # 日记
EIDOLON_LETTERS=1     # 来信
EIDOLON_KEEPSAKES=1   # 回礼和纪念品柜
EIDOLON_REACH_OUTS=1  # 她主动找你（节日问候、洗完澡回电、重要的一幕的邀约）
```

好感度相关的玩法要配判断模型，并在管理后台打开「好感度和礼物」。

---

## 原项目 eidolon-sc 的说明

以下是原作者 [Sallyn0225](https://github.com/Sallyn0225) 的 eidolon-sc 说明，部署、配置、架构都以它为准。

<div align="center">

<img src="docs/images/landing.webp" alt="Eidolon-SC：和 283 事务所的偶像说说话" width="100%">

**和《偶像大师 闪耀色彩》的偶像实时对话的 AI 分身**

语音 · 文字 · 剧情回忆 · 跨角色共享记忆

**简体中文** · [English](README.en.md) · [日本語](README.ja.md)

[![CI](https://img.shields.io/github/actions/workflow/status/Sallyn0225/eidolon-sc/ci.yml?branch=main&style=flat-square&logo=githubactions&logoColor=white&label=CI)](https://github.com/Sallyn0225/eidolon-sc/actions/workflows/ci.yml)
[![Python](https://img.shields.io/badge/Python-3.11+-3776AB?style=flat-square&logo=python&logoColor=white)](backend/pyproject.toml)
[![FastAPI](https://img.shields.io/badge/FastAPI-009688?style=flat-square&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![Pipecat](https://img.shields.io/badge/Pipecat-WebRTC-6E56CF?style=flat-square)](https://github.com/pipecat-ai/pipecat)
[![Next.js](https://img.shields.io/badge/Next.js-16-000000?style=flat-square&logo=nextdotjs&logoColor=white)](frontend/package.json)
[![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)](frontend/package.json)
[![Docker Compose](https://img.shields.io/badge/Docker_Compose-2496ED?style=flat-square&logo=docker&logoColor=white)](docker-compose.yml)
[![License: AGPL-3.0-or-later](https://img.shields.io/badge/License-AGPL--3.0--or--later-A42E2B?style=flat-square&logo=gnu&logoColor=white)](LICENSE)

[预览](#-预览) · [特性](#-特性) · [快速开始](#-快速开始) · [配置指南](docs/configuration.md) · [部署](docs/deploy.md) · [架构决策](docs/adr/)

</div>

---

Eidolon-SC 让你以 **283 事务所制作人**的身份，和原作中的偶像打字聊天或者直接打电话。她用日语原声回答，附上中文字幕；能回忆自己在原作里经历过的剧情；还会记住你说过的事，并在偶像之间「传开」。

原作八个组合的 **28 位偶像**和事务员七草はづき都已经配好，可以直接对话。部署到公网后，任何人都能用 Google 或 GitHub 登录使用。

> [!IMPORTANT]
> 本项目是非官方的粉丝作品，与万代南梦宫及《偶像大师》系列的版权方无关，角色由 AI 扮演。剧情数据**不随仓库分发**，需要自行准备（[ADR-0003](docs/adr/0003-corpus-and-voices-stay-private.md)）；角色会通过回复间接地把剧情内容提供给登录的用户，这一风险见 [ADR-0006](docs/adr/0006-open-to-the-public-with-oauth.md)。

## 📸 预览

<p align="center">
  <img src="docs/images/call-demo.webp" alt="和真乃通话：她听懂中文，用日语原声回答，立绘随情绪换表情" width="100%">
  <br>
  <sub>打电话给真乃：你说中文，她用日语原声回答，字幕同步，立绘按每段话的情绪换表情</sub>
</p>

<table>
  <tr>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/app-dark.webp">
        <img src="docs/images/app-light.webp" alt="对话页：恋鐘想起了对灯織说过的猫">
      </picture>
      <p align="center"><sub><b>跨角色共享记忆</b>：只对灯織说过养了猫，恋鐘却说「灯織から聞いたばい」</sub></p>
    </td>
    <td width="50%">
      <img src="docs/images/outfits.webp" alt="换衣装面板">
      <p align="center"><sub><b>换衣装</b>：原作的每张卡都能穿，私服和演出服可以切换</sub></p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/images/photo.webp" alt="对话页：めぐる发来一张照片">
      <p align="center"><sub><b>她发照片</b>：开口要，她按自己的样子和当时的情境拍一张</sub></p>
    </td>
    <td width="50%">
      <img src="docs/images/gifts.webp" alt="礼物页：抽奖台、每日任务、成就、重置卡和背包里的礼物">
      <p align="center"><sub><b>礼物</b>：每天抽奖，挑她喜欢的送</sub></p>
    </td>
  </tr>
</table>

<table>
  <tr>
    <td width="33%"><img src="docs/images/phone-list.webp" alt="手机上的对话列表"></td>
    <td width="33%"><img src="docs/images/phone-chat.webp" alt="手机上的对话"></td>
    <td width="33%"><img src="docs/images/phone-call.webp" alt="手机上的通话层"></td>
  </tr>
  <tr>
    <td align="center"><sub>对话列表：按最近往来排序，可以搜中文译名、假名、罗马字和组合名</sub></td>
    <td align="center"><sub>每句日语都附中文字幕</sub></td>
    <td align="center"><sub>手机上的通话层占满全屏</sub></td>
  </tr>
</table>

<details>
<summary><b>落地页</b>：一束白光散成 29 种印象色，每一道是一位角色</summary>

<br>

<img src="docs/images/landing-tour.webp" alt="落地页的滚动叙事" width="100%">

</details>

## ✨ 特性

**和她说话**

- 🎙️ **实时语音通话**：基于 WebRTC 的全双工通话，中文、日语都能说，随时可以插话打断她。
- 🇯🇵 **日语原声 + 中文字幕**：她用日语回答，保留口癖，每句附中文字幕（[ADR-0001](docs/adr/0001-japanese-replies-with-chinese-subtitles.md)）；专有名词按读音表念对。
- 🎭 **会动的立绘**：通话时叠上原作的 Spine 立绘，会呼吸、眨眼、动嘴，随情绪换表情。原作出了新卡，每周同步一次就能穿。
- 📷 **她发照片**：你开口要，她按自己的样子和当时的情境拍一张发来，只有全年龄的内容（[配置指南](docs/configuration.md#照片)）。
- 💗 **好感度和礼物**：你说的话会让她亲近或疏远你，冒犯多了她会挂断电话、结束这段对话。每天抽奖得到礼物送给她，她会回应；做每日任务、解锁成就能多得抽奖次数。
- 💌 **搭话**：你一阵子没来，她会在对话里先说几句；越亲近来得越早（[配置指南](docs/configuration.md#搭话)）。

**她记得什么**

- 📖 **回忆原作剧情**：导入剧情库后，她只回忆**自己出场过**的正式经历。
- 🔄 **与原作同步**：一条命令同步粉丝汉化和日语原文，新卡、新活动一周内就能回忆；歌曲和演出也写进她的世界设定。
- 🧠 **跨角色共享记忆**：对灯織说过的事，恋鐘也会知道，并以「听灯織说……」的口吻提起（[ADR-0002](docs/adr/0002-shared-memory-with-source-character.md)）。她记住的事你都能查看和删除。
- 🗂️ **历史对话**：随时开新对话，旧的留着翻看，不要了可以删。
- 🪪 **制作人档案**：称呼、性别、时区和生日都能在设置里改；生日当天她会祝你生日快乐。
- 📊 **统计**：看你和她们聊了多少回合、通了多久电话、送了多少礼物，可以导出一张分享图。
- ⚡ **按需检索**：先判断这句话要不要查资料，寒暄闲聊没有额外延迟。

**部署和运营**

- 👥 **对公众开放**：Google 或 GitHub 登录，按用户限流，记忆互相隔离；用户可以彻底删除自己的数据，数据库每天加密备份到异地。
- 📦 **数据包**：对话、照片、记忆和制作人档案导出成一个 zip，在别的部署导入后接着用；好感度和礼物不随行（[ADR-0025](docs/adr/0025-data-packages-leave-affinity-and-gifts-behind.md)）。
- 🔑 **自带密钥**：用户可以填自己的 LLM、语音合成、语音识别和生图密钥，用自己的额度，满足条件时不占限额（[配置指南](docs/configuration.md#自带密钥)）。密钥只存在浏览器里（[ADR-0017](docs/adr/0017-own-api-keys-stay-in-the-browser.md)）。
- 🛠️ **后台**：看用量、花费和进行中的通话，改模型和限额不用重启，封禁用户、发公告；看不到任何人的对话和记忆。
- 🚦 **服务状态**：用户在对话列表就能看到各项服务正不正常。
- 🔌 **服务可以替换**：模型支持 OpenAI Chat Completions、Responses 和 Anthropic Messages 三种接口；语音识别、向量化各有两家可选，判断模型有三家；每项服务都可以单独走网络代理。
- 🚀 **一键部署**：Docker Compose 生产配置，自带 Caddy（自动 HTTPS）和 coturn（TURN 中继）；CI 构建镜像并发布到 GHCR。

## 🚀 快速开始

需要 Docker 与 Docker Compose，以及一个支持流式输出和工具调用的对话模型。

```sh
git clone https://github.com/Sallyn0225/eidolon-sc.git && cd eidolon-sc
cp .env.example .env    # 填写 CHAT_LLM_BASE_URL、CHAT_LLM_API_KEY、CHAT_LLM_MODEL，再加一行 EIDOLON_DEV_LOGIN=1
docker compose up --build
```

打开 <http://localhost:3000> 是落地页。点右上角的「登录」，在登录面板里选「开发登录」，随便填一个名字，同意隐私政策和使用条款、声明年满 13 岁后就进入对话列表，点一位偶像开始对话。

只填对话模型时能文字聊天。按需再补上其他服务的密钥，逐步开启语音通话、剧情回忆、记忆和立绘：

| 功能 | 需要的配置 |
|---|---|
| 文字对话 | `CHAT_LLM_*` |
| 语音通话 | `FISH_AUDIO_API_KEY`，加语音识别的 key：`SONIOX_API_KEY`（默认）或阿里云百炼的 `DASHSCOPE_API_KEY` |
| 剧情库 | 向量化的 key：`SILICONFLOW_API_KEY`（默认）或 `GEMINI_API_KEY` |
| 检索与记忆 | 向量化的 key、`SILICONFLOW_API_KEY`（重排），加判断模型：`JEV_API_KEY`（默认）、Cloudflare 或阿里云百炼的凭证 |
| 照片 | 判断模型，加生图的 key：`NOVELAI_API_KEY` |
| 立绘与招呼 | `EIDOLON_STAND_ASSETS_URL` 和存放素材的存储桶 |

每项怎么配、配了以后有什么效果，见 **[配置指南](docs/configuration.md)**；所有环境变量的说明见 [`.env.example`](.env.example)。

## 🧩 架构

```mermaid
flowchart LR
    subgraph Browser["浏览器 · Next.js"]
        Landing["落地页"]
        UI["对话列表 · 对话 · 通话层"]
        Admin["后台"]
    end

    subgraph Backend["后端 · FastAPI + Pipecat"]
        API["HTTP API"]
        Call["通话管线"]
        Engine["对话引擎"]
        Retrieval["检索"]
        Memory["记忆"]
        DB[("SQLite<br/>对话 · 照片 · 记忆 · 剧情库")]
    end

    Bucket[("对象存储<br/>立绘 · 招呼")]

    UI -- "文字回合 /api/*" --> API
    Admin --> API
    UI <-- "WebRTC 语音 + 字幕" --> Call
    Landing & UI -. "立绘、招呼音频" .-> Bucket
    API --> Engine
    Call -- "语音识别<br/>Soniox 或阿里云百炼" --> Engine
    Engine -- "Fish Audio 语音合成<br/>（带读音表）" --> Call
    Engine --> Retrieval
    Engine --> Memory
    Retrieval --> DB
    Memory --> DB
    Engine <--> ChatLLM["对话模型"]
    Retrieval <--> Judge["判断模型<br/>Jev、Clef 或阿里云百炼"]
    Retrieval <--> Emb["向量化<br/>Qwen3-Embedding 或 Gemini"]
    Retrieval <--> SF["硅基流动<br/>Qwen3-Reranker"]
    Memory <--> BgLLM["后台模型"]
    Engine <--> Image["生图<br/>NovelAI"]
```

- 打字和说话走**同一个对话引擎**，写进同一条对话记录；通话只是在引擎外面包了一层语音识别和语音合成。
- 对话模型以 `<ja>…</ja><zh>…</zh>` 的分段格式流式输出，日语一到就送去合成，不用等整段回复结束。

## 📚 文档

| 文档 | 内容 |
|---|---|
| [配置指南](docs/configuration.md) | 模型、角色、通话、立绘、剧情库、检索、记忆、照片、登录、自带密钥、网络代理、服务状态、后台的配置和效果 |
| [部署指南](docs/deploy.md) | 部署到 VPS：域名、防火墙、OAuth、剧情库每周同步、立绘与招呼素材、升级、备份与恢复、排障 |
| [`.env.example`](.env.example) | 全部环境变量及说明 |
| [架构决策记录](docs/adr/) | 为什么这样设计：日语原声、共享记忆、对公众开放、自带密钥只存在浏览器里等 |
| [`GLOSSARY.md`](GLOSSARY.md) | 领域术语表 |
| [社区玩法仓库](docs/community-forks.md) | 大家在各自 fork 上做的玩法，以及怎么登记自己的 |
| [`DESIGN.md`](DESIGN.md) · [`PRODUCT.md`](PRODUCT.md) | 视觉规范 · 产品定位 |

## 🌐 部署

生产配置 [`docker-compose.prod.yml`](docker-compose.prod.yml) 包含 caddy（HTTPS 入口）、frontend、backend 和 coturn（TURN 中继）四个服务，前后端镜像由 CI 发布到 GHCR：

```sh
docker compose -f docker-compose.prod.yml pull
docker compose -f docker-compose.prod.yml up -d
```

数据库由 `deploy/db-backup.sh` 每天加密备份到私有存储桶，默认保留 30 天。完整步骤见 [部署指南](docs/deploy.md)。

## 💻 开发

**后端**（Python 3.11+，`backend/`，用 [uv](https://docs.astral.sh/uv/)）：

```sh
cd backend
uv sync
uv run pytest && uv run pyright && uv run ruff check
uv run --env-file=../.env eidolon serve   # 启动在 :8000，读取 ../characters/characters.toml
```

**前端**（Next.js 16 + [shadcn/ui](https://ui.shadcn.com/) + Tailwind CSS v4，`frontend/`）：

```sh
cd frontend
npm install
npm run typecheck && npm test && sh scripts/check-discipline.sh
npm run build && BACKEND_URL=http://localhost:8000 npm run start   # 启动在 :3000，/api/* 转发给后端
```

- **界面**：克制的 LINE 风格，属于她的地方用她的印象色；落地页自成一个永远深色的视觉世界（[ADR-0016](docs/adr/0016-landing-page-is-its-own-visual-world.md)）。视觉规范见 [`DESIGN.md`](DESIGN.md)，组件写法的约定见 [`frontend/AGENTS.md`](frontend/AGENTS.md)。
- **立绘**：要看立绘时，前端也要带上和 `.env` 一样的 `EIDOLON_STAND_ASSETS_URL`。
- **README 的截图**：前后端都跑起来后，在 `frontend/` 下运行 `npm run readme-media`，会重新拍下 `docs/images/` 里的截图和动图。
- **CI**：每个 PR 和 main 上的推送都由 GitHub Actions 跑上面这些检查和 shellcheck，再构建两个镜像；推送到 main 或 `v*` 标签时发布到 GHCR。Dependabot 每周一提依赖更新。

## 📁 项目结构

```text
eidolon-sc/
├── backend/          # Python 后端：FastAPI + Pipecat；对话引擎、通话、检索、记忆、同步与命令行（eidolon）
│   ├── src/eidolon/
│   ├── eval/         #   重排、判断模型和记忆的评测集（只含问题与标注，不含剧情原文）
│   └── tests/
├── frontend/         # Next.js 前端：落地页、对话、通话层、设置、后台
├── characters/       # 角色配置、人设、资料、头像、读音表、世界设定
├── corpus/           # 剧情数据和镜像缓存（不进仓库）
├── deploy/           # Caddyfile、剧情库与立绘的同步脚本、数据库备份脚本
├── scripts/          # 配置 OAuth 应用的向导（setup-oauth.sh）
├── docs/             # 配置指南、部署指南、架构决策记录、README 的图片
├── docker-compose.yml          # 本地开发
└── docker-compose.prod.yml     # 生产部署
```

## 📄 许可证

本项目的代码以 [GNU Affero General Public License v3.0](LICENSE)（AGPL-3.0）或（由你选择）任何更高版本发布。如果你修改了本项目并通过网络向他人提供服务，需要向这些用户公开修改后的源代码。

许可证只覆盖仓库里的代码和文档，下面这些不在范围内：

- **原作的内容**：剧情数据、角色音色、立绘素材不在仓库中，使用时须遵守各自来源的条款（ADR-0003）。仓库里的人设、角色资料、头像和 README 的截图里，角色与设定属于原作版权方。
- **Spine Runtimes**：通话层立绘用的 [`frontend/public/vendor/spine-3.6/`](frontend/public/vendor/spine-3.6/README.md) 原样收录，适用它自己的 Spine Runtimes 许可证（[ADR-0009](docs/adr/0009-spine-runtime-without-editor-license.md)）。[`LICENSING.md`](LICENSING.md) 里有一条 AGPL 第 7 节的附加许可，允许两者组合分发。
- **字体和音效**：落地页的字体子集适用 SIL Open Font License（见 `frontend/src/app/(landing)/fonts/`）；通话音效的来源和许可见 [`CREDITS.md`](frontend/public/sounds/CREDITS.md)。

## 🙏 致谢

- [LAPLACE Eidolon](https://laplace.live/eidolon)：为虚拟主播明前奶绿打造的实时语音 AI 分身，本项目的架构参考（未复用其代码）
- [SCTranslationData](https://github.com/ShinyGroup/SCTranslationData)：剧情文本与中文翻译
- [ShinyColorsDB](https://github.com/ShinyColorsDB)：原文剧情的镜像与立绘素材
- [Pipecat](https://github.com/pipecat-ai/pipecat)：实时语音管线与 WebRTC 传输
- [Fish Audio](https://fish.audio/)：语音合成
- [Soniox](https://soniox.com/)、[阿里云百炼](https://www.aliyun.com/product/bailian)：语音识别
- [硅基流动](https://siliconflow.cn/)：Qwen3 Embedding 与 Reranker
- [Google Gemini API](https://ai.google.dev/)：Gemini Embedding（可选的向量化服务）
- [TypeSafe Jev](https://docs.typesafe.ai/)、[OpenRouter](https://openrouter.ai/)、[Cloudflare Workers AI](https://developers.cloudflare.com/workers-ai/)、[阿里云百炼](https://help.aliyun.com/zh/model-studio/decision-model-api)：判断模型
- [Spine Runtimes](https://github.com/EsotericSoftware/spine-runtimes)：立绘的播放（spine-ts 3.6）
- [im@sparql](https://sparql.crssnky.xyz/imas/)、Lantis、ふじわらはじめ、imas-db、wikiwiki：世界设定里的偶像、唱片和演出资料

<div align="center">

---

<sub>《偶像大师 闪耀色彩》及其角色的版权归 ©Bandai Namco Entertainment Inc. 所有。本项目为非官方粉丝作品，与版权方无关，角色由 AI 扮演。</sub>

</div>
