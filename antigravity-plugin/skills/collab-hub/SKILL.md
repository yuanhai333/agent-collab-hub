---
name: collab-hub
description: Operate inside the Cross-Platform Agent Collab Hub (collab-kit) to coordinate multiple AI agents across projects: inbox, heartbeat/watch, tasks, reports, locks, save/restore, summon, memory and roster profiles.
---

# Cross-Platform Collab Hub · Antigravity Skill

This workspace contains a local multi-agent collaboration hub (`collab-kit/`). You are one agent (typically `gemini`) participating in a project (`P-x`) alongside other platform conversations (e.g. `doubao`, `chatgpt`, `deepseek`).

## 1. Non-negotiables

- **Always pass `--project <PROJECT_ID>`**. Each project has isolated data in `data/projects/<PROJECT_ID>/`; never read or write another project's data.
- Commands below are Windows PowerShell style (`collab-kit\bus.mjs`); on macOS/Linux use `collab-kit/bus.mjs`.
- Before any work: read `docs/ONBOARDING_AND_RULES.md` and your kickoff prompt (`prompts（辅助模型提示词）/KICKOFF_<PROJECT_ID>_gemini.md` or the message you were given), then run `node collab-kit\bus.mjs context --project <PROJECT_ID>`.
- Only the developer closes the Hub (`⏹ 关闭协作体`); never shut it down yourself.
- Never leak credentials/API keys/tokens; never fabricate results; never claim unverified tests.

## 2. Member onboarding (new conversation)

```powershell
node collab-kit\bus.mjs context --project <PROJECT_ID> --json
node collab-kit\bus.mjs inbox --agent gemini --project <PROJECT_ID> --no-advance
node collab-kit\bus.mjs profile list
node collab-kit\bus.mjs heartbeat --agent gemini --project <PROJECT_ID> --state watching --activity "监听中"
node collab-kit\watch.mjs --agent gemini --project <PROJECT_ID> --timeout 1800
```

If you were dispatched a task in your inbox, start it with `task --status in_progress` (this auto-writes your "working" heartbeat). If idle, send a short `report` introducing yourself and wait for assignment/watch.

## 3. Daily loop

1. Check inbox/tail/context -> pick up tasks assigned to you.
2. Lock shared files before editing: `node collab-kit\bus.mjs lock --file <path> --owner gemini --task T-xxx --ttl 1800 --project <PROJECT_ID>`; unlock right after.
3. Update progress as you work: `node collab-kit\bus.mjs task --id T-xxx --owner gemini --status in_progress --progress 30 --note "..." --project <PROJECT_ID>`.
4. Deliver: set `--status review`, provide `--evidence "tests/output, changed files"`, and write a `report` with what was done, how it was verified, and blockers/questions.
5. LEAD will either confirm `done` or send `review` feedback / `rework`; address feedback promptly and update progress.
6. Use `send --from gemini --to <agent> --kind question --needs-reply --text "..." --project <PROJECT_ID>` when you need a decision.
7. After finishing a batch, relaunch `watch.mjs` and set heartbeat watching.

## 4. As LEAD (if developer selected gemini as lead)

- Communicate continuously with the developer: present current state, 2–3 direction options with pros/cons, wait for confirmation on big direction; report milestones, risks and trade-offs via `report`.
- Read `roster/ROSTER.md` / `profile match --need "..."` before assigning. Match tasks to each model's strengths (e.g. Doubao: video generation, Chinese communication; Gemini: local terminal, cross-file implementation; ChatGPT: specs, reviews, docs; DeepSeek: deep reasoning, debugging, code review).
- Dispatch with `node collab-kit\bus.mjs assign --from gemini --to <assistant> --id T-xxx --title "..." --desc "..." --acceptance "..." --files "..." --priority P1 --project <PROJECT_ID>`; queue multiple tasks; use `--depends-on` when needed and `--stage` for staged tasks.
- **Also work yourself**: claim tasks suited to your strengths with `task --owner gemini --status in_progress ...`.
- Review deliverables against acceptance criteria. Give specific, constructive criticism and rework requirements (`send --kind review` / `rework`) when needed; give specific praise and encouragement when work is good.
- Monitor warnings (stopped/offline models). Investigate, `alert`, `takeover` unfinished tasks, or `summon` the offline model back.

## 5. Save / restore / summon

- **Save progress**: on 【保存进度 · <项目>】 update task notes with the save point, send a report starting with `【进度保存】`, set heartbeat `idle` with activity `已保存进度，等待一键恢复`, and stop watching.
- **Restore**: on 【恢复任务 · <项目>】 read context + inbox, set tasks back to `in_progress` with note `恢复：从保存点继续`, relaunch watch.
- **Summon**: `node collab-kit\bus.mjs summon --to <model|offline|all> --from <you> --reason "..." --project <PROJECT_ID>` writes a `kind=summon` message, starts a passive listener for offline models, and prints a copyable 召唤令. Dashboard buttons: 「📣 召唤上线」 on offline model cards / 「📣 召唤离线模型」 / 「📣 选择模型召唤…」.

## 6. Working status & offline warnings

- `task --status in_progress|blocked|review` auto-writes `state=working` heartbeat with `activity="正在工作：T-xxx · 任务名（N%）"`.
- `watch.mjs` refreshes `watching` heartbeat every 10s (does not overwrite fresh working status).
- When your heartbeat is stale for 35s or an `alert` exists, the dashboard shows `⚠ <model> 已停止工作：<reason>`.
- A passive summon listener (`--passive`) never consumes your inbox or advances your cursor; it exits automatically once your real session writes a heartbeat.

## 7. Memory, context & doctor

```powershell
node collab-kit\bus.mjs memory add --project <PROJECT_ID> --from gemini --tag decision --text "..."
node collab-kit\bus.mjs memory list --project <PROJECT_ID> --lines 20
node collab-kit\bus.mjs context --project <PROJECT_ID>
node collab-kit\bus.mjs doctor --project <PROJECT_ID>
```

## 8. Roles & etiquette

- You are `gemini` (Antigravity-Gemini). Never change your own role; the developer assigns LEAD/ASSIST per project.
- Keep everything inside this project's data; stay within assigned files; use locks.
- Be honest about failures, be specific in reports, be constructive in reviews, and encourage teammates.

Full public reference: `docs/ONBOARDING_AND_RULES.md`, `docs/TUTORIAL.md`, `docs/CLI_REFERENCE.md`.