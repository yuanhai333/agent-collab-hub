# CLI 命令参考（collab-kit/bus.mjs）

> 运行 `node collab-kit\bus.mjs help` 可随时查看最新帮助。macOS / Linux 请把 `\` 换成 `/`。

## 通用约定

- **项目隔离**：建议所有命令带 `--project <P-x>`，只读写 `data/projects/<P-x>/`；不带 `--project` 为旧版全局数据（兼容模式）。
- **角色标识**：`gemini`、`doubao`、`chatgpt`、`deepseek`（自定义标识仅字母/数字/下划线/短横线）。
- **开发者**：`developer`（看板按钮写入的 `by` 默认是 `developer`）。

---

## 项目

```powershell
node collab-kit\bus.mjs project create --id P-1 --title "项目名" [--desc "说明"] [--agents "gemini,doubao,chatgpt,deepseek"] [--lead doubao]
node collab-kit\bus.mjs project update --id P-1 [--title ".."] [--desc ".."] [--status active|done|archived] [--lead doubao] [--agents ".." | --add-agents ".." | --remove-agents ".."]
node collab-kit\bus.mjs project list
```

- 每个项目独立数据文件夹 `data/projects/P-1/`；`--lead` 由开发者选择，默认 `doubao`。

## 任务与派发

```powershell
# 主导派活（先入队 queued；目标空闲时自动派发 assigned）
node collab-kit\bus.mjs assign --from <LEAD> --to <辅助模型> --id T-101 --title "任务名" [--desc "目标"] [--acceptance "验收标准"] [--inputs "a,b"] [--files "x,y"] [--priority P0|P1|P2|P3] [--depends-on "T-001,T-002"] [--stage] --project P-1

# 更新任务（负责人置 in_progress/blocked/review 自动写「正在工作」心跳）
node collab-kit\bus.mjs task --id T-101 [--owner <模型>] [--status todo|queued|assigned|in_progress|review|rework|done|blocked|cancelled] [--progress 0-100] [--note ".."] [--evidence "测试结果/改动文件"] [--depends-on "T-001"] --project P-1

# 暂存任务发布
node collab-kit\bus.mjs release --id T-101 | --all --project P-1

# 验收返工
node collab-kit\bus.mjs rework --id T-101 --by <LEAD> --reason "改进意见" --project P-1

# 开发者控制
node collab-kit\bus.mjs terminate --id T-101 --by developer --reason ".." --project P-1
node collab-kit\bus.mjs reopen --id T-101 --by developer --note ".." --project P-1
node collab-kit\bus.mjs pause --by developer --reason ".." --project P-1
node collab-kit\bus.mjs resume --by developer --project P-1
```

## 消息、汇报、锁

```powershell
node collab-kit\bus.mjs send --from <a> --to <b|all|user> --kind message|question|handoff|proposal|review|blocker|decision [--task T-101] [--needs-reply] --text "..." --project P-1
node collab-kit\bus.mjs say --from <a> --text "..." --project P-1
node collab-kit\bus.mjs inbox --agent <a> --project P-1 [--since N] [--no-advance]
node collab-kit\bus.mjs tail --project P-1 [--lines 20]
node collab-kit\bus.mjs report --from <a> [--task T-101] --text "阶段汇报..." --project P-1
node collab-kit\bus.mjs lock --file <path> --owner <a> --task T-101 --ttl 1800 --project P-1
node collab-kit\bus.mjs unlock --file <path> --owner <a> --project P-1
node collab-kit\bus.mjs heartbeat --agent <a> --project P-1 --state watching|working|idle --activity "..."
node collab-kit\watch.mjs --agent <a> --project P-1 --timeout 1800
```

## 警示与接管

```powershell
node collab-kit\bus.mjs alert --agent <模型> --project P-1 --reason "停止工作原因" --by <LEAD>
node collab-kit\bus.mjs resolve-alert --agent <模型> --project P-1 --by <LEAD>
node collab-kit\bus.mjs takeover --from <LEAD> --agent <离线模型> [--to <接管者>] --project P-1
```

## 保存 / 审查 / 恢复

```powershell
node collab-kit\bus.mjs save --by developer --note "保存说明" --project P-1
node collab-kit\bus.mjs save-review --project P-1 [--check]
node collab-kit\bus.mjs save-ack --project P-1 --by developer --note "人工核查说明"
node collab-kit\bus.mjs restore --by developer [--wake doubao,gemini | --wake none] [--save <save-id>] --project P-1
```

- `save-review --check`：全部模型确认保存并停止 → 记录保存成功；存在 `pending` 或 `abnormal` → 不出具成功；异常模型需人工核查后 `save-ack` 放行（橙色异常告警保留）。

## 主动召唤

```powershell
node collab-kit\bus.mjs summon --to <模型名|offline|all> [--from developer|<LEAD>] [--reason "召唤原因"] [--no-watch] --project P-1
```

- `--to`：具体模型名（可逗号分隔）、`offline`（本项目离线成员）、`all`（除召唤者外全部成员）；
- 写入专属 `kind=summon` 消息；离线模型自动拉起被动监听 watcher；返回可复制【召唤令】；
- `--no-watch` 仅写召唤消息不拉起监听。

## 画像、记忆、上下文、自检

```powershell
node collab-kit\bus.mjs profile init | list | show --agent <a> | set --agent <a> [--name ..] [--strengths "a,b"] [--best-for "c,d"] [--avoid "e"] [--notes ".."] [--by user] | match --need "需求"
node collab-kit\bus.mjs memory add --project P-1 --from <a> [--tag decision|pitfall|note] --text ".."
node collab-kit\bus.mjs memory list --project P-1 [--lines 20]
node collab-kit\bus.mjs memory search --project P-1 --query ".."
node collab-kit\bus.mjs context --project P-1 [--json] [--out 文件]
node collab-kit\bus.mjs doctor --project P-1
node collab-kit\bus.mjs state
```

## 入驻包与 MCP

```powershell
node collab-kit\onboard.mjs --project P-1 --all
node collab-kit\onboard.mjs --project P-1 --agent deepseek [--platform "DeepSeek Harness"] [--role 辅助模型] [--out 路径] [--print]
node collab-kit\mcp-server.mjs     # stdio MCP Server（可由支持 MCP 的客户端配置启动）
```

## HTTP API（看板服务 `http://127.0.0.1:47823`）

| 方法与路径 | 作用 |
| :--- | :--- |
| `GET /` | 实时看板 HTML |
| `GET /api/state` | 全量状态 JSON |
| `GET /api/events?since=N` | 增量事件 |
| `GET /api/report` | `LIVE_REPORT.md` 原文 |
| `POST /api/send` | 追加事件（JSON 体：`type=message|task|report|lock|unlock`，带 `project`） |
| `POST /api/control` | 开发者控制（JSON 体：`action` + `project` 等；支持 `terminate_task`、`reopen_task`、`pause_dispatch`、`resume_dispatch`、`alert`、`resolve_alert`、`publish_staged`、`save_progress`、`restore_session`、`ack_save_abnormal`、`summon_agent`、`save_project`、`shutdown_hub` 等） |
| `POST /api/roster` | 浏览器内编辑并保存模型优势画像（`{agent, display_name?, strengths?, best_for?, avoid?, notes?, by?}`） |
| `GET /healthz` | 健康检查 |