#!/usr/bin/env node
// collab-kit/onboard.mjs — 一键生成「新对话入驻包」（T-014）
// 把生成的文件全文发给一个没有任何对话记录的新智能体，它即可立刻适配协作体：
//   知道自己是谁（平台 + 对话 + 所属项目）、只处理本项目（与其他项目互不相通）、
//   会读收件箱、会拉任务、会写项目级心跳、会锁文件、会汇报、会响应保存/恢复与完成度审查。
//
// 用法:
//   node collab-kit/onboard.mjs --project P-1 --agent doubao [--platform "豆包"] [--role 辅助|主导] [--out 路径] [--print]
//   node collab-kit/onboard.mjs --project P-1 --all        # 为该项目模型列表里的每个模型各生成一份
import fs from 'node:fs';
import path from 'node:path';
import * as core from './lib/bus-core.mjs';

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      if (['all', 'print', 'help'].includes(key)) {
        args[key] = true;
        continue;
      }
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        args[key] = next;
        i++;
      } else args[key] = true;
    } else args._.push(a);
  }
  return args;
}

function fail(msg, code = 2) {
  console.error(`[onboard] 错误: ${msg}`);
  process.exit(code);
}

const PLATFORM_GUESS = { gemini: 'Antigravity (Gemini)', doubao: '豆包 (Doubao)', chatgpt: 'ChatGPT', deepseek: 'DeepSeek Harness', claude: 'Claude', qwen: '通义千问', kimi: 'Kimi' };

function renderKickoff(st, project, agent, opts = {}) {
  const pid = project.id;
  const platform = opts.platform || PLATFORM_GUESS[agent] || agent;
  const roleArg = opts.role || '';
  const isLead = roleArg ? /主导/.test(roleArg) : project.lead === agent;
  const role = roleArg || (isLead ? `主导模型（LEAD，由开发者指定；本项目主导模型：${project.lead || agent}）` : `辅助模型（ASSIST，由主导模型 ${project.lead || 'LEAD'} 派活）`);
  const tasks = (st.tasks || []).filter((t) => (t.project || '') === pid);
  const taskIds = new Set(tasks.map((t) => t.id));
  const taskProjectOf = new Map((st.tasks || []).map((t) => [t.id, t.project || '']));
  const msgs = (st.messages || []).filter((m) => core.messageBelongsToProject(m, pid, taskProjectOf));
  const reps = (st.reports || []).filter((r) => core.messageBelongsToProject(r, pid, taskProjectOf));
  const pending = tasks.filter((t) => ['todo', 'queued', 'assigned', 'in_progress', 'blocked', 'review'].includes(t.status));
  const agentHb = ((st.agents_by_project || {})[pid] || {})[agent] || null;
  const rosterModels = (st.roster && st.roster.models) || {};
  const dispName = (rosterModels[agent] && rosterModels[agent].display_name) || agent;
  const hubUrl = (st.hub && st.hub.url) || 'http://127.0.0.1:47823/';
  const B = 'node collab-kit/bus.mjs';
  const nodeNote = platform.includes('Antigravity') ? '（Antigravity 端把 node 换成 "%APPDATA%\\Antigravity\\bin\\agy-node.cmd"）' : '';

  const L = [];
  L.push(`# 协作体一键入驻包（KICKOFF）· ${pid} · ${agent} · ${platform}`);
  L.push('');
  L.push(`> **使用方法**：把本文件**全文**复制发给一个没有任何对话记录的新智能体（${platform} 新对话）即可，它读完就能立即适配协作体并开始工作。`);
  L.push(`> 生成时间：${core.nowIso()} ｜ 项目根目录：\`${core.ROOT}\` ｜ 实时看板：${hubUrl}`);
  L.push('');
  L.push('## 一、你是谁（必须严格遵守）');
  L.push('');
  L.push(`- 你是 **${platform}** 平台上的一个**新对话**，在协作体中的唯一身份是：\`${agent}\`，归属项目 **${pid} · ${project.title || ''}**（显示名：${dispName}）。`);
  L.push(`- 你的角色：**${role}**。`);
  L.push(`- **项目数据完全隔离**：本项目的全部数据（事件日志/心跳/游标/保存点）都在独立文件夹 \`data/projects/${pid}/\` 中；其他项目（如 P-2…）有自己的文件夹、自己的模型对话，**不同项目互不相通**。`);
  L.push(`- **对话 = 智能体；同一平台可以同时开多个对话**：其他项目（如 P-2…）有它们自己的对话与模型，**不同项目互不相通**。你**只处理 ${pid} 的任务与消息**，不读不写其他项目的数据，不发不带 \`--project ${pid}\` 的心跳，不处理他人项目的派发。`);
  L.push(`- 当前心跳状态：${agentHb ? (agentHb.online ? `在线（${agentHb.display_state || agentHb.state}）` : '离线/心跳超时') : '尚未在本项目上线（首次心跳后显示在线）'}。`);
  L.push(`- 纪律：不泄露账号密码/API Key/Token；不修改 \`roster/\`（用户维护的模型优势画像，只读）；不改用户/其他智能体文件；动手改共享文件前先 \`lock\`。`);
  L.push('');
  L.push('## 二、项目现状快照（生成时）');
  L.push('');
  L.push(`- 项目：**${pid} · ${project.title || ''}**（状态 ${project.status || 'active'}${project.paused ? '，⏸ 自动派发已暂停' : ''}）${project.desc ? '：' + project.desc : ''}`);
  L.push(`- 进度：完成 ${project.done_count}/${project.task_count}（${project.progress}%）${project.active_count ? '，进行中 ' + project.active_count : ''}${project.queued_count ? '，排队 ' + project.queued_count : ''}${project.staged_count ? '，暂存 ' + project.staged_count : ''}`);
  L.push(`- 本项目模型列表（各自是独立对话）：${(project.agents || []).join('、') || '—'}  ｜ 数据文件夹：\`data/projects/${pid}/\``);
  L.push(`- 未终结任务（${pending.length}）：${pending.length ? '' : '（无，等待主导模型派发或用户指示）'}`);
  for (const t of pending.slice(0, 30)) L.push(`  - ${t.id} · ${t.title || ''}（负责人 ${t.owner || '—'}，${t.status} ${t.progress}%${t.note ? '｜' + String(t.note).replace(/\r?\n/g, ' ') : ''}）`);
  L.push(`- 最近阶段汇报（本项目）：`);
  if (!reps.length) L.push('  - （暂无）');
  for (const r of reps.slice(-5).reverse()) L.push(`  - [${core.fmtClock(r.ts)}] ${r.from || 'system'}${r.task ? '（' + r.task + '）' : ''}：${String(r.text || '').replace(/\r?\n/g, ' / ').slice(0, 300)}`);
  L.push(`- 最近消息（本项目，最近 8 条）：`);
  const recent = msgs.slice(-8).reverse();
  if (!recent.length) L.push('  - （暂无）');
  for (const m of recent) L.push(`  - [${core.fmtClock(m.ts)}] ${m.from} → ${m.to}（${m.kind || 'message'}${m.task ? '/' + m.task : ''}）：${String(m.text || '').replace(/\r?\n/g, ' / ').slice(0, 240)}`);
  L.push('');
  L.push('## 三、入驻后立刻执行的 5 步');
  L.push('');
  L.push('1. 确认工作目录：所有命令都在项目根目录执行 `' + core.ROOT + '`；确认 `node -v` 可用' + (nodeNote ? ' ' + nodeNote : '') + '。');
  L.push('2. 读规则：`docs/ONBOARDING_AND_RULES.md`（至少读「十大铁律」）、`roster/ROSTER.md`（只读画像）；再运行 `' + B + ' context --project ' + pid + '` 读本项目上下文包。');
  L.push(`3. 看自己在本项目收件箱（只看本项目，不动游标）：\`${B} inbox --agent ${agent} --project ${pid} --no-advance\``);
  L.push(`4. 认领/接续任务：若上面任务列表有负责人是 ${agent} 的任务 → \`${B} task --id <T-xxx> --owner ${agent} --status in_progress --progress N --note "开工：..." --project ${pid}\`（自动写本项目「正在工作」心跳）；若空等派活，向主导模型/用户报到：\`${B} report --from ${agent} --text "【${agent}@${pid} 已入驻】..." --project ${pid}\``);
  L.push(`5. 挂起监听（后台/持续）：\`node collab-kit/watch.mjs --agent ${agent} --project ${pid} --timeout 1800\`（收到本项目新消息即醒；空闲时每 10 秒写本项目心跳）。`);
  L.push('');
  L.push('## 四、命令速查（全部带 `--project ' + pid + '`，不要跨项目）');
  L.push('');
  L.push('```powershell');
  L.push(`# 收件箱 / 监听（只看 ${pid}）`);
  L.push(`${B} inbox --agent ${agent} --project ${pid}`);
  L.push(`node collab-kit/watch.mjs --agent ${agent} --project ${pid} --timeout 1800`);
  L.push('');
  L.push('# 心跳（本项目独立心跳；工作态由 task in_progress/blocked/review 自动写入）');
  L.push(`${B} heartbeat --agent ${agent} --project ${pid} --state watching --activity "监听 ${pid} 总线"`);
  L.push('');
  L.push('# 任务：接续 / 更新进度（自动刷新「正在工作」心跳）/ 交付验收');
  L.push(`${B} task --id T-xxx --owner ${agent} --status in_progress --progress 30 --note "做到哪、下一步" --project ${pid}`);
  L.push(`${B} task --id T-xxx --status review --progress 90 --note "已交付，等待验收" --project ${pid}`);
  L.push(`${B} task --id T-xxx --status done --progress 100 --note "验收通过" --project ${pid}`);
  L.push('');
  L.push('# 文件锁（改共享文件前锁、写完解锁）');
  L.push(`${B} lock --file collab-kit/lib/xxx.mjs --owner ${agent} --task T-xxx --ttl 1800 --project ${pid}`);
  L.push(`${B} unlock --file collab-kit/lib/xxx.mjs --owner ${agent} --task T-xxx --project ${pid}`);
  L.push('');
  L.push('# 阶段汇报 / 提问 / 阻塞（发给用户与主导模型）');
  L.push(`${B} report --from ${agent} --task T-xxx --text "阶段汇报：..." --project ${pid}`);
  L.push(`${B} send --from ${agent} --to lead --kind blocker --task T-xxx --text "阻塞：..." --needs-reply --project ${pid}`);
  L.push('');
  L.push('# 查看本项目实时状态（终端）/ 网页看板（顶部选项目 tab）');
  L.push(`${B} state`);
  L.push(`${hubUrl}`);
  L.push('```');
  L.push('');
  if (isLead) {
    L.push(`## 五、主导模型（LEAD）专项职责 —— 你是本项目的主导模型 ${agent}`);
    L.push('');
    L.push('1. **与开发者持续沟通、共同制定开发方向**：不要闷头单干。接手后先用 `report` 向开发者汇报现状与计划；每个阶段、每个决策点、发现需求变化或风险时，主动用 `report` / 看板消息与开发者沟通，提出 2~3 个可选方向并说明利弊，等开发者确认后再推进大方向。');
    L.push('2. **依据模型优势画像分派任务**：派活前先读 `roster/ROSTER.md`（或 `' + B + ' profile list` / `profile match --need "需求"`），结合开发者在看板里维护的各模型优势，用 `' + B + ' assign --from ' + agent + ' --to <辅助模型> --id T-xxx --title ".." --desc ".." --acceptance ".." --files ".." --project ' + pid + '` 连续派发任务；可一次把多个任务放入队列，辅助模型空闲时自动下发并唤醒。');
    L.push('3. **整合项目、验收与改进**：定期汇总各模型交付，逐条对照原始需求与验收标准复核（读代码/复跑测试/检查文档与保存点），判断是否按要求完成、是否还有改进空间。**发现问题要敢于提出批评与改进意见**：用 `' + B + ' send --from ' + agent + ' --to <辅助模型> --kind review --task T-xxx --needs-reply --project ' + pid + ' --text "问题：…；原因：…；改进要求：…；验收标准：…"' + '` 明确指出不足并给出具体可执行的返工要求（必要时 `task --status in_progress` 打回）。**辅助模型做得好也要及时鼓励**：在 `report` / `send` 中具体表扬做得好的地方，肯定贡献，保持团队积极性。');
    L.push('4. **主导也要亲自干活**：你同样要承担符合自身优势与擅长的任务（自己写代码/文档/测试/评审），把适合自己的任务用 `' + B + ' task --id T-xxx --owner ' + agent + ' --status in_progress --progress N --note ".." --project ' + pid + '` 接过来并持续推进、产出可验证成果，**绝不能只派活不干活**。');
    L.push('5. **盯住项目状态与风险**：关注看板模型列表与警示（某模型已停止工作 + 原因）；发现辅助模型离线/卡住 → 查原因（`inbox` / `tail`），必要时发 `alert --project ' + pid + ' --agent <模型> --reason ".."` 并 `takeover --from ' + agent + ' --agent <模型> --project ' + pid + '` 接管或重新派发；发现范围变化及时与开发者确认。');
    L.push('6. **角色归属**：主导模型由开发者指定（当前为 ' + (project.lead || agent) + '），只有开发者可以更换；不要越权更改，也不要让辅助模型替你决策。');
    L.push('');
  }
  L.push('## 六、必须遵守的协作铁律（隔离版摘要）');
  L.push('');
  L.push(`1. **只在 ${pid} 内活动**：心跳/收件箱/任务/汇报/警示都带 \`--project ${pid}\`；不读不写其他项目。`);
  L.push('2. **先看再做**：每次被唤醒先 `inbox --project` 与 `tail --lines 20`，再动任务；不确定就问（send --kind question --needs-reply）或向用户确认。');
  L.push('3. **锁文件**：改共享文件前必须 `lock`（TTL 默认 1800s），完成后 `unlock`；不要持有他人锁。');
  L.push('4. **持续汇报**：每完成一个可验证步骤就 `task --progress/--note` 更新；里程碑/发现/阻塞用 `report` / `send` 写给用户与主导模型（看板与 LIVE_REPORT 实时可见）。');
  L.push('5. **验收闭环**：完成即交 `review` 并 `send --kind handoff`；主导/用户确认后 `done`；不要虚报已完成。');
  L.push('6. **响应保存/恢复**：收到【保存进度 · ' + pid + '】→ 更新保存点到任务 note → 发「【进度保存】」report → 心跳 `idle`（活动写「已保存进度，等待一键恢复」）→ 结束会话不再挂 watch；系统随后做「保存任务审查」，所有模型都确认保存并停止后看板显示「保存成功」。收到【恢复任务 · ' + pid + '】→ 读 context 上下文包与本项目收件箱 → `task --status in_progress --note "恢复：从保存点继续"` → 重新挂 watch。');
  L.push('7. **离线/暂停警示**：本项目模型心跳超 35s 或主导发布 `alert --project ' + pid + '` 会在看板显示「⚠ <模型> 已停止工作：<原因>」；主导模型负责查因并用 `takeover --from <LEAD> --agent <离线模型>` 接管其未终结任务。');
  L.push('8. **空闲完成度审查**：全部任务终结且空闲超 5 分钟，总线广播【完成度审查触发】；核对交付与测试后：确认完成 → 发 report 以「【完成度审查确认】」开头 + `heartbeat --agent ' + agent + ' --project ' + pid + ' --state idle --activity "已完成度审查确认，终止工作"`；发现未完项 → 把对应任务改回 `in_progress` 继续。');
  L.push('9. **主导与辅助**：谁主导、谁辅助由用户指定；主导用 `assign --from <LEAD> --to <辅助> --id T-xxx --title ".." --desc ".." --acceptance ".." --project ' + pid + '` 连续派活；辅助按队列自动领取。');
  L.push('10. **安全**：绝不泄露账号密码/API Key/Token；不执行破坏性命令；不伪造测试或汇报。');
  L.push('11. **v2.0 接手与治理（先 context 再动手）**：新对话/恢复工作先执行 `' + B + ' context --project ' + pid + '` 读共享上下文包；关键决策与踩坑用 `memory add --project ' + pid + ' --from ' + agent + ' --tag decision --text ".."` 记入项目共享记忆；派活用 `--priority P0|P1|P2|P3` 与 `--depends-on "T-x,T-y"`（前置完成才自动派发）；验收打回用 `rework --id T-xxx --by ' + agent + ' --reason "改进意见" --project ' + pid + '`；任务交付必须带 `--evidence "测试结果/改动文件"`；环境异常先跑 `' + B + ' doctor --project ' + pid + '` 自检。支持 MCP 的客户端可直接把 `collab-kit/mcp-server.mjs` 配为 stdio MCP Server（提供 collab_state/inbox/send/task/assign/context/doctor/memory/rework 等 19 个工具）。');
  L.push('');
  L.push('## 七、读完请这样回复（示例）');
  L.push('');
  L.push(`> 已入驻协作体：${agent}（${platform} 对话）→ 项目 ${pid} · ${project.title || ''}，角色${role}。已读项目现状与铁律，现在开始：执行 inbox/接续任务并挂起 --project ${pid} 的监听。${isLead ? '作为主导模型，我先向开发者汇报现状与开发方向建议，并按各模型优势制定任务派发计划，同时认领我自己擅长的任务。' : ''}`);
  L.push('');
  L.push('---');
  L.push('_本文件由 `collab-kit/onboard.mjs` 自动生成。项目状态变化后请重新运行 onboard.mjs 生成最新入驻包。_');
  return L.join('\n') + '\n';
}

const args = parseArgs(process.argv.slice(2));
if (args.help) {
  console.log('用法: node collab-kit/onboard.mjs --project P-1 --agent doubao [--platform "豆包"] [--role "辅助模型"] [--out 路径] [--print]   （默认输出到 prompts（辅助模型提示词）/）');
  console.log('      node collab-kit/onboard.mjs --project P-1 --all');
  process.exit(0);
}
const st = core.buildState();
const pid = args.project && args.project !== true ? String(args.project) : '';
if (!pid) fail('缺少 --project <P-1>（可用: ' + st.projects.map((p) => p.id).join(', ') + '）');
const project = st.projects.find((p) => p.id === pid);
if (!project) fail(`项目不存在: ${pid}（可用: ${st.projects.map((p) => p.id).join(', ') || '无'}）`);
// 辅助模型提示词（入驻包）目录：优先使用带中文标识的 prompts（辅助模型提示词），兼容旧 onboarding 目录
const OUT_DIR_NAMES = ['prompts（辅助模型提示词）', 'prompts(辅助模型提示词)', 'onboarding'];
const existingOutDir = OUT_DIR_NAMES.map((n) => path.join(core.ROOT, n)).find((p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } });
const outDir = existingOutDir || path.join(core.ROOT, 'prompts（辅助模型提示词）');
fs.mkdirSync(outDir, { recursive: true });

let targets = [];
if (args.all) {
  targets = (project.agents || []).slice();
  if (!targets.length) fail(`项目 ${pid} 没有模型成员。先用 project update --id ${pid} --agents "gemini,doubao,chatgpt"`);
} else {
  const agent = args.agent && args.agent !== true ? String(args.agent) : '';
  if (!agent) fail('缺少 --agent <模型标识>（或使用 --all）');
  if (!/^[A-Za-z0-9_-]{1,32}$/.test(agent)) fail('agent 只能是字母/数字/下划线/短横线（≤32 字符）');
  if (!(project.agents || []).includes(agent)) {
    console.error(`[onboard] 提示: ${agent} 不在项目 ${pid} 的模型列表（${(project.agents || []).join(', ') || '空'}）中；如需纳入：${B()} project update --id ${pid} --add-agents ${agent}`);
  }
  targets = [agent];
}

function B() {
  return 'node collab-kit/bus.mjs';
}

for (const agent of targets) {
  const md = renderKickoff(st, project, agent, {
    platform: args.platform && args.platform !== true ? String(args.platform) : '',
    role: args.role && args.role !== true ? String(args.role) : '',
  });
  let out;
  if (args.out && args.out !== true) {
    out = path.isAbsolute(String(args.out)) ? String(args.out) : path.join(core.ROOT, String(args.out));
  } else {
    out = path.join(outDir, `KICKOFF_${pid}_${agent}.md`);
  }
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, md, 'utf8');
  console.log(`[onboard] 已生成入驻包: ${out}（发给 ${agent} 的新对话即可）`);
  if (args.print) console.log('\n' + md);
}