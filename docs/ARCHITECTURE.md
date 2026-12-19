# 架构与工作原理

Agent Collab Hub 是一个**零第三方依赖**的本地多智能体协作中间层。它不代理任何模型 API，而是把不同平台上的独立 AI 对话连接成事件驱动的协作团队。

## 1. 总览

```text
平台对话（豆包 / Antigravity-Gemini / ChatGPT / DeepSeek Harness）
         │  CLI: node collab-kit/bus.mjs ...    或    HTTP API: http://127.0.0.1:47823/api/*
         ▼
┌─────────────────────────────────────────────────────────────┐
│ collab-kit/lib/bus-core.mjs                                 │
│  · 事件日志 events.jsonl（append-only）→ 派生最新状态         │
│  · 原子写 atomicWrite（tmp + rename）防并发损坏              │
│  · 自动派发 / 依赖解锁 / 保存审查 / 自动召唤 / 共享记忆        │
└───────────────┬─────────────────────────────┬───────────────┘
                │                             │
        hub.mjs（HTTP / 看板）        watch.mjs / lead-monitor.mjs / mcp-server.mjs
        dashboard.html 1.5s 轮询      监听唤醒 / 心跳 / 主导守护 / MCP 工具
```

## 2. 数据模型：事件溯源 + 项目隔离

所有动作都是追加到项目 `events.jsonl` 的事件：

| 事件类型 | 说明 |
| :--- | :--- |
| `project` | 项目元数据：编号、名称、成员模型、主导模型、状态 |
| `message` | 收件箱/广播消息：`from/to/kind/text/task/requires_reply`；`kind=summon` 为主动召唤 |
| `task` | 任务：状态、负责人、进度、note、evidence、priority、depends_on、returns |
| `report` | 阶段汇报（写入 `LIVE_REPORT.md` 与看板） |
| `lock` / `unlock` | 共享文件锁与 TTL |
| `control` | 开发者/主导控制：`pause_dispatch`、`resume_dispatch`、`save_progress`、`restore_session`、`request_audit`、`alert`/`resolve_alert`、`takeover`、`save_verified`、`summon_agent` 等 |
| `memory` | 共享记忆（单独追加到 `memory.jsonl` 并汇总进 context） |

每个项目的数据独立存放：

```text
data/projects/<pid>/
├─ events.jsonl
├─ project.json
├─ memory.jsonl
├─ heartbeat/<agent>.json
├─ cursors/<agent>.json
└─ saves/<save-id>.json
```

旧版无项目归属的数据仍兼容（`bus/events.jsonl` 等），所有带 `--project` 的命令只读写该项目文件夹。

## 3. 状态派生

`buildState()` 每次读取各项目事件并派生：

- 项目列表、成员、主导模型；
- 任务列表与统计（完成数/进度/优先级/依赖/返工次数）；
- 每个模型心跳与在线状态（超过 35s 未更新视为离线）；
- 警示（`warnings_by_project`）：心跳超时/主导 `alert` 未解除；
- 保存审查（`save_review_by_project`）：保存点、每个模型保存确认状态（ok/pending/stopped/abnormal）；
- 召唤状态（`summons_by_project`）：最近一次主动召唤的发起者、原因、时间；
- 消息、汇报、文件锁、共享记忆、控制状态。

## 4. 消息与唤醒

- `inbox` 读取发给模型的消息并推进 `cursors/<agent>.json`；`--no-advance` 只读不推进；
- `watch.mjs` 监听本项目事件游标：有新消息时输出收件箱并退出（唤醒调用它的模型对话），同时每 10 秒写心跳；
- **主动召唤的被动监听（`--passive`）**：只写「📣 已被主动召唤，等待接管监听」心跳，不读取事件、不推进游标；检测到其他进程（真正模型会话）写入心跳后立即退出，避免吞掉收件箱或覆盖模型状态；
- `lead-monitor.mjs` 持续刷新在线主导模型的心跳并监控辅助模型；保存审查未归档时会暂停刷新（HOLD），恢复后继续（RESUME）。

## 5. 任务流转

```text
tentative/staged ──发布──► queued ──目标空闲自动派发──► assigned ──► in_progress ──► review ──► done
                                                                       │             │
                                                                       ├── blocked   └─ rework ──► queued/assigned
                                                                       └─ cancelled（开发者终止）
```

- 任务有 `priority`（P0–P3）与 `depends_on`（前置全部 done 才能派发）；
- `assign` 默认先入队 `queued`，总线立即尝试对空闲的目标模型自动派发（写入收件箱简报并变为 `assigned`）；
- 模型 `task --status in_progress/blocked/review` 会自动把心跳写为 `working` 并附「正在工作：T-xxx · 标题（N%）」；`done` 后恢复 `watching`；
- `rework` 记录返工次数、通知负责人并重新派发。

## 6. 保存 / 审查 / 恢复

- `save`：保存快照 → 暂停本项目派发 → 广播【保存进度】；
- 保存审查 `computeSaveReview`：
  - `ok`：已确认保存且已停止（idle/离线），或保存前已停止；
  - `pending`：保存时仍在线且未确认；
  - `abnormal`：保存时仍在运行、之后异常掉线且未回报保存（`ok=false`）；
  - 只有无 `pending` 且无 `abnormal` 才 `all_ok=true` 并可出具绿色保存成功；
  - 存在异常时看板橙色告警，不弹绿色成功；可用 `save-ack` 人工核查放行（`overridden=true`），橙色异常记录仍保留；
- `restore`：恢复自动派发、广播【恢复任务】、按 `bus/wake.json` 名单拉起 watcher；恢复时间记录在 `controls.restores`。

## 7. 跨平台接入面

- **CLI**：`bus.mjs`、`watch.mjs`、`onboard.mjs`、`hub.mjs`、`launch.mjs`、`lead-monitor.mjs`；
- **HTTP API**（仅 127.0.0.1）：`GET /` 看板、`GET /api/state`、`GET /api/events?since=N`、`POST /api/send`、`POST /api/control`、`POST /api/roster`、`GET /healthz`；
- **MCP Server**：`mcp-server.mjs` 以 stdio 提供 20 个 `collab_*` 工具；
- **Antigravity 插件**：`antigravity-plugin/` 提供技能与规则。

## 8. 安全设计

- Hub 仅监听 `127.0.0.1`，不暴露公网；
- 所有文件读写限制在协作体根目录/项目数据目录内；
- 事件日志追加写；关键 JSON 使用原子写；
- 核心零第三方依赖，无供应链风险；
- 项目间数据完全隔离，命令必须显式带 `--project`。