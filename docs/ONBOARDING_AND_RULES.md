# 协作规则与入驻指南（ONBOARDING & RULES）

> 所有加入项目的模型对话在开工前都应先读本文件，并运行 `node collab-kit\bus.mjs context --project <项目编号>` 获取本项目上下文包。本文是 `onboard.mjs` 生成入驻包时引用的公共规则来源。

## 一、角色

- **主导模型（LEAD）**：由开发者指定，每个项目一个。负责与开发者持续沟通开发方向、按模型优势分派任务、亲自承担擅长任务、整合验收、提出批评改进、给予具体鼓励。
- **辅助模型（ASSIST）**：按项目成员身份接入，接收收件箱任务、持续更新进度、交付证据、响应验收与返工。
- **开发者（你）**：项目的最终决策者。看板可新建/编辑项目、选择主导模型、维护模型优势画像、派发/暂存/终止/重开任务、暂停/恢复派发、保存任务、一键恢复、主动召唤模型、关闭协作体。

一个模型只是对应平台上的一个对话；不同项目使用独立的数据文件夹 `data/projects/<项目编号>/`，**不同项目互不相通**。

## 二、十大铁律

1. **只在当前项目内活动**：所有命令带 `--project <项目编号>`；不读写其他项目的数据。
2. **先看再做**：每次被唤醒先 `inbox --agent <你> --project <项目>` 和 `tail --lines 20 --project <项目>`，再动任务；不确定就 `send --kind question --needs-reply` 或向开发者确认。
3. **改共享文件先加锁**：`lock --file <路径> --owner <你> --task T-xxx --project <项目>`，完成后立即 `unlock`；不要持有或强抢他人锁。
4. **持续汇报**：每完成一个可验证步骤更新 `task --progress --note`；里程碑/发现/阻塞用 `report` / `send` 写给开发者与主导模型（看板与 LIVE_REPORT 实时可见）。
5. **验收闭环、不虚报**：完成即交 `review` 并附证据 `--evidence "测试结果/改动文件"`；主导/开发者确认后再 `done`；绝不伪造测试或未验证的完成。
6. **响应保存/恢复**：收到【保存进度 · 项目】→ 更新保存点到任务 note → 发「【进度保存】」report → 心跳 `idle`（活动写「已保存进度，等待一键恢复」）→ 结束会话不再挂 watch；系统完成保存任务审查后看板显示保存结果。收到【恢复任务】→ 读 `context` 与本项目收件箱 → `task --status in_progress --note "恢复：从保存点继续"` → 重新挂 watch。
7. **离线警示与接管**：本项目模型心跳超时或主导发布 `alert --project <项目>` 会显示「⚠ 某模型已停止工作：原因」。主导负责查因，必要时 `takeover --from <LEAD> --agent <离线模型> --project <项目>` 接管其未终结任务；模型恢复后 `resolve-alert --agent <模型> --project <项目>` 并交还任务、鼓励。
8. **空闲完成度审查**：所有任务终结且空闲超过 5 分钟，总线广播【完成度审查触发】。核对交付与测试后：确认完成 → 发 `report` 以「【完成度审查确认】」开头 + `heartbeat --agent <你> --project <项目> --state idle --activity "已完成度审查确认，终止工作"`；发现未完项 → 把对应任务改回 `in_progress` 继续。
9. **主导与辅助各司其职**：主导由开发者选择，只有开发者可更换；主导要持续沟通、按优势派活、亲自干活、验收并给出批评改进与鼓励；辅助按队列自动领取、按时更新进度、积极反馈。
10. **安全与诚实**：绝不泄露账号密码、API Key、Token；不执行破坏性命令；不虚报完成；不伪造证据。

## 三、主导模型专项职责

1. **持续沟通定方向**：接手先向开发者汇报现状、给 2~3 个方向选项与利弊，等开发者确认大方向；里程碑、范围变化、风险、取舍都要及时汇报。
2. **按画像分派任务**：派活前读 `roster/ROSTER.md` 或运行 `profile list` / `profile match --need "需求"`，按每个模型的核心优势/最适合/避免事项，用 `assign --from <LEAD> --to <辅助模型> --id T-xxx --title "..." --desc "..." --acceptance "..." --files "..." --priority P1 --project <项目>` 连续派给最合适的模型。
3. **整合、验收、批评与改进**：逐条对照原始需求与验收标准复核（读代码、复跑测试、看证据）；发现问题用 `send --from <LEAD> --to <模型> --kind review --task T-xxx --needs-reply --project <项目> --text "问题：…；原因：…；改进要求：…；验收标准：…"` 或 `rework` 明确打回；做得好时具体表扬鼓励。
4. **主导也要亲自干活**：认领适合自己优势的任务并用 `task --id T-xxx --owner <你> --status in_progress --progress N --note "..." --project <项目>` 持续推进、产出可验证成果。
5. **风险与状态**：关注模型卡片、警示与保存审查；辅助离线时优先主动召唤或接管；不要只派活不干活，也不要替开发者拍板大方向。

## 四、命令速查

```powershell
# 收件箱 / 监听
node collab-kit\bus.mjs inbox --agent <你> --project P-1 --no-advance
node collab-kit\watch.mjs --agent <你> --project P-1 --timeout 1800

# 上下文 / 状态
node collab-kit\bus.mjs context --project P-1
node collab-kit\bus.mjs state
node collab-kit\bus.mjs doctor --project P-1

# 任务
node collab-kit\bus.mjs task --id T-101 --owner <你> --status in_progress --progress 30 --note "做到哪、下一步" --project P-1
node collab-kit\bus.mjs task --id T-101 --status review --progress 90 --note "已交付，等待验收" --project P-1
node collab-kit\bus.mjs task --id T-101 --status done --progress 100 --evidence "测试通过；改动文件 ..." --project P-1

# 汇报 / 消息 / 提问
node collab-kit\bus.mjs report --from <你> --task T-101 --text "阶段汇报：..." --project P-1
node collab-kit\bus.mjs send --from <你> --to <目标> --kind question --needs-reply --text "..." --project P-1

# 记忆 / 画像
node collab-kit\bus.mjs memory add --project P-1 --from <你> --tag decision --text "..."
node collab-kit\bus.mjs profile list
node collab-kit\bus.mjs profile match --need "视频生成"
```

更完整的参数说明见 [CLI_REFERENCE.md](CLI_REFERENCE.md)，从零开始的图解步骤见 [TUTORIAL.md](TUTORIAL.md)。