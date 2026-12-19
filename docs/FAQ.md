# FAQ 与常见排错

## 启动与看板

**Q1：双击 `打开协作体.cmd` 提示 `Node.js 18+ not found`？**
- 安装 Node.js 18 或更高版本（官网/包管理器均可），重新打开终端确认 `node -v` 正常；脚本会依次查找 PATH、Antigravity 的 `agy-node.cmd`、Program Files、scoop、volta、nvm 等位置。
- 若仍找不到，可直接在终端运行：`node collab-kit\launch.mjs`。

**Q2：看板打不开或端口被占用？**
- 运行 `node collab-kit\bus.mjs doctor --project P-1` 自检；
- 查看 `bus/hub.json`（实际端口/pid）、`bus/hub.err.log`；
- Hub 默认监听 `127.0.0.1:47823`，被占用时会自动尝试后续端口。手动指定端口：`node collab-kit/hub.mjs --port 47824`。

**Q3：怎么彻底关闭协作体？**
- 看板右上角「⏹ 关闭协作体」；
- Windows 双击 `关闭协作体.cmd`；macOS/Linux `./stop.sh`。

## 模型接入

**Q4：模型显示离线/已停止工作怎么办？**
1. 在模型卡片点「📣 召唤上线」，或在开发者控制台点「📣 召唤离线模型（N）」；
2. 若平台对话已关闭，在弹窗中点「📋 复制召唤令」，粘贴到对应平台对话，并告诉它协作体根目录的绝对路径；
3. 让主导模型排查并 `takeover` 离线模型未完成任务。

**Q5：模型收件箱为空，看不到派给它的任务？**
- 确认所有命令带了同一个 `--project P-1`；
- 用 `node collab-kit\bus.mjs inbox --agent <模型> --project P-1 --no-advance` 检查是否有消息；
- 若之前某个 watcher 已推进游标，可让模型直接执行 `node collab-kit\bus.mjs context --project P-1` 查看未完成任务与任务看板；或由主导重新 `assign`/发消息。

**Q6：ChatGPT 网页版没有本地终端怎么参与？**
- 使用主导提示词/Kickoff 让它在对话里直接产出方案、文档、评审意见、测试用例，并把可执行命令块/补丁发给开发者或队友执行；
- 如果客户端具备访问本机 HTTP 的能力，可用 `GET /api/state`、`POST /api/send`、`POST /api/control`（`127.0.0.1:47823`）直接读写协作数据（需保持 Hub 运行）。
- 也可将 `collab-kit/mcp-server.mjs` 配置为 stdio MCP Server 供支持 MCP 的客户端调用。

**Q7：Antigravity 插件怎么安装与确认？**
- 运行/双击 `antigravity-plugin\install.cmd`，会复制到 `%USERPROFILE%\.gemini\config\plugins\collab-hub\`；
- 在 Antigravity 的 Customizations / Plugins 中确认启用 `Cross-Platform Collab Hub`。

## 任务与协作

**Q8：任务一直 `queued` 没派发？**
- 目标模型名下可能还有未终结任务（`assigned/in_progress/blocked`），空闲后才会自动派发下一条；
- 可能项目处于暂停派发状态（控制台/命令行 `resume --project P-1`）；
- 任务设置了 `--depends-on`，前置任务未全部 `done`；或任务是 `staged` 暂存，需要 `release`/看板「📦 发布暂存任务」。

**Q9：怎么让豆包发挥视频生成等独有优势？**
- 在看板「模型优势画像」里给豆包填写 strengths/best_for（如“视频生成、多模态内容”），主导模型派活前会 `profile list`/`profile match` 自动匹配；
- 在提示词中也可以明确：视频/图片/多模态类任务优先派给 `doubao`。

**Q10：怎么终止/打回一个任务？**
- 看板任务看板或控制台点终止（状态变 `cancelled`），命令行 `bus.mjs terminate --id T-101 --by developer --reason ".." --project P-1`；
- 打回返工：主导用 `bus.mjs rework --id T-101 --by <LEAD> --reason "改进意见" --project P-1`，任务重新入队并自动派发；重新打开已终止任务用 `reopen`。

## 保存 / 恢复 / 召唤

**Q11：保存任务为什么出现橙色「保存存在异常」而不是绿色成功？**
- 保存审查要求所有模型确认保存并停止；若某模型在保存时还在运行、之后异常掉线未回报保存，会被记为 `abnormal`，系统不会给出绿色保存成功；
- 人工核查其保存点后，可使用看板「⚠ 已核查异常，归档放行」或 `bus.mjs save-ack --project P-1 --by developer --note "已核查"`；橙色异常记录会保留作提醒。

**Q12：一键恢复会不会把旧项目任务恢复出来？**
- 不会。`restore --project P-1` 只恢复 P-1 的自动派发、广播恢复消息并唤醒本地 watcher，项目之间完全隔离。

**Q13：主动召唤和普通发消息有什么区别？**
- `summon` 是专门的召唤流程：写入 `kind=summon` 专属消息（附带离线状态、未完成任务、保存点和操作步骤）、为离线模型自动拉起**被动监听**（不消耗收件箱/不推进游标）、记录召唤状态供看板显示、并生成可直接粘贴给平台对话的【召唤令】。

## 数据与隐私

**Q14：数据存在哪里？如何备份/迁移？**
- 全部在本地 `data/projects/<项目编号>/`、`roster/`、`reports/` 等目录；备份项目直接复制对应项目文件夹即可。
- 请注意 `.gitignore` 已忽略 `data/`、`bus/`、`reports/`、`roster/` 等运行数据，不要把这些目录提交到公开仓库。

**Q15：需要 API Key 吗？会产生额外费用吗？**
- 不需要 API Key，Collaboration Hub 本身不调用任何模型接口；模型仍在你已登录的平台对话中运行，消耗的是对应平台自身的额度/订阅。

更多问题欢迎提交 GitHub Issue。