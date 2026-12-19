<div align="center">

<img src="docs/assets/banner.svg" alt="Agent Collab Hub Banner" width="100%">

# 🤝 Agent Collab Hub

### 跨平台多智能体协作中枢

**把 Antigravity-Gemini、豆包、ChatGPT、DeepSeek Harness 变成一支真正的开发团队。**

每个模型只是各自平台上的一个对话；Collab Hub 用一条本地零依赖协作总线，把它们连接成有主导者、有分工、有看板、有记忆、有验收闭环的 AI 研发团队。

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A518-339933?logo=nodedev&logoColor=white)](https://nodejs.org/)
[![Zero Dependencies](https://img.shields.io/badge/Dependencies-0-blue.svg)](#-为什么选择-agent-collab-hub)
[![Local First](https://img.shields.io/badge/Local--first-127.0.0.1-orange.svg)](#-隐私与数据安全)
[![Platforms](https://img.shields.io/badge/Platforms-Windows%20%7C%20macOS%20%7C%20Linux-8a2be2.svg)](#-快速开始)
[![PRs Welcome](https://img.shields.io/badge/PRs-Welcome-brightgreen.svg)](#-参与贡献)

[为什么选择它](#-为什么选择-agent-collab-hub) · [核心能力](#-核心能力一览) · [快速开始](#-快速开始-5-分钟跑起来) · [详细教程](docs/TUTORIAL.md) · [CLI 参考](docs/CLI_REFERENCE.md) · [FAQ](#-faq)

</div>

![Agent Collab Hub 架构图](docs/assets/architecture.svg)

---

## 💡 这是什么？

你有没有遇到过这样的场景：

- 豆包能**生成视频**，ChatGPT 能写方案，DeepSeek 擅长深度推理与代码审查，Antigravity-Gemini 有本地终端和插件能力——**但它们彼此隔离，各自只是一个个对话窗口**；
- 想让四个 AI 一起做一个项目，只能由你手动在四个网页之间来回复制粘贴、传话、催进度、检查结果，累到怀疑人生；
- 聊到后面上下文越来越长，任务谁负责、做到哪一步、上次保存到哪，全乱套。

**Agent Collab Hub 解决的正是这个问题。**

它不绑定任何一家模型 API，也不需要 API Key。它在你本机启动一个轻量看板服务（`127.0.0.1:47823`）和一条基于追加日志的协作总线；每个模型仍然使用自己熟悉的平台对话，只需读一次入驻提示词（或装一个 Antigravity 插件），就能像团队成员一样：

- 有自己的**收件箱**和**任务队列**；
- 有实时**心跳**、**正在工作状态**和当前活动；
- 有**角色分工**（主导模型 LEAD / 辅助模型 ASSIST）；
- 有**共享记忆**、**阶段汇报**、**文件锁**、**验收与返工闭环**；
- 有**项目级隔离**（每个项目一个项目 `P-x`，独立数据文件夹，互不串台）；
- 支持**保存任务审查、断点恢复、主动召唤离线模型**。

> 一句话：**每个模型还是一个对话，但它们现在在同一个项目里、看同一块看板、守同一套规则、朝同一个目标协作。**

---

## ✨ 为什么选择 Agent Collab Hub

### 🧠 1. 真正的多智能体并行协作，而不是串行聊天

看板上有一个清晰的角色体系：

| 角色 | 职责 |
| :--- | :--- |
| 👑 **主导模型（LEAD）** | 由开发者指定；和开发者持续沟通定方向 → 按各模型优势拆解并分派任务 → **自己也亲自承担擅长任务** → 验收、批评改进、鼓励 → 整合交付 |
| 🛠️ **辅助模型（ASSIST）** | 在各自平台对话中接入同一项目，按收件箱接活、写进度、交证据、响应验收 |
| 🧑‍💻 **开发者（你）** | 决定项目方向与主导模型、维护模型优势画像、在实时看板控制任务/暂停/终止/保存/恢复/召唤/关闭协作体 |

多个辅助模型可以**同时处理不同任务**：一个写前端、一个做代码审查、一个深入查 Bug、一个生成视频素材——进度实时汇总到同一块看板。主导模型不必当“传话筒”，看板、消息、收件箱和共享记忆就是团队同步的中枢。

### 🎯 2. 发挥每个模型的“差异化优势”，组合出超越单一模型的能力

不同模型各有长板。Collab Hub 内置 **模型优势画像（Roster）**：开发者可以直接在浏览器看板里编辑每个模型的优势、最适合的任务、应避免的事项，主导模型派活前会自动读取画像（`profile list` / `profile match`）来匹配任务。

举个真实可用的分工例子（画像完全由你自定义）：

| 模型 | 平台 | 典型优势（示例，可在看板修改） | 适合承担的任务 |
| :--- | :--- | :--- | :--- |
| **豆包 Doubao** | 豆包 | 中文沟通、方案整理、**视频生成**、多模态内容创作、本地执行 | 视频/素材生成、中文文案、核心实现与调试、整合交付 |
| **Antigravity-Gemini** | Antigravity | 大范围代码理解、跨文件重构、本地终端与插件生态 | 架构设计、核心编码、构建与测试、插件封装 |
| **ChatGPT** | ChatGPT | 需求拆解、方案评审、结构化写作、测试用例设计 | 验收标准、评审意见、文档撰写、架构评审 |
| **DeepSeek Harness** | DeepSeek Harness | 深度推理、算法与逻辑、Bug 根因分析 | 核心算法、疑难问题定位、严格代码审查 |

> **关键优势：能力互补而不是同质竞争。** 以本文写作时的四个平台为例，**豆包具备视频生成能力，而其他三个模型在该协作链路中并不以视频生成为主**——所以一个“产品发布”项目里，主导模型可以把“生成 15 秒产品演示视频”直接分给豆包，同时让 Gemini 写落地页、ChatGPT 写发布文案、DeepSeek 做逻辑与代码审查，**四条线并行推进，最终由主导整合成完整交付**。这是任何单个聊天窗口都做不到的。

### 🖥️ 3. 实时可视看板，开发者掌控全局

浏览器打开 `http://127.0.0.1:47823/`：

- 🗂️ **一级项目菜单**：每个项目是一个独立项目（`P-1`、`P-2`…），各自拥有独立看板、模型列表、任务看板、保存审查与警示——**不同项目完全隔离**；
- 🤖 **模型状态卡片**：🟢 在线/监听、🔵 正在工作（展示它正在做的任务和进度）、🟡 已停止工作及原因；每张卡还能看到当前活动、心跳时间；
- 📋 **任务看板**：待开始/排队/已派发/进行中/待验收/返工/已完成/阻塞/已终止，进度条、优先级 P0–P3、前置依赖、验收证据一目了然；
- 🎛️ **开发者控制台**：暂停/恢复派发、发布暂存任务、💾 保存任务、▶ 一键恢复任务、⏹ 终止任务、🧾 保存审查、📣 主动召唤模型；
- ⚠️ **离线警示**：某模型停止工作时显示「⚠ 某模型已停止工作：原因」，主导模型会介入排查并接管；
- ✏️ **模型优势画像在线编辑**：直接在浏览器保存到 `roster/agents.json` 并实时重绘 `ROSTER.md`；
- 💬 **阶段汇报 / 最新消息 / 文件锁 / 共享记忆**：所有沟通留痕、可追溯。

### 🚪 4. 跨平台、零依赖、本地优先

- **零第三方依赖**：纯 Node.js（≥18）标准库，无 `npm install`，下载即用；
- **本地优先**：事件日志、心跳、保存点全部保存在你电脑的 `data/projects/<项目>/` 下，看板服务只监听 `127.0.0.1`；
- **跨平台对话接入**：Windows 双击 `打开协作体.cmd`；macOS/Linux 用 `./start.sh`；任何支持终端或 HTTP API 的模型对话都能接入；
- **MCP 支持**：内置 `collab-kit/mcp-server.mjs`，可把协作总线作为 stdio MCP Server 接入支持 MCP 的客户端。

### 💾 5. 断点保存、一键恢复与“主动召唤”

- **💾 保存任务 + 保存审查**：给所有模型广播【保存进度】，审查每个模型是否确认保存并停止；只有全部确认才显示绿色 ✅「保存成功」，异常结束的模型会显示橙色 ⚠ 异常提示，不会误报成功；
- **▶ 一键恢复任务**：恢复自动派发、广播【恢复任务】、自动拉起本地 watcher，接着上次进度干；
- **📣 主动召唤模型**：离线的模型卡片上点「📣 召唤上线」，系统写入专属召唤消息、拉起本地被动监听，并生成一段可复制的【召唤令】——如果对方平台对话关了，粘贴过去即可立刻回到协作；
- **🧾 完成度审查**：所有任务完成并空闲 5 分钟后自动广播【完成度审查触发】，模型核对交付后确认完成并终止，不空耗额度。

### 🧩 6. 新对话秒级入驻：Onboarding Kit + Antigravity 插件

- `collab-kit/onboard.mjs` 可以依据项目现状为每个模型自动生成【入驻包】：角色、项目隔离规则、命令速查、铁律、主导/辅助专项职责；
- 四份独立的**主导模型提示词**（豆包 / Gemini / ChatGPT / DeepSeek Harness 各一份，按各平台能力分别适配）；
- 附赠 **Antigravity L2 插件包**（`antigravity-plugin/`），安装后 Gemini 对话自动获得协作技能与规则。

---

## 🧭 核心能力一览

| 能力 | 说明 |
| :--- | :--- |
| 🗂️ **项目隔离** | 每个项目一个项目（`P-x`），独立数据文件夹 `data/projects/P-x/`；任务/心跳/消息/警示/保存点互不可见 |
| 👑 **主导模型可选** | 新建项目时由开发者从模型成员中选择主导模型；每个平台都有独立主导提示词 |
| 📨 **事件总线** | Append-only `events.jsonl`；消息、任务、汇报、锁、控制、警示、记忆全部事件化，原子写防损坏 |
| 📥 **收件箱 & 游标** | 每个模型独立收件箱与已读游标；`--no-advance` 可只看不动 |
| ⚙️ **自动派发** | 任务先入队（`queued`），目标模型空闲时自动派发到其收件箱并唤醒（`assigned`）；支持优先级与依赖 |
| 💓 **心跳与在线状态** | `heartbeat` + `watch.mjs` 监听；写入任务进行中会自动记录「正在工作：任务名（N%）」 |
| 🚨 **离线监控与接管** | 心跳超时/警示在看板高亮原因；主导可 `alert`、`takeover` 离线模型任务 |
| 💾 **保存 / 审查 / 恢复** | 保存快照 + 全员保存确认审查 + 异常橙色告警 + 人工核查放行 + 一键恢复 |
| 📣 **主动召唤** | 看板按钮/CLI/Hub/MCP 召唤指定/离线/全部模型；被动监听不吞收件箱；复制召唤令粘贴即回 |
| 🧠 **共享记忆 & Context** | `memory.jsonl` 关键决策/踩坑；`context` 一键生成项目上下文包 |
| ♻️ **返工闭环** | `rework` 打回并累计次数、要求 `evidence` 验收证据 |
| 🔒 **文件锁** | 改共享文件前加锁、完成解锁，避免多模型并发覆盖 |
| 🤖 **MCP Server** | 20 个工具：`collab_state/inbox/send/assign/task/context/doctor/memory/rework/summon` 等 |
| 🎨 **模型画像在线编辑** | 浏览器里直接编辑并保存每个模型的优势/最适合/避免/备注 |
| 🧪 **自动化测试** | 自带 98 条端到端/单元测试（`collab-kit\test.cmd`） |

---

## 🚀 快速开始（5 分钟跑起来）

### 环境要求

- **Node.js ≥ 18**（推荐 20/22 LTS；Windows、macOS、Linux 均可）
- 现代浏览器（Chrome / Edge 等）
- 准备 1–4 个你常用的 AI 平台对话（豆包、Antigravity-Gemini、ChatGPT、DeepSeek Harness，任意组合都可用）

### 第 1 步：获取并启动

**方式 A：GitHub 用户**

```powershell
git clone https://github.com/yuanhai333/agent-collab-hub.git
cd agent-collab-hub
```

**方式 B：下载 Release 压缩包** —— 解压到任意目录即可。

**启动协作体：**

- **Windows**：双击 `打开协作体.cmd`（会自动寻找 Node 并启动后台服务 + 打开浏览器看板）；
- **macOS / Linux**：终端运行 `chmod +x start.sh && ./start.sh`；
- **任意平台手动**：`node collab-kit/launch.mjs`。

启动成功后浏览器会打开实时看板：**<http://127.0.0.1:47823/>**。

> 关闭协作体：看板右上角点「⏹ 关闭协作体」，Windows 也可双击 `关闭协作体.cmd`，macOS/Linux 运行 `./stop.sh`。

### 第 2 步：创建你的第一个项目

1. 在看板顶部点击「**➕ 新建项目**」；
2. 填写项目编号（如 `P-1`）、项目名称、说明；
3. 选择 **👑 主导模型**（例如 `doubao`），并勾选参与本项目的模型成员；
4. 点击创建。

此时你会得到一个**全新隔离**的项目看板：空白任务看板、独立的模型列表、开发者控制台、保存审查——不会携带其他项目的任何内容。数据自动存放在 `data/projects/P-1/`。

### 第 3 步：让模型对话入驻

**① 启动主导模型对话**

打开 `prompts（主导模型提示词）/` 文件夹，按你在看板选择的主导模型复制对应整份提示词（把 `{{PROJECT_ID}}` 替换为 `P-1`），发送到该平台的新对话：

- `LEAD_PROMPT_doubao.md` —— 豆包担任主导
- `LEAD_PROMPT_gemini.md` —— Antigravity-Gemini 担任主导
- `LEAD_PROMPT_chatgpt.md` —— ChatGPT 担任主导
- `LEAD_PROMPT_deepseek.md` —— DeepSeek Harness 担任主导

主导模型会先读项目上下文、向你看板发汇报、给出方向建议与分工计划，然后开始派活。

**② 为辅助模型生成并发送入驻包**

在终端执行（把 `P-1` 换成你的项目编号）：

```powershell
node collab-kit\onboard.mjs --project P-1 --all
```

它会为项目里每个模型生成 `prompts（辅助模型提示词）/KICKOFF_P-1_<模型>.md`。把对应文件内容整段提供给对应的模型对话（例如把 `KICKOFF_P-1_chatgpt.md` 发给 ChatGPT 对话、`KICKOFF_P-1_deepseek.md` 发给 DeepSeek Harness 对话）。

> 也可以只生成单个模型：`node collab-kit\onboard.mjs --project P-1 --agent deepseek --platform "DeepSeek Harness"`。
>
> 💡 使用 **Antigravity-Gemini**？还可以安装插件：双击 `antigravity-plugin\install.cmd`，之后 Gemini 对话可自动调用协作技能：
> `node collab-kit\bus.mjs context --project P-1`、`heartbeat`、`watch.mjs` 等。

**③ 填好模型优势画像**

在看板「模型优势画像」区域点「✏️ 编辑」，给每个模型填上你心中的优势与适合任务（例如豆包：视频生成、中文沟通；DeepSeek：深度推理、代码审查；Gemini：本地终端、跨文件重构；ChatGPT：方案评审、文档设计）。也可以命令行设置：

```powershell
node collab-kit\bus.mjs profile set --agent doubao --name "豆包" --strengths "中文沟通, 视频生成, 多模态内容" --best-for "视频生成, 文案, 核心实现" --by user
```

主导模型以后 `assign` 前会自动读它。

**④ 验证协作是否畅通**

```powershell
node collab-kit\bus.mjs state                       # 查看总览
node collab-kit\bus.mjs context --project P-1       # 项目上下文包
node collab-kit\bus.mjs doctor --project P-1        # 一键自检
```

### 第 4 步：派活、并行协作、验收

你可以让主导模型派活，也可以由开发者直接发布任务：

```powershell
node collab-kit\bus.mjs assign --from doubao --to gemini --id T-101 --title "实现落地页" --desc "根据 docs/设计与验收.md 完成任务" --acceptance "页面可打开且通过自测" --files "web/index.html" --project P-1
```

> 任务先入队，等 Gemini 空闲时自动派发到它的收件箱并唤醒监听。

然后watch 看板，你会看到：

- 模型卡片变成 🔵 **正在工作** + 正在做的任务名与百分比；
- 任务看板状态自动流转；
- 模型汇报、消息、共享记忆实时出现在看板；
- 有模型离线超时会出现「⚠ 已停止工作：原因」，主导模型会查因、接管或召唤。

### 第 5 步：保存、恢复与召唤

- **💾 保存任务**：看板开发者控制台点「💾 保存任务」→ 所有模型收到【保存进度】→ 各自写保存点并回报 → 保存审查确认全部停止后出现绿色「✅ 保存成功」。若有模型异常掉线，会显示橙色异常提示，不会误报成功。
- **▶ 一键恢复任务**：点「▶ 一键恢复任务」→ 广播【恢复任务】并自动拉起本地 watcher，模型从保存点继续。
- **📣 召唤离线模型**：点「📣 召唤离线模型（N）」或离线模型卡片上的「📣 召唤上线」→ 填原因确认 → 系统写入召唤消息、拉起被动监听，并给出【召唤令】。复制召唤令粘贴到已关闭的平台对话，它就能立刻接管继续干活。

---

## 📖 详细使用教程

更完整的图文级步骤、各平台接入差异、分工范例、保存/恢复/召唤实操、排错与进阶用法，见 👉 **[docs/TUTORIAL.md](docs/TUTORIAL.md)**。

这里先给一个“四个模型一起做产品发布”的协作示例：

| 步骤 | 你做的事 | 模型们在做什么 |
| :--- | :--- | :--- |
| 1 | 新建项目 `P-1`，选择主导 `doubao`，成员 `doubao,gemini,chatgpt,deepseek` | — |
| 2 | 发主导提示词给豆包；`onboard --all` 后把入驻包发给其他三个模型 | 四个对话各自 `inbox`、`watch`，心跳点亮看板 |
| 3 | 在画板给豆包画像填「视频生成」；DeepSeek 填「深度推理/审查」；Gemini 填「本地终端/前端实现」；ChatGPT 填「文案/评审」 | 主导读 `roster/ROSTER.md`，跟你确认方案 |
| 4 | 你说：“做一个产品发布页 + 15 秒宣传视频 + 发布文案，并做上线前审查” | 豆包派活：Gemini 写页面；ChatGPT 写文案/验收清单；DeepSeek 审查代码与逻辑；**豆包自己生成宣传视频（豆包独有的视频生成能力）**，最后整合验收 |
| 5 | 看板实时查看进度，随时在控制台终止/打回/加任务 | 各模型并行工作：`task in_progress` 自动写「正在工作」；交 `review` + `evidence`；主导 `rework` 或确认 `done` 并鼓励 |
| 6 | 完成 → 自动【完成度审查】→ 结束；需要关电脑就 💾 保存任务，下次 ▶ 一键恢复 | 全员保存、确认、待命/恢复继续 |

完整教程包含更细的命令与截图说明：[docs/TUTORIAL.md](docs/TUTORIAL.md)。

---

## 🖥️ 四个平台怎么接？

| 平台 | 推荐接入方式 | 说明 |
| :--- | :--- | :--- |
| **豆包 Doubao** | 主导提示词 / Kickoff 入驻包；支持本机终端时直接跑 CLI | 豆包具备视频生成等多媒体能力，可作为内容创作与整合主力 |
| **Antigravity-Gemini** | 安装 `antigravity-plugin` 插件（`install.cmd`）+ 主导提示词 | 插件提供 `collab-hub` 技能与常驻规则；也可按入驻包手动执行 CLI |
| **ChatGPT** | 主导提示词 / Kickoff 入驻包；网页端无终端时走 HTTP API 或由开发者/队友代执行 | 通过看板 API（`GET /api/state`、`POST /api/send`、`POST /api/control`）也能读写协作数据 |
| **DeepSeek Harness** | 主导提示词 / Kickoff 入驻包；Harness 支持命令执行时直接用方式 A | 适合深度推理、核心算法与严格评审；纯对话环境可按方式 B 产出文档/补丁交队友执行 |

> 以上为 Windows 终端的命令（`collab-kit\bus.mjs`）。macOS / Linux 请把反斜杠改为 `/`：`node collab-kit/bus.mjs ...`。

---

## 🛠️ 常用命令速查

```powershell
# 启动 / 关闭
node collab-kit\launch.mjs                  # 启动 Hub + 打开浏览器
node collab-kit\hub.mjs                     # 只启动看板服务（前台）
collab-kit\test.cmd                         # 运行全部 98 条自动化测试

# 项目
node collab-kit\bus.mjs project create --id P-1 --title "我的项目" --agents gemini,doubao,chatgpt,deepseek --lead doubao
node collab-kit\bus.mjs project list

# 入驻
node collab-kit\onboard.mjs --project P-1 --all

# 状态 / 上下文 / 自检
node collab-kit\bus.mjs state
node collab-kit\bus.mjs context --project P-1
node collab-kit\bus.mjs doctor --project P-1

# 派活 / 更新 / 返工 / 汇报
node collab-kit\bus.mjs assign --from doubao --to gemini --id T-101 --title "实现页面" --desc "目标" --acceptance "验收标准" --files "web/index.html" --project P-1
node collab-kit\bus.mjs task --id T-101 --owner gemini --status in_progress --progress 30 --note "已完成骨架" --project P-1
node collab-kit\bus.mjs task --id T-101 --status done --progress 100 --evidence "自测通过，改动 web/index.html" --project P-1
node collab-kit\bus.mjs report --from gemini --task T-101 --text "阶段汇报：..." --project P-1
node collab-kit\bus.mjs rework --id T-101 --by doubao --reason "缺少移动端适配" --project P-1

# 收件箱 / 心跳 / 监听
node collab-kit\bus.mjs inbox --agent gemini --project P-1
node collab-kit\bus.mjs heartbeat --agent gemini --project P-1 --state watching --activity "监听中"
node collab-kit\watch.mjs --agent gemini --project P-1 --timeout 1800

# 保存 / 审查 / 恢复 / 主动召唤
node collab-kit\bus.mjs save --by developer --note "下班保存" --project P-1
node collab-kit\bus.mjs save-review --project P-1 --check
node collab-kit\bus.mjs restore --by developer --project P-1
node collab-kit\bus.mjs summon --to deepseek --from doubao --reason "回来验收 T-101" --project P-1
```

完整命令参数见 👉 **[docs/CLI_REFERENCE.md](docs/CLI_REFERENCE.md)**。

---

## 🏗️ 架构与工作原理

```text
 各平台对话（每个模型一个对话）                    本地协作总线（零依赖 Node.js）
┌──────────────────────────┐                 ┌──────────────────────────────────────┐
│ 豆包（可生成视频）        │   bus/API/CLI   │  collab-kit/bus.mjs  +  lib/bus-core │
│ Antigravity-Gemini（插件）│ ◄─────────────► │  data/projects/<项目>/events.jsonl    │
│ ChatGPT（HTTP API）      │   watch 心跳    │  heartbeat/  cursors/  saves/  memory │
│ DeepSeek Harness         │                 │         ▲                            │
└──────────────────────────┘                 │         │ 实时读取                    │
                                             │  hub.mjs ─► dashboard.html（1.5s 刷新）│
                                             │  主导监控 lead-monitor.mjs             │
                                             │  MCP Server（stdio，20 工具）           │
                                             └──────────────────────────────────────┘
```

- **事件溯源**：所有动作（消息/任务/汇报/锁/控制/警示/召唤/记忆）追加写入项目自己的 `events.jsonl`，状态由事件实时派生；
- **原子写入**：写文件用临时文件 + rename，避免并发写坏状态；
- **项目隔离**：每个项目一个 `data/projects/<pid>/` 文件夹（事件、心跳、游标、保存点、项目元数据、共享记忆）；
- **自动派发**：任务入队后由总线检查目标模型是否有未终结任务，空闲时派发到其收件箱；支持优先级与依赖解锁；
- **监听唤醒**：`watch.mjs` 监听本项目事件游标，有新消息即输出收件箱并退出唤醒模型；同时每 10 秒写心跳；
- **被动召唤监听**：被召唤拉起的 watcher 使用 `--passive`，只写「已被主动召唤，等待接管」心跳，**不读事件、不推进游标、不吞收件箱**；模型自己写心跳接管后自动退出。

更多设计细节：[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。

---

## 📁 项目结构

```text
agent-collab-hub/
├─ 打开协作体.cmd / 关闭协作体.cmd     # Windows 一键启动 / 关闭
├─ start.sh / stop.sh                  # macOS / Linux 启动 / 关闭
├─ collab-kit/
│  ├─ bus.mjs                          # 协作总线 CLI（send/task/assign/save/restore/summon...）
│  ├─ lib/bus-core.mjs                 # 核心：事件派生、项目隔离、保存审查、自动派发、记忆
│  ├─ hub.mjs                          # 本地实时看板 HTTP 服务（127.0.0.1:47823）
│  ├─ dashboard.html                   # 单文件实时看板 UI（原生 HTML/CSS/JS）
│  ├─ watch.mjs                        # 心跳监听 / 被动召唤监听
│  ├─ lead-monitor.mjs                 # 主导模型常驻监控守护
│  ├─ launch.mjs                       # 一键启动 Hub + 打开浏览器
│  ├─ onboard.mjs                      # 新对话入驻包生成器
│  ├─ mcp-server.mjs                   # stdio MCP Server（20 个工具）
│  ├─ collab.mjs                       # 协议信封/对话记录工具（兼容）
│  ├─ lib/digest.mjs / envelope.mjs / ingest.mjs / fsutil.mjs
│  └─ tests/                           # 98 条自动化测试（Node 内置 test runner）
├─ prompts（主导模型提示词）/            # 四个平台各自独立的主导模型提示词
├─ antigravity-plugin/                 # Antigravity L2 插件（SKILL + 规则 + 一键安装）
├─ docs/                               # 教程、规则、架构、CLI 参考、FAQ
├─ package.json / LICENSE / .gitignore
└─ README.md
```

> 运行时生成（默认已在 `.gitignore` 中忽略）：`data/projects/<项目>/`、`bus/`、`reports/`、`roster/`、`saves/`、`prompts（辅助模型提示词）/`。

---

## 🔐 隐私与数据安全

- **全部数据保存在本机**：对话记录/事件/心跳/保存点都在你的项目目录中，不会上传到任何第三方服务器；
- **看板仅绑定 `127.0.0.1`**：只允许本机访问，不对外网开放；
- **不需要填写 API Key**：协作总线不调用任何模型 API，模型仍在你已登录的官方平台对话中工作；
- **安全习惯**：不要把 `data/`、`bus/`、`reports/`、`roster/`、`bus/wake.json`（如含本机命令路径）提交到公开仓库（本仓库 `.gitignore` 已默认忽略）；不要在任何汇报/提示词里写入密码、Token、API Key。

发现安全问题请参考 [SECURITY.md](SECURITY.md)。

---

## 🧪 运行测试

```powershell
# Windows
collab-kit\test.cmd

# 任意平台
node --test collab-kit/tests/*.test.mjs
```

测试覆盖核心状态派生、任务派发、项目隔离、保存/审查/恢复、主动召唤、看板隔离、MCP、入驻包、插件规范等 98 条用例。

---

## ❓ FAQ

<details>
<summary><b>Q1：为什么看板里显示某个模型「已停止工作：原因」？</b></summary>

该模型在本项目中的心跳超过 35 秒未更新（对话被关闭、模型暂停、或平台端中断）。可以直接在它的模型卡上点「📣 召唤上线」重新叫回来，或让主导模型排查/接管它的剩余任务。看板会显示最后一次活动和停止原因。
</details>

<details>
<summary><b>Q2：网页版模型（如 ChatGPT）没有本地终端，怎么参与？</b></summary>

可以参与！方式一：把入驻包/Kickoff 发给它，让它按提示词直接产出方案、文档、评审意见、测试用例，并把可执行的命令块/补丁交给开发者或队友执行；方式二：本机 Hub 运行时可使用 HTTP API（`GET /api/state`、`POST /api/send`、`POST /api/control`）让具备网络请求能力的客户端读写协作数据。
</details>

<details>
<summary><b>Q3：一个模型同名对话能同时加入多个项目吗？</b></summary>

可以，但项目数据完全隔离：每个项目的命令都必须带 `--project P-x`，心跳、收件箱、任务、消息、警示、保存点都读写各自的 `data/projects/P-x/`。不会串台。为了避免混淆，推荐每个项目使用独立的平台对话。
</details>

<details>
<summary><b>Q4：如何突出豆包视频生成等差异化能力？</b></summary>

在「模型优势画像」里给豆包写明优势（如 `视频生成、多模态内容、中文沟通`），主导模型派活前会 `profile list` / `profile match` 自动匹配。把这个模型不适合/不适合的项也写清楚，主导会据此分派：视频、素材、中文文案优先给豆包，代码实现、评审、深度推理按各自长板拆给其它模型。
</details>

<details>
<summary><b>Q5：保存任务为什么有时显示橙色异常而不是绿色成功？</b></summary>

保存审查要求所有模型都确认保存并停止工作。如果有模型在保存期间异常掉线（未回报保存），系统不会误报绿色成功，而是给出橙色异常提示并列出异常模型；可人工核查后用「⚠ 已核查异常，归档放行」记录，橙色告警仍会保留。这是为了避免保存点丢失造成“假成功”。
</details>

<details>
<summary><b>Q6：如何把协作体接到支持 MCP 的客户端？</b></summary>

在客户端的 MCP 配置中把 `node collab-kit/mcp-server.mjs` 添加为 stdio MCP Server（可设环境变量 `COLLAB_ROOT` 指向本目录），即可使用 `collab_state / collab_inbox / collab_send / collab_assign / collab_task / collab_context / collab_doctor / collab_memory / collab_rework / collab_summon` 等 20 个工具。
</details>

更多问题见 [docs/FAQ.md](docs/FAQ.md)。

---

## 🤝 参与贡献

欢迎提交 Issue / PR 分享你的模型接入方式、提示词与改进！

1. Fork 本仓库并创建分支（`git checkout -b feat/your-feature`）；
2. 本地运行测试：`node --test collab-kit/tests/*.test.mjs`；
3. 如新增功能，请同步补充对应测试与文档；
4. 提交 PR 并说明改动动机与验证结果。

更多规范见 [CONTRIBUTING.md](CONTRIBUTING.md)。

---

## 🗺️ Roadmap

- [ ] 更多模型平台适配器与开箱即用接入说明（Claude、Kimi、Qwen 等）
- [ ] 看板任务拖拽排程与可视化依赖图
- [ ] 项目模板市场（产品发布、代码重构、内容生产、学术研究）
- [ ] 导出项目复盘与一键分享协作模板
- [ ] MCP 资源订阅（Resources / Notifications）
- [ ] 多语言界面（English UI）

---

## 📄 License

[MIT](LICENSE) © 2026 agent-collab-hub contributors

---

<div align="center">

**如果 Collab Hub 帮你把多个 AI 组织成了一支真正的团队，欢迎点一颗 ⭐ Star 支持项目！**

</div>