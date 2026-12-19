#!/usr/bin/env node
// collab-kit/watch.mjs — 阻塞式监听总线，收到发给自己的新消息即退出（用于"自动唤醒"）
// 用法: node watch.mjs --agent <name> [--project P-1] [--timeout 1800] [--interval 800] [--heartbeat 10] [--idle-audit 300]
// T-014/T-015：带 --project 时，心跳/游标/收件箱/审计都只在该项目的数据文件夹 data/projects/<pid>/ 内（同一平台可开多个对话分别服务不同项目，互不相通）
// 退出码: 0 = 有新消息（已打印全文）或等待超时；2 = 参数错误
//
// 工作原理：
//   - 阻塞轮询 bus/events.jsonl（默认 800ms），期间每 10s 写一次心跳（state=watching），面板显示"在线监听中"
//   - 一旦出现 to==me 或 to==all 且 from!=me 的新 message：推进游标、打印全部新消息、退出（退出即唤醒挂起它的 Agent 会话）
//   - --timeout 秒内无新消息：打印 WATCH_TIMEOUT 后退出，Agent 被唤醒后重新挂起即可

import * as core from './lib/bus-core.mjs';

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        args[key] = next;
        i++;
      } else args[key] = true;
    }
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
const agent = args.agent;
if (!agent || agent === true) {
  console.error('用法: node watch.mjs --agent <name> [--timeout 1800] [--interval 800]');
  process.exit(2);
}
const interval = Number(args.interval) || 800;
const heartbeatMs = (Number(args.heartbeat) || 10) * 1000;
const idleAuditMs = args['idle-audit'] !== undefined ? Number(args['idle-audit']) * 1000 : core.IDLE_AUDIT_MS;
const timeoutSec = args.timeout !== undefined ? Number(args.timeout) : 1800;
const project = args.project && args.project !== true ? String(args.project) : '';
// T-026：主动召唤拉起的 watcher 带固定活动文案（心跳写明「已被主动召唤，等待接管监听」）
const fixedActivity = args.activity && args.activity !== true ? String(args.activity) : '';
// T-026 修复：被动召唤监听（--passive）：只维持「已被主动召唤，等待接管」心跳，不读事件、不推进游标、不吞掉模型收件箱；
//   一旦检测到其他进程（真正的模型会话/自己的 watcher）写入心跳接管 → 立即安静退出，绝不覆盖其状态。
const passive = args.passive === true || args.passive === 'true';

if (passive) {
  core.ensureDirs(project);
  core.writeHeartbeat(agent, 'watching', fixedActivity || '已被主动召唤，等待接管监听', undefined, project);
  console.log(`[watch:${agent}${project ? '@' + project : ''}]（被动召唤监听）已上线等待接管：不读取/不消耗收件箱，timeout=${timeoutSec}s${fixedActivity ? '，' + fixedActivity : ''}`);
  const pStart = Date.now();
  let pLast = Date.now();
  while (true) {
    await new Promise((r) => setTimeout(r, Math.max(200, Math.min(interval, 1000))));
    const hbNow = core.readHeartbeats(project)[agent];
    if (hbNow && hbNow.pid && Number(hbNow.pid) !== process.pid) {
      console.log(`[watch:${agent}] 检测到其他进程 pid=${hbNow.pid} 已接管心跳 → 被动监听退出`);
      process.exit(0);
    }
    if (Date.now() - pLast >= heartbeatMs) {
      core.writeHeartbeat(agent, 'watching', fixedActivity || '已被主动召唤，等待接管监听', undefined, project);
      pLast = Date.now();
    }
    if (timeoutSec > 0 && Date.now() - pStart > timeoutSec * 1000) {
      const hbEnd = core.readHeartbeats(project)[agent];
      if (hbEnd && Number(hbEnd.pid) === process.pid) core.writeHeartbeat(agent, 'idle', '主动召唤等待接管超时（模型尚未接管）', undefined, project);
      console.log(`[watch:${agent}] 被动召唤监听超时（${timeoutSec}s 无模型接管）`);
      process.exit(0);
    }
  }
}

core.ensureDirs(project);

let cursor;
let initialized = false;
if (core.hasCursor(agent, project)) {
  cursor = core.getCursor(agent, project);
} else {
  const evs = core.readEvents(project);
  cursor = evs.length ? evs[evs.length - 1].seq : 0;
  core.setCursor(agent, cursor, project);
  initialized = true;
}

const started = Date.now();
let lastBeat = 0;
const who = project ? `${agent}@${project}` : agent;

function beat() {
  // T-011：working 心跳在保持期内不被 watch 覆盖（保留 state=working 与当前工作描述，仅续期心跳时间）
  const prev = core.readHeartbeats(project)[agent];
  const now = Date.now();
  if (prev && prev.state === 'working' && prev.working_since_ms && now - prev.working_since_ms < core.WORKING_HOLD_MS) {
    core.writeHeartbeat(agent, 'working', prev.activity || '', prev.working_since_ms, project);
  } else {
    core.writeHeartbeat(agent, 'watching', fixedActivity || (initialized ? '监听总线（首次运行，游标已初始化）' : '监听总线新消息'), undefined, project);
  }
  lastBeat = Date.now();
}

beat();
console.log(`[watch:${who}] 已挂起监听：cursor=${cursor}，interval=${interval}ms，timeout=${timeoutSec}s（0=永不超时）${project ? '，项目隔离=' + project + '（数据目录 data/projects/' + project + '/）' : ''}${fixedActivity ? '，' + fixedActivity : ''}`);

while (true) {
  const evs = core.readEvents(project);
  const fresh = evs.filter((e) => e.seq > cursor);
  if (fresh.length) {
    cursor = evs[evs.length - 1].seq;
    core.setCursor(agent, cursor, project);
    // T-014：带 project 时只收本项目消息（互不相通）
    const taskProjectOf = new Map();
    for (const ev of evs) if (ev.type === 'task' && ev.project) taskProjectOf.set(ev.id, String(ev.project));
    const incoming = fresh.filter((e) => {
      if (!(e.type === 'message' && (e.to === agent || e.to === 'all') && e.from !== agent)) return false;
      if (!project) return true;
      return core.messageBelongsToProject(e, project, taskProjectOf);
    });
    if (incoming.length) {
      core.writeHeartbeat(agent, 'working', `处理 ${incoming.length} 条新消息`, undefined, project);
      console.log(`\n=== COLLAB INBOX · ${who} · ${core.nowIso()} · ${incoming.length} new ===`);
      for (const e of incoming) console.log(core.formatInboxMessage(e));
      console.log('=== END INBOX ===');
      if (incoming.some((e) => e.kind === 'summon')) {
        console.log('【主动召唤提示】你被开发者/主导模型主动召唤回项目：请按【主动召唤】消息执行：inbox → context/规则 → heartbeat working → 接续任务 → 重新挂起 watch；完成后向召唤者汇报。');
      }
      if (incoming.some((e) => e.kind === 'save')) {
        console.log('【保存任务提示】请立即按【保存进度】消息保存进度：更新任务保存点 → 发「【进度保存】」report → 心跳置 idle「已保存进度，等待一键恢复」→ 结束本会话，不再挂 watch。随后系统会做保存任务审查，全部模型确认后显示「保存成功」。');
      } else if (incoming.some((e) => e.kind === 'audit')) {
        console.log('【完成度审查提示】请所有模型核查全部任务交付与测试：① 确认全部已完成 → 发 report（正文以「【完成度审查确认】」开头）并将心跳置 idle，终止工作（不再重启 watch）；② 发现仍有未完成项 → 用 bus.mjs task 把对应任务改回 in_progress 并继续处理。');
      } else {
        console.log(`下一步：处理以上消息 → 用 bus.mjs 回复/更新 task/report → 重新挂起监听：node collab-kit/watch.mjs --agent ${agent}${project ? ' --project ' + project : ''} --timeout ${timeoutSec}`);
      }
      process.exit(0);
    }
    // fresh 里只有 task/report/lock 等非发给我的事件：已推进游标，不唤醒
  }
  if (Date.now() - lastBeat >= heartbeatMs) {
    beat();
    if (idleAuditMs > 0) {
      try {
        core.maybeTriggerCompletionAudit(idleAuditMs, Date.now(), project);
      } catch {
        /* ignore */
      }
    }
  }
  if (timeoutSec > 0 && Date.now() - started > timeoutSec * 1000) {
    core.writeHeartbeat(agent, 'idle', '监听超时（期间无新消息）', undefined, project);
    console.log(`[watch:${who}] WATCH_TIMEOUT：${timeoutSec}s 内没有新消息。重新运行本命令即可继续监听。`);
    process.exit(0);
  }
  await new Promise((r) => setTimeout(r, interval));
}