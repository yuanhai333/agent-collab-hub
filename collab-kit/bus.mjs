#!/usr/bin/env node
// collab-kit/bus.mjs — 实时总线命令（零依赖，Node >= 18）
// 用法: node bus.mjs <command> [--key value ...]
// 命令: send | say | task | report | lock | unlock | inbox | tail | state | heartbeat

import fs from 'node:fs';
import path from 'node:path';
import * as core from './lib/bus-core.mjs';

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      if (['needs-reply', 'all', 'json', 'no-advance', 'force', 'stage', 'check', 'no-watch'].includes(key)) {
        args[key] = true;
        continue;
      }
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        args[key] = next;
        i++;
      } else {
        args[key] = true;
      }
    } else {
      args._.push(a);
    }
  }
  return args;
}

function fail(msg, code = 2) {
  console.error(`[bus] 错误: ${msg}`);
  process.exit(code);
}

function refresh() {
  try {
    core.writeReports();
  } catch (err) {
    console.error(`[bus] 刷新报告失败（忽略）: ${err.message}`);
  }
}

function textOf(args) {
  if (args['text-file']) return fs.readFileSync(args['text-file'], 'utf8');
  if (args.text === undefined || args.text === true) fail('缺少 --text "..."（或 --text-file 路径）');
  return String(args.text);
}

function splitList(v) {
  if (v === undefined) return undefined;
  if (v === true) return [];
  return String(v)
    .split(/[,，、;；]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function reportDispatch(dispatched) {
  for (const d of dispatched) {
    console.log(`[bus] 自动派发: ${d.id} -> ${d.owner}（已写入其收件箱 kind=assign，将唤醒其监听）`);
  }
}

// T-022：优先级解析（P0 最高 → 5；支持 high/medium/normal/low 与数字 1-5，默认 3）
function parsePriority(v, dflt = 3) {
  if (v === undefined || v === true || v === '') return dflt;
  const s = String(v).trim().toLowerCase();
  const alias = { p0: 1, p1: 2, p2: 3, p3: 4, p4: 5, p5: 5, urgent: 1, high: 1, medium: 2, normal: 3, low: 4 };
  if (alias[s] !== undefined) return alias[s];
  const n = Number(s);
  if (Number.isFinite(n)) return Math.max(1, Math.min(5, Math.round(n)));
  return dflt;
}

function collectContext(pid) {
  const st = core.buildState();
  const p = pid ? st.projects.find((x) => x.id === pid) || null : null;
  const tasks = st.tasks.filter((t) => (pid ? (t.project || '') === pid : !t.project));
  const taskIds = new Set(tasks.map((t) => t.id));
  const agents = (pid ? st.agents_by_project && st.agents_by_project[pid] : st.agents) || {};
  const reports = st.reports.filter((r) => (pid ? (r.project || '') === pid : !r.project));
  const messages = st.messages.filter((m) => (pid ? (m.project || '') === pid || (m.task && taskIds.has(m.task)) : !m.project));
  const locks = st.locks.filter((l) => (pid ? (l.project || '') === pid || (l.task && taskIds.has(l.task)) : !l.project));
  const memories = core.readMemories(pid, 20);
  const events = pid ? core.readEvents(pid) : core.readEvents();
  const latestSave = pid ? (st.latest_saves && st.latest_saves[pid]) || null : st.latest_save || null;
  return { st, p, tasks, agents, reports, messages, locks, memories, events, latestSave };
}

function renderContextMarkdown(pid) {
  const { st, p, tasks, agents, reports, messages, locks, memories, events, latestSave } = collectContext(pid);
  const L = [];
  L.push(`# 协作上下文包 · ${pid || '全局'} · ${core.nowIso()}`);
  L.push('');
  if (p) {
    L.push(`> 项目：**${p.id} · ${p.title || ''}**（${p.status}）｜ 主导模型：**${p.lead || '—'}** ｜ 模型成员：${(p.agents || []).join(', ') || '—'} ｜ 进度 ${p.done_count}/${p.task_count}（${p.progress}%）`);
    L.push(`> 数据目录：\`${core.projectDataDir(p.id)}\``);
  } else if (pid) {
    L.push(`> ⚠ 项目 ${pid} 不存在`);
  } else {
    L.push('> 全局（未归属项目）上下文');
  }
  L.push('');
  L.push('## 1. 模型在线状态');
  for (const n of Object.keys(agents)) {
    const a = agents[n] || {};
    L.push(`- ${n}: ${a.online ? '🟢 在线' : '⚪ 离线'} ｜ ${a.work_desc || a.activity || '—'}`);
  }
  if (!Object.keys(agents).length) L.push('- （无心跳记录）');
  L.push('');
  const active = tasks.filter((t) => !['done', 'cancelled'].includes(t.status));
  L.push(`## 2. 未完成任务（${active.length}）`);
  for (const t of active) {
    const s = core.TASK_STATUS[t.status] || core.TASK_STATUS.todo;
    const extra = [];
    if (t.depends_on && t.depends_on.length) extra.push(`依赖: ${t.depends_on.join(', ')}`);
    if (t.rework_count) extra.push(`返工×${t.rework_count}`);
    if (t.acceptance) extra.push(`验收: ${String(t.acceptance).slice(0, 120)}`);
    L.push(`- **${t.id}** [${s.emoji} ${t.status} ${t.progress}%] 负责人 ${t.owner || '—'} ｜ ${t.title || ''}${extra.length ? ' ｜ ' + extra.join(' ｜ ') : ''}${t.note ? ' ｜ ' + String(t.note).replace(/\s+/g, ' ').slice(0, 120) : ''}`);
  }
  if (!active.length) L.push('- （无未完成任务）');
  L.push('');
  const done = tasks.filter((t) => t.status === 'done').slice(-8);
  L.push(`## 3. 最近完成（${done.length}）`);
  for (const t of done) L.push(`- ${t.id} ｜ ${t.title || ''} ｜ 负责人 ${t.owner || '—'}${t.evidence ? ' ｜ 证据: ' + String(t.evidence).slice(0, 100) : ''}`);
  if (!done.length) L.push('- （暂无）');
  L.push('');
  L.push('## 4. 最近汇报（最多 5 条）');
  for (const r of reports.slice(-5)) L.push(`- [${core.fmtClock(r.ts)}] ${r.from}${r.task ? '（' + r.task + '）' : ''}：${String(r.text || '').replace(/\s+/g, ' ').slice(0, 320)}`);
  if (!reports.length) L.push('- （暂无）');
  L.push('');
  const keyMsgs = messages.filter((m) => ['decision', 'blocker', 'question', 'review'].includes(m.kind)).slice(-6);
  L.push(`## 5. 关键消息（decision/blocker/question/review，最近 ${keyMsgs.length} 条）`);
  for (const m of keyMsgs) L.push(`- [${core.fmtClock(m.ts)}] ${m.from} → ${m.to}（${m.kind}${m.task ? ' · ' + m.task : ''}）：${String(m.text || '').replace(/\s+/g, ' ').slice(0, 220)}`);
  if (!keyMsgs.length) L.push('- （暂无）');
  L.push('');
  L.push(`## 6. 共享记忆（最近 ${memories.length} 条）`);
  for (const m of memories) L.push(`- [${core.fmtClock(m.ts)}] ${m.from || '—'}〔${m.tag || 'note'}〕：${String(m.text || '').replace(/\s+/g, ' ').slice(0, 300)}`);
  if (!memories.length) L.push('- （暂无；用 bus.mjs memory add --from <你> --project ' + (pid || 'P-1') + ' --text "..." 记录关键决策/踩坑）');
  L.push('');
  L.push('## 7. 活跃文件锁');
  for (const l of locks) L.push(`- ${l.file} ← ${l.owner}（任务 ${l.task || '—'}，剩余 ${Math.max(0, Math.round((l.expires_ms - Date.now()) / 1000))}s）`);
  if (!locks.length) L.push('- （无）');
  L.push('');
  if (latestSave) L.push(`## 8. 最新保存点\n- ${latestSave.id} @ ${latestSave.saved_at} ｜ 未完成: ${(latestSave.pending || []).join(', ') || '无'} ｜ 暂存: ${(latestSave.staged || []).join(', ') || '无'}`);
  else L.push('## 8. 最新保存点\n- （暂无保存点）');
  L.push('');
  L.push('## 9. 最近事件（10 条）');
  for (const e of events.slice(-10)) L.push(`- ${core.summarizeEvent(e)}`);
  if (!events.length) L.push('- （暂无事件）');
  L.push('');
  return L.join('\n');
}

function runDoctor(pid) {
  const st = core.buildState();
  const rows = [];
  const add = (level, label, detail) => rows.push({ level, label, detail });
  const major = Number(String(process.versions.node).split('.')[0]);
  add(major >= 18 ? 'ok' : 'bad', 'Node.js 版本', `${process.versions.node}（要求 ≥18）`);
  add('ok', '工作目录', core.ROOT);
  try {
    const testFile = core.memoryFile(pid || '') + '.doctor.tmp';
    core.atomicWrite(testFile, 'ok-' + Date.now());
    const got = fs.readFileSync(testFile, 'utf8');
    try { fs.unlinkSync(testFile); } catch { /* ignore */ }
    add(got.startsWith('ok-') ? 'ok' : 'bad', '心跳/原子写能力', 'atomicWrite + 读回成功（无权限/占用问题）');
  } catch (err) {
    add('bad', '心跳/原子写能力', '写入失败: ' + (err && err.message));
  }
  try {
    const info = core.readHubInfo();
    let alive = false;
    if (info && info.pid) {
      try { process.kill(Number(info.pid), 0); alive = true; } catch { alive = false; }
    }
    if (alive) add('ok', '实时看板 Hub', `运行中 pid=${info.pid} @ http://127.0.0.1:${info.port || 47823}/`);
    else add('warn', '实时看板 Hub', '未运行（双击 打开协作体.cmd 或 node collab-kit\\launch.mjs 启动）');
  } catch {
    add('warn', '实时看板 Hub', '未运行或 bus/hub.json 不可读');
  }
  try {
    const mp = path.join(core.BUS_DIR, 'lead-monitor.json');
    let alive = false;
    if (fs.existsSync(mp)) {
      const j = JSON.parse(fs.readFileSync(mp, 'utf8'));
      try { process.kill(Number(j.pid), 0); alive = true; } catch { alive = false; }
    }
    add(alive ? 'ok' : 'warn', '主导监控守护', alive ? `运行中 pid=${JSON.parse(fs.readFileSync(mp, 'utf8')).pid}` : '未运行（打开协作体.cmd 会自动拉起 lead-monitor.mjs）');
  } catch {
    add('warn', '主导监控守护', '状态未知');
  }
  const pids = pid ? [pid] : (st.projects || []).map((p) => p.id);
  for (const id of pids) {
    const p = (st.projects || []).find((x) => x.id === id);
    if (!p) {
      add('bad', `项目 ${id}`, '项目不存在（bus.mjs project list 查看）');
      continue;
    }
    const dir = core.projectDataDir(id);
    add(fs.existsSync(dir) ? 'ok' : 'bad', `项目 ${id} 数据目录`, dir);
    const ev = core.readEvents(id);
    add(ev.length ? 'ok' : 'warn', `项目 ${id} 事件日志`, `${ev.length} 条事件`);
    add(p.lead && (p.agents || []).includes(p.lead) ? 'ok' : 'bad', `项目 ${id} 主导模型`, `主导=${p.lead || '—'}；成员=${(p.agents || []).join(', ') || '—'}`);
    const agents = (st.agents_by_project && st.agents_by_project[id]) || {};
    const online = Object.entries(agents).filter(([, a]) => a && a.online).map(([n]) => n);
    add(online.length ? 'ok' : 'warn', `项目 ${id} 在线模型`, online.length ? online.join(', ') : '暂无在线模型（离线模型由主导警示/接管）');
    const warns = (st.warnings_by_project && st.warnings_by_project[id]) || [];
    for (const w of warns) add('warn', `项目 ${id} 警示`, `${w.agent}: ${String(w.reason || '').slice(0, 90)}`);
    const staleLocks = (st.locks || []).filter((l) => l.expires_ms < Date.now());
    add(staleLocks.length ? 'warn' : 'ok', `项目 ${id} 文件锁`, staleLocks.length ? `过期遗留锁 ${staleLocks.map((l) => l.file).join(', ')}` : '无过期遗留锁');
    const tasks = (st.tasks || []).filter((t) => (t.project || '') === id);
    const stuck = tasks.filter((t) => t.status === 'queued' && (t.depends_on || []).some((d) => {
      const dt = tasks.find((x) => x.id === d);
      return !dt || dt.status !== 'done';
    }));
    add('ok', `项目 ${id} 任务概况`, `共 ${tasks.length} 条；未终结 ${tasks.filter((t) => !['done', 'cancelled'].includes(t.status)).length} 条；${stuck.length ? '等待依赖: ' + stuck.map((t) => `${t.id}(${t.depends_on.join('+')})`).join(', ') : '无依赖阻塞'}`);
    const rv = st.save_review_by_project && st.save_review_by_project[id];
    if (rv && rv.save_id) add(rv.verified ? 'ok' : 'warn', `项目 ${id} 保存审查`, rv.verified ? `✅ 保存成功（${rv.save_id}）` : `等待: ${(rv.pending || []).join(', ') || '—'}`);
  }
  const icon = { ok: '✅', warn: '⚠️', bad: '❌' };
  console.log(`=== COLLAB DOCTOR · ${core.nowIso()} · ${pid ? '项目 ' + pid : '全部项目'} ===`);
  for (const r of rows) console.log(`[doctor] ${icon[r.level] || '•'} ${r.label}: ${r.detail}`);
  const bad = rows.filter((r) => r.level === 'bad').length;
  const warn = rows.filter((r) => r.level === 'warn').length;
  console.log(`[doctor] 结论：${bad ? '❌ 发现 ' + bad + ' 个错误需处理' : '✅ 核心检查通过'}（警告 ${warn} 项）`);
  process.exitCode = bad ? 1 : 0;
}

const argv = process.argv.slice(2);
const cmd = argv.shift();
const args = parseArgs(argv);

switch (cmd) {
  case 'send':
  case 'say': {
    const from = args.from;
    const to = args.to || (cmd === 'say' ? 'all' : undefined);
    if (!from || from === true) fail('缺少 --from <agent>');
    if (!to || to === true) fail('缺少 --to <agent|all|user>');
    const evt = {
      type: 'message',
      from,
      to,
      kind: args.kind && args.kind !== true ? args.kind : 'message',
      task: args.task && args.task !== true ? args.task : '',
      text: textOf(args),
      requires_reply: !!args['needs-reply'],
      ...(args.project && args.project !== true ? { project: String(args.project) } : {}),
    };
    const e = core.appendEvent(evt);
    refresh();
    console.log(`[bus] message appended: ${e.from} -> ${e.to} | kind=${e.kind}${e.task ? ' | task=' + e.task : ''}${e.requires_reply ? ' | 需回复' : ''} | ts=${e.ts}`);
    break;
  }

  case 'task': {
    if (!args.id || args.id === true) fail('缺少 --id <T-xxx>');
    if (args.status && !core.TASK_STATUS[args.status]) {
      fail(`--status 只能是: ${Object.keys(core.TASK_STATUS).join(' / ')}`);
    }
    const stAll = core.buildState();
    const wantProj = args.project !== undefined && args.project !== true ? String(args.project) : '';
    const prev = (wantProj ? stAll.tasks.find((t) => t.id === args.id && (t.project || '') === wantProj) : null) || stAll.tasks.find((t) => t.id === args.id);
    const evt = {
      type: 'task',
      id: args.id,
      from: args.from && args.from !== true ? args.from : '',
      title: args.title !== undefined && args.title !== true ? args.title : undefined,
      owner: args.owner !== undefined && args.owner !== true ? args.owner : undefined,
      status: args.status !== undefined && args.status !== true ? args.status : undefined,
      progress: args.progress !== undefined && args.progress !== true ? Number(args.progress) : undefined,
      note: args.note !== undefined && args.note !== true ? args.note : undefined,
      evidence: args.evidence !== undefined && args.evidence !== true ? args.evidence : undefined,
      depends_on: args['depends-on'] !== undefined && args['depends-on'] !== true ? splitList(args['depends-on']) : undefined,
      project: wantProj || (prev && prev.project ? String(prev.project) : undefined),
    };
    core.appendEvent(evt);
    // T-010：负责人自己把任务推进到 执行中 / 阻塞 / 待验收 时，自动把心跳写成「正在工作 + 正在做什么」
    const hbOwner = evt.owner && evt.owner !== '' ? evt.owner : prev ? prev.owner : '';
    const hbTitle = evt.title !== undefined && evt.title !== '' ? evt.title : prev ? prev.title : '';
    const hbFromOk = !evt.from || evt.from === hbOwner;
    // T-014：心跳按项目隔离（任务归属的项目对话）
    const hbProject = evt.project !== undefined && evt.project !== '' ? String(evt.project) : prev && prev.project ? String(prev.project) : '';
    if (hbOwner && hbFromOk) {
      if (evt.status === 'in_progress') {
        core.writeHeartbeat(hbOwner, 'working', `正在工作：${evt.id} · ${hbTitle || ''}${evt.progress !== undefined ? `（${evt.progress}%）` : ''}`, undefined, hbProject);
      } else if (evt.status === 'blocked') {
        core.writeHeartbeat(hbOwner, 'working', `阻塞：${evt.id} · ${evt.note || hbTitle || ''}`, undefined, hbProject);
      } else if (evt.status === 'review') {
        core.writeHeartbeat(hbOwner, 'working', `已交付 ${evt.id}，等待验收`, undefined, hbProject);
      } else if (evt.status === 'rework') {
        core.writeHeartbeat(hbOwner, 'working', `返工：${evt.id} · ${evt.note || hbTitle || ''}`, undefined, hbProject);
      } else if (evt.status === 'done') {
        // T-011：任务完成 → 若心跳仍为 working 则回到 watching，避免看板长时间停留在“正在工作”
        const hb = core.readHeartbeats(hbProject)[hbOwner];
        if (hb && hb.state === 'working') core.writeHeartbeat(hbOwner, 'watching', `已完成 ${evt.id}，监听新任务中`, undefined, hbProject);
      }
    }
    const dispatched = core.autoDispatch();
    refresh();
    console.log(`[bus] task updated: ${evt.id}${evt.status ? ' -> ' + evt.status : ''}${evt.progress !== undefined ? ' ' + evt.progress + '%' : ''}${evt.owner ? ' (' + evt.owner + ')' : ''}`);
    reportDispatch(dispatched);
    break;
  }

  case 'terminate': {
    if (!args.id || args.id === true) fail('缺少 --id <T-xxx>');
    const by = args.by && args.by !== true ? String(args.by) : 'developer';
    const reason = args.reason && args.reason !== true ? String(args.reason) : '';
    const stAll = core.buildState();
    const cur = (args.project && args.project !== true ? stAll.tasks.find((t) => t.id === args.id && (t.project || '') === String(args.project)) : null) || stAll.tasks.find((t) => t.id === args.id);
    if (!cur) fail(`任务不存在: ${args.id}`);
    const proj = cur.project || (args.project && args.project !== true ? String(args.project) : '');
    core.appendEvent({ type: 'control', action: 'terminate_task', id: args.id, by, reason, from: by, ...(proj ? { project: proj } : {}) });
    const dispatched = core.autoDispatch();
    refresh();
    console.log(`[bus] ⛔ terminated: ${args.id}（by ${by}${reason ? '：' + reason : ''}）`);
    reportDispatch(dispatched);
    break;
  }

  case 'reopen': {
    if (!args.id || args.id === true) fail('缺少 --id <T-xxx>');
    const by = args.by && args.by !== true ? String(args.by) : 'developer';
    const stAll = core.buildState();
    const cur = (args.project && args.project !== true ? stAll.tasks.find((t) => t.id === args.id && (t.project || '') === String(args.project)) : null) || stAll.tasks.find((t) => t.id === args.id);
    const proj = (cur && cur.project) || (args.project && args.project !== true ? String(args.project) : '');
    core.appendEvent({ type: 'task', id: args.id, from: by, status: 'todo', progress: 0, note: args.note && args.note !== true ? String(args.note) : '开发者重新打开任务', ...(proj ? { project: proj } : {}) });
    refresh();
    console.log(`[bus] ♻ reopened: ${args.id} -> todo`);
    break;
  }

  case 'pause':
  case 'resume': {
    const by = args.by && args.by !== true ? String(args.by) : 'developer';
    const reason = args.reason && args.reason !== true ? String(args.reason) : '';
    const project = args.project && args.project !== true ? String(args.project) : '';
    core.appendEvent({ type: 'control', action: cmd === 'pause' ? 'pause_dispatch' : 'resume_dispatch', by, reason, from: by, ...(project ? { project } : {}) });
    const dispatched = cmd === 'resume' ? core.autoDispatch() : [];
    refresh();
    console.log(`[bus] 自动派发已${cmd === 'pause' ? '暂停 ⏸' : '恢复 ▶'}${project ? '（项目 ' + project + '）' : ''}（by ${by}${reason ? '：' + reason : ''}）`);
    reportDispatch(dispatched);
    break;
  }

  case 'alert': {
    if (!args.agent || args.agent === true) fail('缺少 --agent <模型名>');
    if (!args.reason || args.reason === true) fail('缺少 --reason "停止工作原因"');
    const by = args.by && args.by !== true ? String(args.by) : 'lead';
    const proj = args.project && args.project !== true ? String(args.project) : '';
    core.appendEvent({ type: 'control', action: 'alert', agent: args.agent, reason: String(args.reason), by, from: by, ...(proj ? { project: proj } : {}) });
    refresh();
    console.log(`[bus] ⚠ 警示已发布${proj ? '（项目 ' + proj + '）' : ''}: ${args.agent} 已停止工作：${args.reason}`);
    break;
  }

  case 'resolve-alert': {
    if (!args.agent || args.agent === true) fail('缺少 --agent <模型名>');
    const by = args.by && args.by !== true ? String(args.by) : 'lead';
    const proj = args.project && args.project !== true ? String(args.project) : '';
    core.appendEvent({ type: 'control', action: 'resolve_alert', agent: args.agent, by, from: by, ...(proj ? { project: proj } : {}) });
    refresh();
    console.log(`[bus] 警示已清除${proj ? '（项目 ' + proj + '）' : ''}: ${args.agent}`);
    break;
  }

  case 'takeover': {
    // 主导模型（LEAD）发现某模型停止工作后：直接接管其名下未终结任务并重新发布（T-010）
    const from = args.from && args.from !== true ? String(args.from) : '';
    const agent = args.agent && args.agent !== true ? String(args.agent) : '';
    const to = args.to && args.to !== true ? String(args.to) : from;
    if (!from) fail('缺少 --from <LEAD>');
    if (!agent) fail('缺少 --agent <停止工作的模型>');
    if (!to) fail('缺少 --to <接管者，默认 --from>');
    const st0 = core.buildState();
    const pendProj = args.project && args.project !== true ? String(args.project) : '';
    const pending = st0.tasks.filter((t) => t.owner === agent && ['assigned', 'in_progress', 'blocked', 'queued', 'review'].includes(t.status) && (!pendProj || (t.project || '') === pendProj));
    if (!pending.length) {
      console.log(`[bus] ${agent} 名下没有需要接管的未终结任务`);
      break;
    }
    for (const t of pending) {
      core.appendEvent({ type: 'task', id: t.id, from, owner: to, status: 'in_progress', progress: t.progress || 0, note: `接管：原负责人 ${agent} 已停止工作，由 ${from} 接管`, ...(t.project ? { project: t.project } : {}) });
      core.appendEvent({
        type: 'message',
        from,
        to,
        kind: 'assign',
        task: t.id,
        text: `【主导接管】${t.id} · ${t.title || ''}\n原负责人 ${agent} 已停止工作，现由 ${to} 接管执行。请按顺序：认领（task --status in_progress）→ 执行 → 交付 review。`,
        requires_reply: false,
        ...(t.project ? { project: t.project } : {}),
      });
    }
    refresh();
    console.log(`[bus] takeover: ${pending.map((t) => `${t.id}(${t.status})`).join(', ')} → ${to}`);
    break;
  }

  case 'release': {
    // 开发者发布暂存任务（T-011 v1.5）：staged -> queued，然后走正常自动派发
    if (!args.all && (!args.id || args.id === true)) fail('缺少 --id <T-xxx> 或 --all');
    const by = args.by && args.by !== true ? String(args.by) : 'developer';
    const st0 = core.buildState();
    const releaseProject = args.project && args.project !== true ? String(args.project) : '';
    const targets = args.all ? st0.tasks.filter((t) => t.status === 'staged' && (!releaseProject || (t.project || '') === releaseProject)) : st0.tasks.filter((t) => t.status === 'staged' && t.id === args.id);
    if (!targets.length) {
      console.log('[bus] 没有可发布的暂存任务（staged）');
      break;
    }
    for (const t of targets) {
      core.appendEvent({ type: 'task', id: t.id, from: by, status: 'queued', progress: t.progress || 0, note: args.note && args.note !== true ? String(args.note) : '开发者发布暂存任务（queued，等待自动派发）', ...(t.project ? { project: t.project } : {}) });
    }
    const projSet = new Set(targets.map((t) => t.project || ''));
    const relProj = releaseProject || (projSet.size === 1 ? [...projSet][0] : '');
    core.appendEvent({ type: 'control', action: 'publish_staged', by, from: by, ids: targets.map((t) => t.id), note: args.note && args.note !== true ? String(args.note) : '', ...(relProj ? { project: relProj } : {}) });
    const dispatched = core.autoDispatch();
    refresh();
    console.log(`[bus] 📦 已发布暂存任务: ${targets.map((t) => t.id).join(', ')} -> queued`);
    reportDispatch(dispatched);
    break;
  }

  case 'project': {
    // 项目列表（T-011 v1.5）
    const op = args._[0] || 'list';
    if (op === 'create' || op === 'update' || op === 'set') {
      if (!args.id || args.id === true) fail('缺少 --id <P-xxx>');
      if (op === 'create' && (!args.title || args.title === true)) fail('缺少 --title "项目名称"');
      const from = args.from && args.from !== true ? String(args.from) : 'lead';
      const evt = { type: 'project', id: String(args.id), from };
      if (args.title !== undefined && args.title !== true) evt.title = String(args.title);
      if (args.desc !== undefined && args.desc !== true) evt.desc = String(args.desc);
      if (args.status !== undefined && args.status !== true) evt.status = String(args.status);
      // T-013：该项目独立的模型成员列表（--agents 覆盖 / --add-agents 追加 / --remove-agents 移除）
      if (args.agents !== undefined) evt.agents = core.normalizeAgents(args.agents === true ? [] : String(args.agents));
      if (args['add-agents'] !== undefined) evt.add_agents = core.normalizeAgents(args['add-agents'] === true ? [] : String(args['add-agents']));
      if (args['remove-agents'] !== undefined) evt.remove_agents = core.normalizeAgents(args['remove-agents'] === true ? [] : String(args['remove-agents']));
      // T-016：主导模型（LEAD）由开发者选择，必须是项目模型成员之一
      const st0 = core.buildState();
      const curP = st0.projects.find((p) => p.id === String(args.id)) || null;
      let explicitLead = false;
      if (args.lead !== undefined && args.lead !== true) {
        const lead = String(args.lead).trim();
        if (!/^[A-Za-z0-9_-]{1,32}$/.test(lead)) fail('主导模型标识非法（字母/数字/下划线/短横线）');
        evt.lead = lead;
        explicitLead = true;
      } else {
        evt.lead = curP && curP.lead ? curP.lead : core.DEFAULT_PROJECT_LEAD;
      }
      // 计算最终成员列表：确保主导模型在成员中（仅显式 --lead 指定了不在列表里的主导模型时自动加入）
      let nextAgents = curP ? [...(curP.agents || [])] : [...core.DEFAULT_ROSTER_AGENTS];
      if (evt.agents) nextAgents = [...evt.agents];
      if (evt.add_agents) nextAgents = core.normalizeAgents([...nextAgents, ...evt.add_agents]);
      if (evt.remove_agents) nextAgents = nextAgents.filter((a) => !evt.remove_agents.includes(a));
      if (!nextAgents.length) fail('项目至少需要一个模型成员');
      if (explicitLead && !nextAgents.includes(evt.lead)) {
        nextAgents = core.normalizeAgents([...nextAgents, evt.lead]);
        evt.agents = nextAgents;
      }
      if (evt.lead && !nextAgents.includes(evt.lead)) {
        evt.lead = nextAgents.includes(core.DEFAULT_PROJECT_LEAD) ? core.DEFAULT_PROJECT_LEAD : nextAgents[0];
      }
      core.appendEvent(evt);
      refresh();
      const leadInfo = evt.lead ? ` | 主导模型: ${evt.lead}` : '';
      console.log(`[bus] project ${op}: ${args.id}${evt.title ? ' · ' + evt.title : ''}${leadInfo}`);
    } else if (op === 'list') {
      const st = core.buildState();
      if (!st.projects.length) console.log('[bus] 暂无项目（project create --id P-1 --title "..." --desc "..." [--agents "gemini,doubao,chatgpt,deepseek"]）');
      for (const p of st.projects) {
        console.log(`${p.id} [${p.status}] ${p.title || ''} | ${p.done_count}/${p.task_count} 完成（${p.progress}%）${p.active_count ? ' 进行中' + p.active_count : ''}${p.staged_count ? ' 暂存' + p.staged_count : ''}${p.paused ? ' ⏸派发暂停' : ''} | 主导模型: ${p.lead || '—'} | 模型: ${(p.agents || []).join(', ') || '—'} | ${p.desc || ''}`);
      }
    } else {
      fail(`未知 project 子命令: ${op}（可用: create | update | list）`);
    }
    break;
  }

  case 'save': {
    // 开发者「保存任务」：写快照 + 暂停自动派发 + 广播【保存进度】；随后由 save-review / 看板自动审查全部模型是否已保存并停止
    const by = args.by && args.by !== true ? String(args.by) : 'developer';
    const note = args.note && args.note !== true ? String(args.note) : '';
    const project = args.project && args.project !== true ? String(args.project) : '';
    const r = core.saveProgress({ by, note, project });
    refresh();
    console.log(`[bus] 💾 任务已保存: ${r.id}${project ? '（项目 ' + project + '）' : ''} -> ${r.file}`);
    console.log(`[bus] 自动派发已暂停；已广播【保存进度】给所有模型（未完成任务：${r.pending.length ? r.pending.join(', ') : '无'}；暂存：${r.staged.length ? r.staged.join(', ') : '无'}）`);
    console.log(`[bus] 保存任务审查：node collab-kit\\bus.mjs save-review${project ? ' --project ' + project : ''}（等待所有模型确认保存并停止后自动给出「保存成功」）`);
    break;
  }

  case 'save-review': {
    // T-015：保存任务审查 —— 检查是否所有模型都已成功保存并停止运作；全部通过则记录 save_verified（看板弹「保存成功」）
    const project = args.project && args.project !== true ? String(args.project) : '';
    const r = args.check ? core.checkSaveReview(project) : project ? (core.buildState().save_review_by_project[project] || null) : core.buildState().save_review;
    if (!r) {
      console.log(`[bus] 保存审查${project ? '（项目 ' + project + '）' : ''}：尚无保存点（先执行 bus.mjs save${project ? ' --project ' + project : ''}）`);
      break;
    }
    if (r.error && !r.agents) {
      console.log(`[bus] 保存审查：${r.error}`);
      break;
    }
    console.log(`=== 保存任务审查${project ? ' · 项目 ' + project : ''} · ${r.save_id} @ ${r.saved_at} ===`);
    let conclusion;
    if (r.verified) conclusion = r.overridden ? `⚠️ 已人工核查放行（含 ${r.abnormal_count} 个异常模型：${(r.abnormal_agents || []).join(', ')}；非完整保存成功）` : '✅ 保存成功（所有模型均已保存并停止运作）';
    else if (r.abnormal_count > 0) conclusion = `⚠️ 保存存在异常：${r.abnormal_count} 个模型未确认保存（${(r.abnormal_agents || []).join(', ')}）；主导核查后用 save-ack 放行，或重新保存`;
    else if (r.all_ok) conclusion = '全部已确认，等待出具保存成功结论';
    else conclusion = '⏳ 等待以下模型：' + r.pending.join(', ');
    console.log(`模型 ${r.ok_count}/${r.total} 已确认 ｜ 已确认保存 ${r.saved_count} ｜ 已停止运作 ${r.stopped_count} ｜ 异常 ${r.abnormal_count || 0} ｜ 结论：${conclusion}`);
    for (const a of r.agents || []) {
      const icon = a.status === 'ok' ? '✅' : a.status === 'stopped' ? '⚪' : a.status === 'abnormal' ? '⚠️' : '⏳';
      console.log(`  ${icon} ${a.agent}: ${a.label}（心跳 ${a.heartbeat_state}${a.updated_at ? ' @ ' + core.fmtClock(a.updated_at) : ''}）`);
    }
    if (args.check && r.all_ok && !r.verified && !r.abnormal_count) console.log('[bus] 已记录 save_verified：看板将显示醒目的「保存成功」提示');
    refresh();
    break;
  }

  case 'save-ack': {
    // T-024：保存审查出现异常结束模型时，开发者/主导人工核查后放行（橙色告警归档，不显示绿色保存成功）
    const project = args.project && args.project !== true ? String(args.project) : '';
    const by = args.by && args.by !== true ? String(args.by) : 'developer';
    const note = args.note && args.note !== true ? String(args.note) : '人工核查异常模型保存点后放行';
    const r = core.ackSaveAbnormal({ project, by, note });
    refresh();
    console.log(`[bus] ⚠️ 已核查放行（${project || '全局'}）：${r.save_id}；异常模型 ${r.abnormal_count}（${(r.abnormal_agents || []).join(', ')}）；界面保持橙色异常告警，不显示绿色保存成功`);
    break;
  }

  case 'summon': {
    // T-026：主动召唤其他模型（具体模型 / offline / all）
    const by = args.from && args.from !== true ? String(args.from) : 'developer';
    const project = args.project && args.project !== true ? String(args.project) : '';
    const to = args.to !== undefined ? args.to : args.agents;
    const reason = args.reason && args.reason !== true ? String(args.reason) : '';
    const spawnWatch = !args['no-watch'];
    const r = core.summonAgents({ project, agents: to, by, reason, spawnWatch, via: 'cli' });
    refresh();
    if (!r.agents.length) {
      console.log(`[bus] 📣 主动召唤${project ? '（项目 ' + project + '）' : ''}：没有符合条件的模型需要召唤（目标可能都在线）`);
      break;
    }
    console.log(`[bus] 📣 已主动召唤 ${r.agents.length} 个模型${project ? '（项目 ' + project + '）' : ''}：${r.agents.join(', ')}`);
    for (const x of r.results) {
      const state = x.was_online ? '在线（已写入召唤消息，其监听会立刻被唤醒）' : x.watcher_spawned ? `离线 → 已写入专属召唤消息(kind=summon) + 已拉起本地监听 watch.mjs pid=${x.watcher_pid}（等待该模型对话接管）` : `离线 → 已写入专属召唤消息(kind=summon)${x.watcher_error ? '（拉起监听失败：' + x.watcher_error + '）' : '（未拉起监听：--no-watch）'}`;
      console.log(`  - ${x.agent}（${x.role === 'lead' ? '👑 主导模型' : '辅助模型'}）：${state}`);
    }
    console.log('[bus] 若对方对话已关闭：把下面对应模型的【召唤令】整段复制到该平台对话即可立即回到协作：');
    for (const x of r.results) {
      console.log(`\n----- 召唤令 · ${x.agent} -----\n${x.prompt}\n----- END 召唤令 · ${x.agent} -----`);
    }
    break;
  }

  case 'restore': {
    // 开发者「一键恢复任务」：恢复自动派发 + 广播【恢复任务】 + 自动唤起本地端 watcher
    const by = args.by && args.by !== true ? String(args.by) : 'developer';
    const saveId = args.save && args.save !== true ? String(args.save) : '';
    const proj = args.project && args.project !== true ? String(args.project) : '';
    let wake;
    if (args.wake !== undefined) {
      wake = args.wake === true || /^(none|0|-)$/i.test(String(args.wake)) ? [] : splitList(args.wake) || [];
    } else {
      wake = core.readWakeTargets(proj);
    }
    const r = core.restoreSession({ by, saveId, project: proj });
    refresh();
    console.log(`[bus] ▶ 已一键恢复任务${proj ? '（项目 ' + proj + '）' : ''}（保存点 ${r.save_id || '—'}）；自动派发已恢复；已广播【恢复任务】给所有模型`);
    console.log(`[bus] 未完成任务: ${r.pending.length ? r.pending.join(', ') : '无'}${r.staged.length ? ' | 暂存未发布: ' + r.staged.join(', ') : ''}`);
    for (const d of r.dispatched) console.log(`[bus] 自动派发: ${d.id} -> ${d.owner}（已写入其收件箱 kind=assign，将唤醒其监听）`);
    for (const agent of wake) {
      try {
        const pid = core.spawnWatcher(agent, 1800, proj);
        console.log(`[bus] 已自动唤起监听: ${agent}${proj ? '@' + proj : ''}（watch.mjs pid=${pid}）`);
      } catch (err) {
        console.error(`[bus] 唤起 ${agent} 监听失败（忽略）: ${err.message}`);
      }
    }
    if (!wake.length) console.log(`[bus] 未配置自动唤起名单（${proj ? 'data/projects/' + proj + '/wake.json 或 ' : ''}bus/wake.json，或 --wake doubao,gemini）；请在浏览器里的模型平台粘贴【恢复任务】消息或让用户重新发起会话。`);
    break;
  }

  case 'assign': {
    const from = args.from;
    const to = args.to;
    const id = args.id;
    if (!from || from === true) fail('缺少 --from <LEAD>');
    if (!to || to === true) fail('缺少 --to <辅助模型>');
    if (!id || id === true) fail('缺少 --id <T-xxx>');
    if (!args.title || args.title === true) fail('缺少 --title "任务标题"');
    const st = core.buildState();
    const asProj = args.project !== undefined && args.project !== true ? String(args.project) : '';
    const cur = (asProj ? st.tasks.find((t) => t.id === id && (t.project || '') === asProj) : null) || st.tasks.find((t) => t.id === id);
    const stageFlag = !!args.stage;
    const keepStatus = cur && ['assigned', 'in_progress', 'review', 'done', 'blocked', 'staged'].includes(cur.status);
    const evt = {
      type: 'task',
      id,
      from,
      assigned_by: from,
      owner: to,
      title: args.title,
      desc: args.desc !== undefined && args.desc !== true ? args.desc : undefined,
      acceptance: args.acceptance !== undefined && args.acceptance !== true ? args.acceptance : undefined,
      inputs: splitList(args.inputs),
      files: splitList(args.files),
      priority: parsePriority(args.priority, 3),
      depends_on: args['depends-on'] !== undefined && args['depends-on'] !== true ? splitList(args['depends-on']) : undefined,
      project: asProj || (cur && cur.project ? String(cur.project) : undefined),
      status: keepStatus ? undefined : stageFlag ? 'staged' : 'queued',
      progress: keepStatus ? undefined : 0,
      note: keepStatus ? undefined : stageFlag ? '📦 开发者暂存待发布（release --id/--all 或看板「📦 发布暂存任务」）' : '排队中，等待自动派发',
    };
    core.appendEvent(evt);
    const dispatched = core.autoDispatch();
    refresh();
    console.log(`[bus] assign: ${id} -> ${to}${keepStatus ? `（保留现状态 ${cur.status}，仅更新派发信息）` : stageFlag ? '（📦 已暂存待发布，不自动派发）' : '（已入队）'}`);
    reportDispatch(dispatched);
    if (keepStatus && cur.status !== 'assigned' && cur.status !== 'in_progress') {
      console.log(`[bus] 提示: ${id} 当前状态为 ${cur.status}；如需重新派发请先 bus.mjs task --id ${id} --status todo`);
    }
    break;
  }

  case 'profile': {
    const op = args._[0] || 'list';
    if (op === 'init') {
      core.ensureRoster();
      console.log('[bus] roster 已初始化: roster/agents.json + roster/ROSTER.md');
    } else if (op === 'list') {
      console.log(core.renderRosterSummary());
    } else if (op === 'show') {
      if (!args.agent || args.agent === true) fail('缺少 --agent <name>');
      console.log(core.renderRosterModel(args.agent));
    } else if (op === 'set') {
      if (!args.agent || args.agent === true) fail('缺少 --agent <name>');
      const r = core.ensureRoster();
      const cur = r.models[args.agent] || { display_name: args.agent, strengths: [], best_for: [], avoid: [], notes: '' };
      const next = { ...cur };
      if (args.name && args.name !== true) next.display_name = args.name;
      if (args.strengths !== undefined) next.strengths = splitList(args.strengths) || [];
      if (args['best-for'] !== undefined) next.best_for = splitList(args['best-for']) || [];
      if (args.avoid !== undefined) next.avoid = splitList(args.avoid) || [];
      if (args.notes !== undefined && args.notes !== true) next.notes = String(args.notes);
      next.updated_by = args.by && args.by !== true ? args.by : next.updated_by && next.updated_by !== 'pending' ? next.updated_by : 'user';
      next.updated_at = core.nowIso();
      r.models[args.agent] = next;
      core.saveRoster(r);
      console.log(`[bus] profile saved: ${args.agent}（已同步 roster/agents.json 与 roster/ROSTER.md）`);
    } else if (op === 'match') {
      if (!args.need || args.need === true) fail('缺少 --need "需求描述"');
      console.log(core.matchRoster(String(args.need)));
    } else {
      fail(`未知 profile 子命令: ${op}（可用: init | list | show | set | match）`);
    }
    break;
  }

  case 'report': {
    const from = args.from && args.from !== true ? args.from : 'system';
    const text = textOf(args);
    core.appendEvent({ type: 'report', from, task: args.task && args.task !== true ? args.task : '', text, ...(args.project && args.project !== true ? { project: String(args.project) } : {}) });
    refresh();
    console.log(`[bus] report appended by ${from}`);
    break;
  }

  case 'lock': {
    const file = args.file;
    const owner = args.owner;
    if (!file || file === true) fail('缺少 --file <路径>');
    if (!owner || owner === true) fail('缺少 --owner <agent>');
    const ttl = Number(args.ttl) || 300;
    const st = core.buildState();
    const cur = st.locks.find((l) => l.file === file);
    if (cur && cur.owner !== owner && !args.force) {
      console.error(`[bus] 锁冲突: "${file}" 已被 ${cur.owner} 持有（任务 ${cur.task || '—'}，剩余约 ${Math.max(0, Math.round((cur.expires_ms - Date.now()) / 1000))}s）。先协商，或用 --force 强制接管。`);
      process.exit(3);
    }
    const t = args.task && args.task !== true ? st.tasks.find((x) => x.id === String(args.task)) : null;
    const lockProj = args.project && args.project !== true ? String(args.project) : t && t.project ? String(t.project) : '';
    core.appendEvent({ type: 'lock', file, owner, from: owner, task: args.task && args.task !== true ? args.task : '', ttl_sec: ttl, ...(lockProj ? { project: lockProj } : {}) });
    refresh();
    console.log(`[bus] locked: ${file} by ${owner} (ttl=${ttl}s)`);
    break;
  }

  case 'unlock': {
    const file = args.file;
    const owner = args.owner;
    if (!file || file === true) fail('缺少 --file <路径>');
    if (!owner || owner === true) fail('缺少 --owner <agent>');
    const t = args.task && args.task !== true ? core.buildState().tasks.find((x) => x.id === String(args.task)) : null;
    const lockProj = args.project && args.project !== true ? String(args.project) : t && t.project ? String(t.project) : '';
    core.appendEvent({ type: 'unlock', file, owner, from: owner, ...(lockProj ? { project: lockProj } : {}) });
    refresh();
    console.log(`[bus] unlocked: ${file} by ${owner}`);
    break;
  }

  case 'inbox': {
    const agent = args.agent;
    if (!agent || agent === true) fail('缺少 --agent <name>');
    // T-014：inbox 可按项目隔离（只收当前项目的消息；不同项目互不相通）
    const proj = args.project && args.project !== true ? String(args.project) : '';
    const since = args.since !== undefined && args.since !== true ? Number(args.since) : core.getCursor(agent, proj);
    // T-015：带 --project 只读取 data/projects/<项目>/events.jsonl；不带为旧版全局日志
    const events = proj ? core.readEvents(proj) : core.readEvents();
    const taskProjectOf = new Map();
    for (const e of events) if (e.type === 'task' && e.project) taskProjectOf.set(e.id, String(e.project));
    const incoming = events.filter((e) => {
      if (e.type !== 'message' || !(e.seq > since) || !(e.to === agent || e.to === 'all') || e.from === agent) return false;
      if (!proj) return true;
      // 指定项目时：只收本项目消息（显式 project 或所挂任务属于本项目）；发给本人的未归属全局消息也忽略
      return core.messageBelongsToProject(e, proj, taskProjectOf);
    });
    const scopeLabel = proj ? ` · 项目 ${proj}` : '';
    if (!incoming.length) {
      console.log(`[bus] ${agent} 无新消息${scopeLabel}（游标 seq=${since}，日志共 ${events.length} 条事件）`);
    } else {
      console.log(`=== COLLAB INBOX · ${agent}${scopeLabel} · ${core.nowIso()} · ${incoming.length} new ===`);
      for (const e of incoming) console.log(core.formatInboxMessage(e));
      console.log('=== END INBOX ===');
    }
    if (!args['no-advance'] && events.length) core.setCursor(agent, events[events.length - 1].seq, proj);
    break;
  }

  case 'tail': {
    const n = Number(args.lines) || 15;
    const proj = args.project && args.project !== true ? String(args.project) : '';
    const events = proj ? core.readEvents(proj) : core.readEventsAllFlat();
    for (const e of events.slice(-n)) console.log(proj ? `[${proj}] ${core.summarizeEvent(e)}` : core.summarizeEvent(e));
    break;
  }

  case 'state': {
    const st = core.buildState();
    console.log(`=== COLLAB STATE · ${st.generated_at} · events=${st.event_count} ===`);
    console.log('agents:');
    const printAgents = (label, obj) => {
      const names = Object.keys(obj || {});
      console.log(label);
      if (!names.length) console.log('  (无心跳)');
      for (const n of names) {
        const a = obj[n];
        console.log(`  ${n}: ${a.online ? a.display_state || a.state : 'offline(' + a.state + ')'} | ${a.work_desc || a.activity || '—'} | ${core.ago(a.updated_ms)}`);
      }
    };
    if (st.projects && st.projects.length) {
      for (const p of st.projects) printAgents(`  [项目 ${p.id}] 模型对话心跳:`, st.agents_by_project && st.agents_by_project[p.id]);
    } else {
      printAgents('agents:', st.agents);
    }
    if (st.controls && st.controls.dispatch_paused) {
      console.log(`controls: ⏸ 自动派发已暂停（by ${st.controls.dispatch_paused_by || '—'}${st.controls.dispatch_paused_reason ? '：' + st.controls.dispatch_paused_reason : ''}）`);
    }
    if (st.warnings && st.warnings.length) {
      for (const w of st.warnings) {
        console.log(`⚠ 警示${w.project ? '（项目 ' + w.project + '）' : ''}: ${w.agent} 已停止工作：${w.reason}${w.pending_tasks && w.pending_tasks.length ? '（未完成任务：' + w.pending_tasks.join(', ') + '）' : ''}`);
      }
    }
    console.log('tasks:');
    for (const t of st.tasks) {
      const s = core.TASK_STATUS[t.status] || core.TASK_STATUS.todo;
      console.log(`  ${t.id} [${t.status} ${t.progress}%] ${t.owner || '—'} | ${t.title}${t.note ? ' | ' + t.note : ''}`);
    }
    console.log('locks:');
    for (const l of st.locks) console.log(`  ${l.file} <- ${l.owner} (${l.task || '—'})`);
    const queued = st.tasks.filter((t) => t.status === 'queued');
    console.log(`queue: ${queued.length} 条排队中${queued.length ? ' → ' + queued.map((t) => `${t.id}(${t.owner},P${t.priority || 3})`).join(', ') : ''}`);
    if (st.projects && st.projects.length) {
      console.log('projects:');
      for (const p of st.projects) {
        console.log(`  ${p.id} [${p.status}] ${p.title || ''} | ${p.done_count}/${p.task_count} 完成（${p.progress}%）${p.active_count ? ' 进行中' + p.active_count : ''}${p.staged_count ? ' 暂存' + p.staged_count : ''}`);
      }
    }
    const stagedTasks = st.tasks.filter((t) => t.status === 'staged');
    if (stagedTasks.length) console.log(`staged: ${stagedTasks.length} 条暂存待发布 → ${stagedTasks.map((t) => t.id).join(', ')}（bus.mjs release --all）`);
    if (st.latest_save) console.log(`save: ${st.latest_save.id} @ ${st.latest_save.saved_at} | 未完成: ${(st.latest_save.pending || []).join(', ') || '无'} | 暂存: ${(st.latest_save.staged || []).join(', ') || '无'}`);
    for (const p of st.projects || []) {
      const ls = st.latest_saves && st.latest_saves[p.id];
      const rv = st.save_review_by_project && st.save_review_by_project[p.id];
      if (ls) console.log(`save[${p.id}]: ${ls.id} @ ${ls.saved_at} | 保存任务审查: ${rv ? (rv.verified ? '✅ 保存成功' : rv.all_ok ? '全部已确认' : '等待 ' + rv.pending.join(', ')) : '—'}`);
    }
    const rmodels = st.roster && st.roster.models ? Object.entries(st.roster.models) : [];
    const filled = rmodels.filter(([, m]) => core.rosterFilled(m)).length;
    console.log(`roster: ${filled}/${rmodels.length} 个模型画像已填写（bus.mjs profile list 查看）`);
    console.log('latest reports:');
    for (const r of st.reports.slice(-3)) console.log(`  [${core.fmtClock(r.ts)}] ${r.from}: ${String(r.text).replace(/\r?\n/g, ' / ')}`);
    break;
  }

  case 'heartbeat': {
    const agent = args.agent;
    if (!agent || agent === true) fail('缺少 --agent <name>');
    const proj = args.project && args.project !== true ? String(args.project) : '';
    core.writeHeartbeat(agent, args.state && args.state !== true ? args.state : 'idle', args.activity && args.activity !== true ? args.activity : '', undefined, proj);
    console.log(`[bus] heartbeat: ${agent} -> ${args.state || 'idle'}${proj ? '（项目 ' + proj + '）' : ''}`);
    break;
  }

  case 'rework': {
    if (!args.id || args.id === true) fail('缺少 --id <T-xxx>');
    const by = args.by && args.by !== true ? String(args.by) : 'lead';
    const reason = args.reason && args.reason !== true ? String(args.reason) : '未通过验收，请按意见改进后重新交付';
    const stR = core.buildState();
    const projR = args.project && args.project !== true ? String(args.project) : '';
    const cur = (projR ? stR.tasks.find((t) => t.id === args.id && (t.project || '') === projR) : null) || stR.tasks.find((t) => t.id === args.id);
    if (!cur) fail(`任务不存在: ${args.id}`);
    const nextCount = (Number(cur.rework_count) || 0) + 1;
    const pid = cur.project ? String(cur.project) : projR;
    core.appendEvent({
      type: 'task', id: cur.id, from: by, owner: cur.owner, status: 'queued', progress: 0,
      rework_count: nextCount, note: `♻️ 打回返工（第 ${nextCount} 次）：${reason}`,
      project: pid || undefined,
    });
    if (cur.owner) {
      core.appendEvent({
        type: 'message', from: by, to: cur.owner, kind: 'review', task: cur.id,
        text: `【打回返工 · ${cur.id}】${reason}（请改进后重新 task --status review 并 report）`,
        needs_reply: true, project: pid || undefined,
      });
    }
    const dispatched = core.autoDispatch();
    refresh();
    console.log(`[bus] rework: ${cur.id} 打回第 ${nextCount} 次 -> ${cur.owner || '—'}（${reason}）`);
    reportDispatch(dispatched);
    break;
  }

  case 'memory': {
    const op = args._[0] || 'list';
    const pid = args.project && args.project !== true ? String(args.project) : '';
    if (!pid) fail('缺少 --project <P-x>');
    if (op === 'add') {
      if (!args.text || args.text === true) fail('缺少 --text "要记住的内容"');
      const m = core.addMemory({
        project: pid,
        from: args.from && args.from !== true ? String(args.from) : 'system',
        tag: args.tag && args.tag !== true ? String(args.tag) : 'note',
        text: String(args.text),
      });
      console.log(`[memory] 已写入项目 ${pid} 共享记忆: ${m.id}〔${m.tag}〕（${core.memoryFile(pid)}）`);
    } else if (op === 'list' || op === 'search') {
      let rows = core.readMemories(pid);
      if (op === 'search') {
        const q = args.query && args.query !== true ? String(args.query).toLowerCase() : '';
        if (!q) fail('缺少 --query "关键词"');
        rows = rows.filter((m) => `${m.text} ${m.tag} ${m.from}`.toLowerCase().includes(q));
      }
      const n = Number(args.lines) || 20;
      console.log(`=== 项目 ${pid} 共享记忆（${rows.length} 条）===`);
      for (const m of rows.slice(-n)) console.log(`[${m.ts}] ${m.from}〔${m.tag}〕: ${m.text}`);
      if (!rows.length) console.log('（暂无；bus.mjs memory add --project ' + pid + ' --from <你> --text "..."）');
    } else {
      fail('memory 支持: add | list | search');
    }
    break;
  }

  case 'context': {
    const pid = args.project && args.project !== true ? String(args.project) : '';
    if (args.json) {
      const d = collectContext(pid);
      console.log(JSON.stringify({
        project: pid, project_meta: d.p, tasks: d.tasks, agents: d.agents,
        locks: d.locks, memories: d.memories, reports: d.reports.slice(-5),
        latest_save: d.latestSave, recent_events: d.events.slice(-10),
      }, null, 2));
    } else {
      const md = renderContextMarkdown(pid);
      if (args.out && args.out !== true) {
        fs.writeFileSync(path.resolve(String(args.out)), md, 'utf8');
        console.log(`[context] 已写入 ${path.resolve(String(args.out))}`);
      } else {
        console.log(md);
      }
    }
    break;
  }

  case 'doctor': {
    const pid = args.project && args.project !== true ? String(args.project) : '';
    runDoctor(pid);
    break;
  }

  default:
    console.log(`collab-kit 实时总线 CLI（零依赖）
用法: node bus.mjs <command> [options]
数据隔离: 每个项目（P-x）一个独立数据文件夹 data/projects/<项目>/（events.jsonl / project.json / heartbeat / cursors / saves）；
          带 --project 的命令只读写该项目自己的文件夹，不同项目互不相通；不带 --project 为旧版全局数据（兼容）。

命令:
  send    --from <a> --to <b|all|user> [--kind message|question|handoff|proposal|review|blocker|decision] [--task T-xxx] [--project P-1] [--text "..."] [--needs-reply]
  say     --from <a> [--project P-1] --text "..."   广播给项目内所有人
  task    --id T-xxx [--title ".."] [--owner <a>] [--status todo|queued|assigned|in_progress|review|rework|done|blocked|cancelled] [--progress 0-100] [--note ".."] [--evidence "验收证据/测试结果/改动文件"] [--depends-on "T-001,T-002"] [--project P-1]
          负责人自己置 in_progress/blocked/review 时自动写本项目心跳「正在工作：T-xxx · 任务名（进度%）」
  rework  --id T-xxx --reason "改进意见" [--by <LEAD>] [--project P-1]   主导打回返工：记录返工次数、通知负责人、任务重新入队并自动派发
  terminate --id T-xxx [--by developer] [--reason ".."] [--project P-1]   开发者终止任务（状态 -> cancelled ⛔；自动派发下一条）
  reopen    --id T-xxx [--by developer] [--note ".."] [--project P-1]     重新打开已终止任务（-> todo）
  pause     [--by developer] [--reason ".."] [--project P-1]  暂停自动派发（带 --project 只暂停该项目）
  resume    [--by developer] [--reason ".."] [--project P-1]  恢复自动派发并立即尝试派发队列（带 --project 只恢复该项目）
  alert     --agent <模型> --project P-1 --reason "停止工作原因" [--by <LEAD>]     发布项目看板警示「某模型已停止工作 + 原因」
  resolve-alert --agent <模型> [--project P-1] [--by <LEAD>]              清除该项目该模型的警示
  takeover  --from <LEAD> --agent <离线模型> [--to <接管者>] [--project P-1]  主导模型直接接管离线模型名下未终结任务并重新发布
  release   --id T-xxx | --all [--project P-1] [--by developer]           发布暂存任务（staged -> queued，并立即尝试自动派发）
  project   create --id P-1 --title "项目名" [--desc ".."] [--agents "gemini,doubao,chatgpt,deepseek"] [--lead doubao] | update --id P-1 [--title ..] [--desc ..] [--status active|done|archived] [--lead doubao] [--agents ".." | --add-agents ".." | --remove-agents ".."] | list
                                                          项目与其独立的模型成员列表；数据独立存放在 data/projects/P-1/；任务用 assign/task --project P-1 归属
  save      [--by developer] [--note ".."] [--project P-1]                保存任务：写本项目快照 data/projects/P-1/saves/ + 暂停该项目自动派发 + 广播【保存进度】让所有模型保存收尾
  save-review [--project P-1] [--check]                                   保存任务审查：检查是否所有模型都已成功保存并停止运作；全部通过（--check 或 Hub 自动）→ 记录「保存成功」
  save-ack  [--project P-1] [--by developer] [--note "核查说明"]          保存任务存在异常结束模型时：人工核查其保存点后放行（橙色异常告警归档，不弹绿色保存成功）
  restore   [--by developer] [--wake doubao,gemini | --wake none] [--save <id>] [--project P-1]  一键恢复任务：恢复该项目自动派发 + 广播【恢复任务】+ 自动唤起该项目的 watcher
  summon    --to <deepseek[,gemini]|offline|all> [--from developer|<LEAD>] [--reason ".."] [--no-watch] [--project P-1]  主动召唤其他模型：写入专属 kind=summon 消息（唤醒其监听）+ 离线模型自动拉起本地 watcher + 打印可复制到平台对话的【召唤令】
  assign  --from <LEAD> --to <辅助模型> --id T-xxx --title ".." [--desc "目标"] [--acceptance "验收标准"] [--inputs "a,b"] [--files "x,y"] [--priority P0|P1|P2|P3|high|normal|low|1-5] [--depends-on "T-001,T-002"] [--project P-1] [--stage]
          主导模型派发任务：入队（status=queued），辅助模型空闲时自动派发到其收件箱并唤醒（status=assigned）；加 --stage 则仅暂存（staged）不自动派发；
          P0=1（最高）… P3=4（默认 normal=3）；--depends-on 指定的前置任务全部 done 后才会被自动派发
  memory  add --project P-1 --from <a> [--tag decision|pitfall|note] --text ".." | list --project P-1 [--lines 20] | search --project P-1 --query ".."
          项目共享记忆（追加写入 data/projects/P-1/memory.jsonl，自动汇总进 context 上下文包）
  context [--project P-1] [--json] [--out <文件>]   生成项目共享上下文包（概况/在线状态/未完成任务/汇报/关键消息/共享记忆/锁/保存点/最近事件），供辅助模型秒级接手
  doctor  [--project P-1]                         自检：Node 版本/原子写/看板 Hub/主导监控守护/项目数据目录/事件日志/主导与成员/在线模型/离线警示/遗留锁/依赖阻塞/保存审查
  profile init | list | show --agent <a> | set --agent <a> [--name ..] [--strengths "a,b"] [--best-for "c,d"] [--avoid "e"] [--notes ".."] [--by user] | match --need "需求"
          模型优势画像（用户维护，供 LEAD 派活前 profile list / match 调用）
  report  --from <a> [--task T-xxx] [--project P-1] --text ".."  面向用户的阶段汇报（写入 LIVE_REPORT / 实时看板）
  lock    --file <path> --owner <a> [--task T-xxx] [--project P-1] [--ttl 300] [--force]
  unlock  --file <path> --owner <a> [--task T-xxx] [--project P-1]
  inbox   --agent <a> [--project P-1] [--since N] [--no-advance]  查看发给我的新消息并推进游标（带 --project 只读该项目数据文件夹）
  tail    [--project P-1] [--lines 15]                最近事件（不带 --project 为所有项目合并只读展示）
  state                                           状态摘要
  heartbeat --agent <a> [--project P-1] [--state watching|working|idle] [--activity ".."]`);
    process.exit(cmd ? 2 : 0);
}