// collab-kit/lead-monitor.mjs
// 主导模型常驻监控守护进程（T-020 / v1.9.2）：
//   - 持续为指定主导模型刷新心跳（online 永远保持在线），并在看板 activity 里实时展示每个辅助模型的状态/正在做的任务；
//   - 不给 --project 时自动监控「lead === 该 agent」的全部项目；给 --project 时只监控指定项目；
//   - 周期读取项目状态：辅助模型掉线/心跳超时时自动写入看板警示（control alert），恢复上线时自动解除该警示；
//   - 状态变化写入 bus/lead-monitor.log；零依赖，不推进游标、不替主导回复消息。
// 用法: node collab-kit/lead-monitor.mjs --agent doubao [--project P-1] [--interval 4000]
import fs from 'node:fs';
import path from 'node:path';
import * as core from './lib/bus-core.mjs';

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const v = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
      out[k] = v;
    }
  }
  return out;
}
const args = parseArgs(process.argv.slice(2));
const agent = args.agent && args.agent !== true ? String(args.agent) : 'doubao';
const fixedProject = args.project && args.project !== true ? String(args.project) : '';
const intervalMs = Math.max(500, Number(args.interval) || 4000);
const logFile = path.join(core.BUS_DIR, 'lead-monitor.log');
const pidFile = path.join(core.BUS_DIR, 'lead-monitor.json');

function log(line) {
  try {
    fs.mkdirSync(path.dirname(logFile), { recursive: true });
    fs.appendFileSync(logFile, `[${core.nowIso()}] ${line}\n`, 'utf8');
  } catch {
    /* ignore log write errors */
  }
}

const lastSignature = {};
const onlineState = {}; // `${project}::${peer}` -> { online, activity }
let ticks = 0;

function shortReason(raw) {
  let s = String(raw || '').replace(/\s+/g, ' ').replace(/（/g, '[').replace(/）/g, ']').trim();
  if (s.length > 44) s = s.slice(0, 44) + '…';
  return s;
}

function monitorProject(st, proj) {
  const pid = proj.id;
  const lead = proj.lead || '';
  const peers = (proj.agents || []).filter((n) => n !== agent);
  const tasks = (st.tasks || []).filter((t) => t.project === pid);
  const agents = (st.agents_by_project && st.agents_by_project[pid]) || {};
  const warnings = (st.warnings_by_project && st.warnings_by_project[pid]) || [];
  const parts = [];
  for (const n of peers) {
    const a = agents[n] || {};
    const running = tasks.find((t) => t.owner === n && ['in_progress', 'assigned', 'blocked', 'review'].includes(t.status));
    const pending = tasks.find((t) => t.owner === n && t.status === 'queued');
    const key = `${pid}::${n}`;
    const prev = onlineState[key];
    if (a.online) {
      let act;
      if (a.state === 'working') {
        const t = running || pending;
        act = `${n} 正在工作${t ? ` ${t.id}(${t.progress ?? 0}%)` : ''}`;
      } else {
        act = `${n} 在线待命`;
      }
      parts.push(act);
      // 从离线恢复上线：自动解除此前由守护进程/主导发布的停止工作警示
      if (prev && prev.online === false) {
        try {
          core.appendEvent({ type: 'control', action: 'resolve_alert', agent: n, by: agent, from: agent, project: pid });
        } catch { /* ignore */ }
        log(`ONLINE ${n}（项目 ${pid}）→ 已自动解除离线警示`);
      }
    } else {
      const warn = warnings.find((w) => w.agent === n);
      const reason = shortReason(warn ? warn.reason : '无心跳记录');
      parts.push(`${n} 离线（${reason}）`);
      // 之前在线、现在心跳超时：自动发布警示（带最后活动与原因）
      if (prev && prev.online === true) {
        const lastAct = prev.activity ? `最后活动：${prev.activity}` : '心跳超时';
        try {
          core.appendEvent({
            type: 'control',
            action: 'alert',
            agent: n,
            reason: `主导监控发现 ${n} 已停止工作（${lastAct}；请重新挂起 watch 或由主导 takeover）`,
            by: agent,
            from: agent,
            project: pid,
          });
        } catch { /* ignore */ }
        log(`OFFLINE ${n}（项目 ${pid}）最后状态=${prev.activity || ''} → 已自动发布警示`);
      }
    }
    onlineState[key] = { online: !!a.online, activity: a.activity || '' };
  }
  const activity = `主导实时监控中：${parts.join('；') || '无其他模型'}`;
  // T-023：保存任务审查期间（保存点已写、尚未恢复会话/归档）暂停主导心跳刷新，
  // 否则守护每 4s 把主导写成 watching 在线，保存审查会永远卡在「等待主导停止」；
  // 开发者点「一键恢复」后 review.archived=true，守护自动恢复心跳。
  const review = (st.save_review_by_project && st.save_review_by_project[pid]) || null;
  const latest = (st.latest_saves && st.latest_saves[pid]) || null;
  const saveHold = !!(latest && latest.id && review && review.save_id === latest.id && !review.archived);
  const holdKey = `${pid}::__hold__`;
  if (saveHold) {
    if (!onlineState[holdKey]) {
      onlineState[holdKey] = true;
      log(`HOLD ${pid} 主导心跳刷新已暂停（保存任务审查中：${review.save_id}；恢复会话后自动继续）`);
    }
  } else {
    if (onlineState[holdKey]) {
      onlineState[holdKey] = false;
      log(`RESUME ${pid} 主导心跳刷新恢复（保存审查已归档/无待审保存）`);
    }
    // 主导自己若被指定为其他项目的 lead，则这里只为当前项目（lead === agent）刷新心跳
    if (lead === agent || fixedProject) {
      core.writeHeartbeat(agent, 'watching', activity, undefined, pid);
    }
    if (lastSignature[pid] !== activity) {
      if (ticks === 0) log(`START agent=${agent} project=${pid} lead=${lead} pid=${process.pid} interval=${intervalMs}ms | ${activity}`);
      else log(`CHANGE[${pid}] ${activity}`);
      lastSignature[pid] = activity;
    }
  }
}

function tick() {
  try {
    const st = core.buildState();
    let targets = (st.projects || []).filter((p) => p.id && p.status !== 'archived');
    if (fixedProject) targets = targets.filter((p) => p.id === fixedProject);
    else targets = targets.filter((p) => p.lead === agent);
    for (const proj of targets) {
      try {
        monitorProject(st, proj);
      } catch (err) {
        log(`WARN monitor ${proj.id} failed: ${err && err.message}`);
      }
    }
    ticks++;
  } catch (err) {
    if (ticks === 0 || String(err && err.message).match(/EPERM|EBUSY/)) log(`WARN tick failed: ${err && err.message}`);
  }
}

try {
  fs.mkdirSync(core.BUS_DIR, { recursive: true });
  fs.writeFileSync(pidFile, JSON.stringify({ agent, project: fixedProject || '*', pid: process.pid, intervalMs, started_at: core.nowIso() }, null, 2), 'utf8');
} catch { /* ignore */ }
tick();
setInterval(tick, intervalMs);