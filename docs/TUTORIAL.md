# 从零到一：Agent Collab Hub 详细使用教程

> 本教程面向第一次使用协作体的开发者。按顺序做一遍，大约 10 分钟，你就能让豆包、Antigravity-Gemini、ChatGPT、DeepSeek Harness 中的任意多个模型，在同一个项目里并行协作。
>
> 文中 Windows 命令使用 `collab-kit\bus.mjs`；macOS / Linux 请改为 `collab-kit/bus.mjs`。

---

## 目录

1. [准备工作](#1-准备工作)
2. [启动协作体与看板界面](#2-启动协作体与看板界面)
3. [新建一个项目](#3-新建一个项目)
4. [邀请主导模型入驻](#4-邀请主导模型入驻)
5. [邀请辅助模型入驻（含 Antigravity 插件）](#5-邀请辅助模型入驻含-antigravity-插件)
6. [配置模型优势画像（发挥各自长板）](#6-配置模型优势画像发挥各自长板)
7. [派发任务与并行协作](#7-派发任务与并行协作)
8. [看板上的操作：控制、警示、验收](#8-看板上的操作控制警示验收)
9. [保存任务、审查、恢复与主动召唤](#9-保存任务审查恢复与主动召唤)
10. [多项目隔离](#10-多项目隔离)
11. [综合实战：四模型并行做一个产品发布页](#11-综合实战四模型并行做一个产品发布页)
12. [常见问题与排错](#12-常见问题与排错)

---

## 1. 准备工作

- 安装 **Node.js 18+**：终端运行 `node -v` 能看到版本号即可（Windows 也可以不装系统 Node，双击 `打开协作体.cmd` 会自动寻找常见安装位置）。
- 准备模型对话：
  - **豆包**（网页/桌面客户端）
  - **Antigravity-Gemini**（本地 Antigravity）
  - **ChatGPT**
  - **DeepSeek Harness**
  - 不要求全部使用：项目成员可以任意勾选，单独一个模型也能用，但多个模型组合才能发挥并行协作与优势互补。
- 建议每个项目、每个模型使用**独立的平台对话**，避免上下文混淆。

---

## 2. 启动协作体与看板界面

### 2.1 启动

- **Windows**：双击解压目录里的 `打开协作体.cmd`。它会让后台以隐藏窗口启动 `collab-kit/hub.mjs` 和 `lead-monitor.mjs`，并自动用默认浏览器打开 <http://127.0.0.1:47823/>。
- **macOS/Linux**：`chmod +x start.sh && ./start.sh`
- **手动**：`node collab-kit/launch.mjs`（加 `--no-open` 不打开浏览器）。

### 2.2 看懂看板

看板顶部左侧是项目标签（每个项目一个一级菜单），右侧是「⏹ 关闭协作体」按钮。选中一个项目后，从上到下依次是：

1. **项目头部**：项目名称、状态、成员模型、👑 主导模型（由开发者选择）、对应主导提示词文件路径；
2. **开发者控制台**：暂停/恢复自动派发、📦 发布暂存任务、📣 召唤离线模型 / 选择模型召唤…、💾 保存任务、▶ 一键恢复任务、⏹ 终止任务、🧾 保存任务审查；
3. **⚠ 警示区**：某模型停止工作时显示「⚠ 某模型已停止工作：原因」，以及保存审查异常提示；
4. **模型列表**：每个模型一张卡片，显示在线状态（🟢 在线/监听、🔵 正在工作并展示具体任务与进度、🟡 已停止工作）、最后心跳、当前活动、最后状态/离线原因；离线时卡片上有「📣 召唤上线」按钮；有召唤记录时显示「📋 复制召唤令」；
5. **任务看板**：按状态显示任务、负责人、进度、优先级、验收证据；开发者可终止/重开任务；
6. **阶段汇报 / 最新消息**：模型的汇报和消息实时呈现；
7. **模型优势画像**：每个模型的优势、最适合、避免、备注，点「✏️ 编辑」即可在浏览器里修改并保存；
8. **保存任务审查 / 文件锁 / 项目信息**。

看板每 1.5 秒自动刷新，不需要手动刷新页面。

### 2.3 关闭协作体

点看板右上角「⏹ 关闭协作体」并确认；或 Windows 双击 `关闭协作体.cmd`，macOS/Linux 运行 `./stop.sh`。关闭会停止本目录启动的 Hub、主导监控与 watcher 进程。

---

## 3. 新建一个项目

1. 点击看板顶部的「**➕ 新建项目**」。
2. 在表单中填写：
   - **项目编号**：如 `P-1`、`P-2`（字母/数字/下划线/短横线，最多 24 字符，创建后固定）；
   - **项目名称 / 说明**：例如“产品发布页与宣传视频”；
   - **👑 主导模型**：从 `doubao / gemini / chatgpt / deepseek` 里选一个（下拉切换时预览会实时显示对应主导提示词路径）；
   - **模型成员**：勾选参与本项目的模型。
3. 此时下方只显示“新项目独立看板（尚未保存）”预览：新的主导模型、成员列表、空白任务看板——**不会出现任何旧项目的内容**。
4. 点保存。

创建成功后，看板自动切换到新项目，数据写入 `data/projects/P-1/`：

```text
data/projects/P-1/
├─ events.jsonl        # 本项目全部事件（消息/任务/汇报/控制/召唤/警示/锁）
├─ project.json        # 项目元数据（名称、成员、主导模型、状态）
├─ memory.jsonl        # 共享记忆（使用后生成）
├─ heartbeat/          # 各模型心跳 <agent>.json
├─ cursors/            # 各模型已读游标 <agent>.json
└─ saves/              # 保存点快照
```

也可以用命令行创建：

```powershell
node collab-kit\bus.mjs project create --id P-1 --title "产品发布页" --desc "落地页+视频+文案" --agents gemini,doubao,chatgpt,deepseek --lead doubao
```

---

## 4. 邀请主导模型入驻

1. 打开 `prompts（主导模型提示词）/` 文件夹，按你选择的主导模型打开对应文件：
   - 豆包 → `LEAD_PROMPT_doubao.md`
   - Antigravity-Gemini → `LEAD_PROMPT_gemini.md`
   - ChatGPT → `LEAD_PROMPT_chatgpt.md`
   - DeepSeek Harness → `LEAD_PROMPT_deepseek.md`
2. 把文件里 `---` 以下的整段提示词复制到该平台的**新对话**中，并把 `{{PROJECT_ID}}` 全部替换成你的项目编号（例如 `P-1`）。
3. 提示词里提到 `<协作体所在目录>` 的地方，按实际告诉模型协作体的绝对路径（这样它才能执行命令）。

主导模型收到后会先读项目上下文并给你发汇报，通常包含：
- 它理解的项目现状；
- 2~3 个方向建议与利弊，请你确认；
- 初步分工计划（各辅助模型的任务 + 它自己亲自承担的任务）；
- 接下来要执行的命令（例如挂载 `watch.mjs`、更新心跳、派发首批任务）。

> 如果主导模型平台**没有本地终端**（例如纯网页 ChatGPT）：它仍能产出任务拆解、验收清单、方案文档与评审意见，并把可执行命令交给你/队友执行；也可以按提示词里的 HTTP API 方式读写看板数据。

---

## 5. 邀请辅助模型入驻（含 Antigravity 插件）

### 5.1 生成入驻包

在协作体根目录运行：

```powershell
node collab-kit\onboard.mjs --project P-1 --all
```

会生成：

```text
prompts（辅助模型提示词）/
├─ KICKOFF_P-1_gemini.md
├─ KICKOFF_P-1_doubao.md
├─ KICKOFF_P-1_chatgpt.md
└─ KICKOFF_P-1_deepseek.md
```

也可以单个生成并指定平台显示名：

```powershell
node collab-kit\onboard.mjs --project P-1 --agent deepseek --platform "DeepSeek Harness"
```

每个入驻包包含：项目信息、你的角色（主导会额外附 LEAD 专项职责，辅助为 ASSIST）、本项目独立数据说明、标准工作流程、命令速查、必须遵守的协作铁律、读完后的确认回复示例。

### 5.2 发给各平台对话

把对应文件内容整段复制到**一个全新的平台对话**里，例如：
- 把 `KICKOFF_P-1_chatgpt.md` 发给 ChatGPT 新对话；
- 把 `KICKOFF_P-1_deepseek.md` 发给 DeepSeek Harness 新对话；
- 把 `KICKOFF_P-1_gemini.md` 发给 Antigravity-Gemini；豆包辅助同理。

模型收到后应执行 `inbox --agent <自己> --project P-1 --no-advance`、读 `docs/ONBOARDING_AND_RULES.md` 和 `context --project P-1`，挂起 `watch.mjs`，然后看板上的对应卡片会变成 🟢 在线/监听。

### 5.3 安装 Antigravity-Gemini 插件（推荐）

Windows 双击 `antigravity-plugin\install.cmd`，或 PowerShell：

```powershell
antigravity-plugin\install.cmd
```

它会把插件复制到 `%USERPROFILE%\.gemini\config\plugins\collab-hub\`，包括：
- `plugin.json` 插件清单；
- `skills/collab-hub/SKILL.md` 协作操作技能；
- `rules/AGENTS.md` 常驻协作规则；
- `assets/logo.svg` 图标。

之后在 Antigravity 的 **Customizations / Plugins** 页面确认启用 `Cross-Platform Collab Hub`。当 Gemini 对话在工作目录中含 `collab-kit/bus.mjs` 的协作体里工作时，会自动加载协作技能与规则。

> 提示：如果你希望 Antigravity 默认在协作体根目录运行，请在对话里告诉它协作体的实际路径，或直接在协作体根目录打开 Antigravity 工作区。

### 5.4 检查入驻状态

```powershell
node collab-kit\bus.mjs state
node collab-kit\bus.mjs context --project P-1
node collab-kit\bus.mjs doctor --project P-1
```

看板上该模型卡片应为 🟢 在线。若 35 秒内没有心跳，会变成 ⚠ 已停止工作并显示原因。

---

## 6. 配置模型优势画像（发挥各自长板）

模型优势画像是 Collab Hub 的灵魂——它让主导模型“知道谁能干什么”，从而把任务派给最擅长的模型，并让各模型的长板组合成团队的整体优势。

### 6.1 在浏览器中编辑（推荐）

看板「模型优势画像」卡片中点「✏️ 编辑」，为每个模型填写：

- **核心优势（strengths）**：例如 `中文沟通, 视频生成, 多模态内容`;
- **最适合（best_for）**：例如 `宣传视频, 海报, 核心实现, 整合交付`;
- **应避免（avoid）**：例如 `仅网页端的浏览器自动化`;
- **备注（notes）**：例如 `豆包支持视频生成，其他三个模型不具备该能力，视频类任务优先派给 doubao`。

点保存后写入 `roster/agents.json` 并自动重绘 `roster/ROSTER.md`，主导模型下一次 `profile list` / 派活时立即可见。

### 6.2 命令行写入

```powershell
node collab-kit\bus.mjs profile set --agent doubao --name "豆包" ^
  --strengths "中文沟通, 视频生成, 多模态内容" ^
  --best-for "宣传视频, 产品海报, 中文文案, 核心实现" ^
  --avoid "纯英文长文档终审" --notes "视频生成是豆包独有优势" --by user
```

> Windows PowerShell 换行符用反引号 `` ` ``；一行写完最省事。

### 6.3 用画像派活

```powershell
node collab-kit\bus.mjs profile list
node collab-kit\bus.mjs profile match --need "生成产品宣传视频"
```

主导模型在派发任务前会读画像，例如把“生成 15 秒产品宣传视频”交给 **doubao**（因为只有豆包具备视频生成能力），把“跨文件重构落地页”交给 **gemini**（本地终端 + 大范围代码理解），把“文案与验收清单”交给 **chatgpt**，把“核心逻辑审查与疑难推理”交给 **deepseek**。

---

## 7. 派发任务与并行协作

### 7.1 最简方式：对主导模型说需求

在主导模型的平台对话里直接提需求，例如：

> “我们需要做一个产品发布页 + 15 秒宣传视频 + 产品文案。请你先拆解任务，按每个模型的优势分派，自己也要承担擅长部分。”

主导模型会：
1. 和你确认方向与验收标准；
2. 按画像拆解任务，用 `assign` 连续派发给辅助模型（任务先入队 `queued`；目标模型空闲时自动派发并唤醒，变成 `assigned`）；
3. 用 `task --owner <自己>` 认领自己亲自做的任务；
4. 用 `report` 向你持续汇报。

### 7.2 开发者/命令行派活

```powershell
node collab-kit\bus.mjs assign --from doubao --to gemini --id T-101 ^
  --title "实现产品落地页" ^
  --desc "按 docs/design.md 完成响应式落地页" ^
  --acceptance "页面可在本地打开，布局无错位，附自测截图/说明" ^
  --files "web/index.html,web/style.css" ^
  --priority P1 --project P-1
```

常用参数：
- `--stage`：只暂存（`staged`），不自动派发；之后用 `release --id T-101` 或看板「📦 发布暂存任务」发布；
- `--priority P0|P1|P2|P3`：P0 最高；默认 P3；
- `--depends-on "T-101,T-102"`：前置任务全部 done 后才自动派发；
- `--files "a,b"`：涉及文件，负责人改共享文件前应 `lock`；
- `--project P-1`：项目归属（必带，确保隔离）。

### 7.3 模型如何工作

辅助模型空闲时会收到派发简报（收件箱 `kind=assign`），然后：
1. `task --id T-101 --owner gemini --status in_progress --progress 10 --note "开工：读设计与现有文件"` → 总线自动写心跳「正在工作：T-101 · …（10%）」，看板显示 🔵 正在工作；
2. 改共享文件前 `lock --file web/index.html --owner gemini --task T-101 --project P-1`，完成后 `unlock`；
3. 过程中多次 `task --progress/--note` 更新；
4. 完成后 `task --status review --progress 95 --note "已交付，等待验收"` 并 `report` 写清成果与证据；
5. 主导验收合格后 `task --status done --progress 100 --evidence "..."`；不合格则 `rework --id T-101 --by doubao --reason "具体改进意见" --project P-1`，任务打回并自动重新派发。

### 7.4 查看实时进度

- 看板：模型卡片、任务看板、阶段汇报、最新消息；
- 终端：`node collab-kit\bus.mjs context --project P-1`（完整上下文包：在线状态、未完成任务、最近汇报、关键消息、共享记忆、锁、保存点、最近事件）；
- 自动完成度审查：当所有任务终结且空闲 5 分钟后，总线自动广播【完成度审查触发】，模型复核后确认并终止，不空耗额度。

---

## 8. 看板上的操作：控制、警示、验收

### 8.1 开发者控制台

| 操作 | 作用 |
| :--- | :--- |
| ⏸ 暂停派发 / ▶ 恢复派发 | 暂停/恢复本项目自动派发（只影响当前项目） |
| 📦 发布暂存任务 | 把 `staged` 任务发布并尝试立即派发 |
| 💾 保存任务 | 创建快照、暂停自动派发、广播【保存进度】给所有模型 |
| ▶ 一键恢复任务 | 恢复自动派发、广播【恢复任务】、自动拉起本项目已配置的本地 watcher |
| ⏹ 终止任务 | 把某任务置为 `cancelled`（自动派发下一条） |
| 🧾 保存任务审查 | 查看/触发保存审查（是否所有模型都已保存并停止） |
| 📣 召唤离线模型 / 选择模型召唤… | 主动召唤离线/指定模型回项目协作 |

### 8.2 离线警示

模型心跳超过 35 秒未更新，或主导调用了 `alert`，看板会显示「⚠ <模型> 已停止工作：<原因>」。处理办法：
1. 直接点该模型卡片「📣 召唤上线」，或开发者控制台「📣 召唤离线模型（N）」；
2. 让主导模型排查：`inbox` / `tail` / 心跳，确认原因后用 `takeover --from <LEAD> --agent <模型> --project P-1` 接管其未完成任务；
3. 模型恢复后主导执行 `resolve-alert --agent <模型> --project P-1`。

### 8.3 模型列表状态

| 徽章 | 含义 |
| :--- | :--- |
| 🟢 在线 · 监听中 | 心跳正常且处于 `watching` 状态 |
| 🔵 正在工作 | 心跳为 `working`；卡片显示正在做的任务与进度 |
| 🟡 已停止工作 | 心跳超时或收到离线警示，会显示原因与最后心跳时间 |
| 📣 已被主动召唤 | 召唤后被动监听已就绪，等待该模型对话接管（心跳活动写明） |

---

## 9. 保存任务、审查、恢复与主动召唤

### 9.1 保存任务（下班/关电脑前）

点「💾 保存任务」或：

```powershell
node collab-kit\bus.mjs save --by developer --note "今天进度" --project P-1
```

系统会：
1. 在 `data/projects/P-1/saves/` 生成快照；
2. 暂停本项目自动派发；
3. 给所有模型广播【保存进度 · P-1】；
4. 每个模型应更新任务 note 保存点、发「【进度保存】」report、心跳 `idle`「已保存进度，等待一键恢复」，然后结束会话。

### 9.2 保存审查

```powershell
node collab-kit\bus.mjs save-review --project P-1 --check
```

审查规则：
- 已保存并停止（或保存前已离线/从未上线）→ 通过；
- 仍在运行且尚未回报保存 → `等待`；
- 保存时还在运行、之后异常掉线且未回报保存 → `异常 ended`，**不会出具“保存成功”**；
- 只有所有模型都确认保存并停止，才会显示绿色 ✅「保存成功」；
- 若存在异常模型，会显示橙色「⚠ 保存存在异常：N 个模型未确认保存」，不会误弹绿色成功。人工核查后可以放行归档（`bus.mjs save-ack --project P-1 --by developer --note "已核查"`），但橙色异常告警会永久保留，提醒你注意保存点可能不完整。

### 9.3 一键恢复任务

点「▶ 一键恢复任务」或：

```powershell
node collab-kit\bus.mjs restore --by developer --project P-1
```

会恢复自动派发、广播【恢复任务 · P-1】，并按 `bus/wake.json` 的名单自动拉起本地 watcher（可加 `--wake none` 不自动拉起；或在 `bus/wake.json` 中配置可自动唤醒的本地模型列表）。模型恢复后从保存点继续任务。

### 9.4 主动召唤模型

当某个模型离线/停止工作，需要它马上回来：

```powershell
node collab-kit\bus.mjs summon --to deepseek --from doubao --reason "回来验收 T-101" --project P-1
```

- `--to` 支持：具体模型（`deepseek` 或 `gemini,deepseek`）、`offline`（本项目所有离线成员）、`all`（除召唤者外全部成员）；
- 系统会给目标写入专属 `kind=summon` 消息（含召唤原因、离线状态、未完成任务、最近保存点、执行步骤）；
- 离线模型自动拉起**被动监听**（心跳显示「📣 已被主动召唤，等待接管监听」，不读/不消耗收件箱、不推进游标；模型自己写心跳后自动退出）；
- 输出可复制的【召唤令】——如果该平台对话已经关闭，复制整段召唤令粘贴到对应平台对话即可立刻回到协作。

看板操作：离线模型卡点「📣 召唤上线」，或控制台「📣 召唤离线模型（N）」「📣 选择模型召唤…」→ 勾选模型、填原因、确认 → 在结果弹窗中点「📋 复制召唤令」并打开对应平台粘贴。召唤后模型卡会出现「📋 复制召唤令」按钮，随时可以再次复制上次召唤令。

---

## 10. 多项目隔离

- 每个项目（`P-1`、`P-2`…）是一个一级菜单，有自己独立的模型列表、任务看板、警示、保存审查、画像派活（画像全局共享，项目数据隔离）；
- 数据保存位置：`data/projects/<项目编号>/`，互不可见；
- 所有 CLI 命令带 `--project <项目编号>`；
- 切换项目：点击看板顶部项目标签；新建项目时看板只显示新项目预览和空白看板，不会显示旧项目内容；
- 一个模型平台账号可以在不同项目中使用不同对话，也可以只用部分模型。

---

## 11. 综合实战：四模型并行做产品发布页

**目标**：做一个产品发布页 + 15 秒宣传视频 + 发布文案 + 上线前审查。

1. **建项目**：看板「➕ 新建项目」→ 编号 `P-1`，名称“新品发布”，主导 `doubao`，成员 `doubao,gemini,chatgpt,deepseek`。
2. **填画像**：豆包 → `视频生成, 中文沟通, 多模态内容 / 宣传视频, 海报, 核心实现`；Gemini → `本地终端, 前端实现, 跨文件重构`；ChatGPT → `文案写作, 方案评审, 验收清单`；DeepSeek → `深度推理, 代码审查, 疑难定位`。
3. **入驻**：
   - 把 `prompts（主导模型提示词）/LEAD_PROMPT_doubao.md`（替换 `{{PROJECT_ID}}` 为 `P-1`）发给豆包新对话；
   - 运行 `node collab-kit\onboard.mjs --project P-1 --all`，把生成的三份 `KICKOFF_P-1_*.md`（以及豆包自己的）分别发给 Gemini、ChatGPT、DeepSeek 新对话（豆包对话已在跑主导提示词，可不用重复）；Gemini 已安装插件则更省事。
4. **对豆包说需求**：“做一个新品发布页，需要 15 秒宣传视频、发布文案，并做上线前代码审查。请按各模型优势分工，你自己也要亲自承担擅长部分。”
5. **豆包主导执行**（示例）：
   - 先 `report` 向你确认方向与验收标准；
   - `assign --from doubao --to gemini --id T-101 --title "实现落地页" ... --project P-1`；
   - `assign --from doubao --to chatgpt --id T-102 --title "发布文案与验收清单" ...`；
   - `assign --from doubao --to deepseek --id T-103 --title "代码与逻辑审查" --depends-on "T-101" ...`；
   - 自己 `task --owner doubao --status in_progress` 认领“生成 15 秒宣传视频”等任务 **并亲自干活**（因为视频生成是豆包独有优势！）；
   - 过程中用 `send --kind review` 提批评与改进要求、用 `rework` 打回，做得好时具体鼓励。
6. **你在看板观察**：四个模型卡片同时工作、任务进度更新、阶段汇报实时出现。你可以随时暂停派发、终止某任务、加派新任务或给画像补充优势。
7. **收尾**：所有任务 `done` 且空闲 5 分钟 → 自动【完成度审查触发】→ 模型复核确认 → 终止工作。
8. **保存/恢复**：需要保存时点「💾 保存任务」并确认审查结果；下次点「▶ 一键恢复任务」继续。某个模型离线时点「📣 召唤上线」把它叫回来。
9. **关闭**：点看板右上角「⏹ 关闭协作体」。

---

## 12. 常见问题与排错

- **双击 `打开协作体.cmd` 提示找不到 Node**：安装 Node.js 18+ 并确保 `node` 在 PATH，或检查是否被安全软件拦截脚本；也可以手动在终端 `node collab-kit\launch.mjs`。
- **看板打不开**：确认 `bus/hub.json` 的端口（默认 47823 被占用时会自动尝试其他端口），检查 `bus/hub.err.log`；运行 `node collab-kit\bus.mjs doctor --project P-1` 自检。
- **模型一直显示离线**：让模型执行 `node collab-kit\bus.mjs heartbeat --agent <模型> --project P-1 --state watching --activity "监听中"` 以及 `node collab-kit\watch.mjs --agent <模型> --project P-1 --timeout 1800`；或看板点「📣 召唤上线」。
- **模型看不到任务**：确认它读取的是同一项目 `--project P-1`；`node collab-kit\bus.mjs inbox --agent <模型> --project P-1 --no-advance` 查看；若游标已推进，可在看板「最新消息」里确认派发历史。
- **保存任务显示橙色异常**：表示有模型未确认保存就异常掉线。查看哪个模型异常并核查其保存点；下次保存前先让所有模型在线并响应。可用 `save-ack` 人工核查放行（橙色告警保留）。
- **新项目为什么看不到旧项目的内容？** 这是设计特性：每个项目完全隔离，外部资源请在项目里自行说明或通过共享文件引用。
- **Windows 终端中文乱码？** 使用 PowerShell / Windows Terminal，或先在 cmd 运行 `chcp 65001`。

祝协作愉快！如果遇到问题或有改进想法，欢迎到 GitHub Issues 反馈。 🎉