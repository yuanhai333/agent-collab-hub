#!/usr/bin/env node
// collab-kit/hub.mjs — 本地实时看板服务（零依赖，仅监听 127.0.0.1）
// 用法: node hub.mjs [--port 47823]
// 端点:
//   GET  /                      实时看板页面（dashboard.html，1.5s 自动刷新）
//   GET  /api/state             全量状态 JSON（agents/tasks/reports/messages/locks/hub）
//   GET  /api/events?since=N    增量事件（给扩展/脚本用）
//   GET  /api/report            LIVE_REPORT.md 原文
//   POST /api/send              追加事件（JSON 体，type = message|task|report|lock|unlock）
//   POST /api/control           开发者控制（JSON 体，action = terminate_task|reopen_task|pause_dispatch|resume_dispatch|alert|resolve_alert|publish_staged|save_progress|restore_session|ack_save_abnormal|summon_agent|save_project；可带 project 作用于该项目）
//   POST /api/roster            浏览器内编辑并保存模型优势画像（JSON 体：{agent, display_name?, strengths?, best_for?, avoid?, notes?, by?}）
//   GET  /healthz               健康检查
// 副作用: 每 2s 刷新 reports/LIVE_REPORT.md 与 reports/state.json；启动后写 bus/hub.json（端口/pid）

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import * as core from './lib/bus-core.mjs';

function argOf(name, dflt) {
  const i = process.argv.indexOf(`--${name}`);
  if (i >= 0 && process.argv[i + 1]) return process.argv[i + 1];
  return dflt;
}

const HOST = '127.0.0.1';
const BASE_PORT = Number(argOf('port', process.env.COLLAB_HUB_PORT || 47823));
const MAX_PORT_TRY = 20;
let port = BASE_PORT;

function send(res, code, body, headers = {}) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body), 'utf8');
  res.writeHead(code, {
    'content-type': 'text/plain; charset=utf-8',
    'cache-control': 'no-store',
    'access-control-allow-origin': '*',
    ...headers,
  });
  res.end(buf);
}

function json(res, code, obj) {
  send(res, code, JSON.stringify(obj), { 'content-type': 'application/json; charset=utf-8' });
}

// T-010 (v1.4)：开发者控制动作 → 追加 control 事件（终止任务 / 重开任务 / 暂停·恢复自动派发 / 离线警示）
export function applyControl(data) {
  const action = String(data.action || '');
  const by = data.by && String(data.by) !== 'true' ? String(data.by) : 'developer';
  const reason = data.reason ? String(data.reason) : '';
  const base = { type: 'control', action, by, from: by };
  if (action === 'terminate_task') {
    if (!data.id) throw new Error('terminate_task 需要 id');
    const st = core.buildState();
    const cur = (data.project ? st.tasks.find((t) => t.id === String(data.id) && (t.project || '') === String(data.project)) : null) || st.tasks.find((t) => t.id === String(data.id));
    if (!cur) throw new Error(`任务不存在: ${data.id}`);
    const project = (cur && cur.project) || (data.project ? String(data.project) : '');
    core.appendEvent({ ...base, id: String(data.id), reason, ...(project ? { project } : {}) });
    const dispatched = core.autoDispatch();
    return { action, id: String(data.id), project, dispatched: dispatched.map((d) => `${d.id}->${d.owner}`) };
  }
  if (action === 'reopen_task') {
    if (!data.id) throw new Error('reopen_task 需要 id');
    const st = core.buildState();
    const cur = (data.project ? st.tasks.find((t) => t.id === String(data.id) && (t.project || '') === String(data.project)) : null) || st.tasks.find((t) => t.id === String(data.id));
    const project = (cur && cur.project) || (data.project ? String(data.project) : '');
    core.appendEvent({ type: 'task', id: String(data.id), from: by, status: 'todo', progress: 0, note: reason || '开发者重新打开任务', ...(project ? { project } : {}) });
    return { action, id: String(data.id), project };
  }
  if (action === 'pause_dispatch' || action === 'resume_dispatch') {
    const project = data.project ? String(data.project) : '';
    core.appendEvent({ ...base, ...(project ? { project } : {}), reason });
    const dispatched = action === 'resume_dispatch' ? core.autoDispatch() : [];
    return { action, project, dispatched: dispatched.map((d) => `${d.id}->${d.owner}`) };
  }
  // T-013 (v1.6) / T-015 (v1.8)：新建 / 编辑项目（含该项目独立的模型成员列表 agents），数据独立保存到 data/projects/<id>/
  if (action === 'save_project') {
    const id = String(data.project || data.id || '').trim();
    if (!/^[A-Za-z0-9_-]{1,24}$/.test(id)) throw new Error('项目编号只能是字母/数字/下划线/短横线（≤24 字符）');
    const st = core.buildState();
    const exists = st.projects.find((p) => p.id === id);
    if (data.create && exists) throw new Error(`项目已存在: ${id}`);
    if (!data.create && !exists) throw new Error(`项目不存在: ${id}`);
    const evt = { type: 'project', id, from: by };
    if (data.title !== undefined) {
      evt.title = String(data.title).trim();
      if (!evt.title) throw new Error('项目名称不能为空');
    } else if (data.create) {
      throw new Error('新建项目需要 title');
    }
    if (data.desc !== undefined) evt.desc = String(data.desc);
    if (data.status !== undefined) {
      const s = String(data.status);
      if (!['active', 'done', 'archived'].includes(s)) throw new Error('status 只能是 active|done|archived');
      evt.status = s;
    }
    if (data.agents !== undefined) evt.agents = core.normalizeAgents(data.agents);
    // T-016：主导模型由开发者在表单中选择（必须属于项目模型成员；显式指定时自动补入成员列表）
    let nextAgents = data.agents !== undefined ? core.normalizeAgents(data.agents) : exists ? [...exists.agents] : [...core.DEFAULT_ROSTER_AGENTS];
    let explicitLead = false;
    if (data.lead !== undefined && String(data.lead).trim()) {
      const lead = String(data.lead).trim();
      if (!/^[A-Za-z0-9_-]{1,32}$/.test(lead)) throw new Error('主导模型标识非法');
      evt.lead = lead;
      explicitLead = true;
    } else if (exists && exists.lead) {
      evt.lead = exists.lead;
    } else {
      evt.lead = nextAgents.includes(core.DEFAULT_PROJECT_LEAD) ? core.DEFAULT_PROJECT_LEAD : nextAgents[0] || '';
    }
    if (!nextAgents.length) throw new Error('项目至少需要一个模型成员');
    if (explicitLead && !nextAgents.includes(evt.lead)) {
      nextAgents.push(evt.lead);
      evt.agents = nextAgents;
    }
    if (evt.lead && !nextAgents.includes(evt.lead)) {
      evt.lead = nextAgents.includes(core.DEFAULT_PROJECT_LEAD) ? core.DEFAULT_PROJECT_LEAD : nextAgents[0] || '';
    }
    core.appendEvent(evt);
    return { action, project: id, created: !!data.create, lead: evt.lead, agents: nextAgents };
  }
  if (action === 'alert') {
    if (!data.agent || !reason) throw new Error('alert 需要 agent 与 reason');
    const project = data.project ? String(data.project) : '';
    core.appendEvent({ ...base, agent: String(data.agent), reason, ...(project ? { project } : {}) });
    return { action, agent: String(data.agent), project };
  }
  if (action === 'resolve_alert') {
    if (!data.agent) throw new Error('resolve_alert 需要 agent');
    const project = data.project ? String(data.project) : '';
    core.appendEvent({ ...base, agent: String(data.agent), ...(project ? { project } : {}) });
    return { action, agent: String(data.agent), project };
  }
  // T-011 (v1.5)：暂存任务一键发布 / 保存任务 / 一键恢复任务
  // T-013 (v1.6)：均支持带 project → 只作用于该项目
  if (action === 'publish_staged') {
    const project = data.project ? String(data.project) : '';
    const st = core.buildState();
    const staged = data.id
      ? st.tasks.filter((t) => t.status === 'staged' && t.id === String(data.id))
      : st.tasks.filter((t) => t.status === 'staged' && (!project || (t.project || '') === project));
    for (const t of staged) {
      core.appendEvent({ type: 'task', id: t.id, from: by, status: 'queued', progress: t.progress || 0, note: '开发者一键发布暂存任务（queued，等待自动派发）', ...(t.project ? { project: t.project } : {}) });
    }
    const projSet = new Set(staged.map((t) => t.project || ''));
    const relProj = project || (projSet.size === 1 ? [...projSet][0] : '');
    core.appendEvent({ ...base, action: 'publish_staged', ids: staged.map((t) => t.id), reason, ...(relProj ? { project: relProj } : {}) });
    const dispatched = core.autoDispatch();
    return { action, project, released: staged.map((t) => t.id), dispatched: dispatched.map((d) => `${d.id}->${d.owner}`) };
  }
  if (action === 'save_progress') {
    const note = data.note !== undefined ? String(data.note) : reason;
    const project = data.project ? String(data.project) : '';
    const r = core.saveProgress({ by, note, project });
    return { action, ...r };
  }
  // T-026：主动召唤其他模型（写入专属 kind=summon 消息 + 离线时自动拉起本地 watcher + 记录召唤状态 + 返回可复制召唤令）
  if (action === 'summon_agent') {
    const project = data.project ? String(data.project) : '';
    const agentsRaw = data.agents !== undefined ? data.agents : data.agent !== undefined ? data.agent : data.to;
    const reason = data.reason ? String(data.reason) : '';
    const spawnWatch = !(data.watch === false || data.watch === 'false' || data.watch === 0 || data.watch === '0');
    const r = core.summonAgents({ project, agents: agentsRaw, by: data.from || by, reason, spawnWatch, via: 'dashboard' });
    return { action, ...r };
  }
  // T-024：保存审查存在异常结束模型时，开发者人工核查后放行（不视为绿色保存成功）
  if (action === 'ack_save_abnormal') {
    const project = data.project ? String(data.project) : '';
    const note = data.note !== undefined ? String(data.note) : reason || '开发者核查异常模型保存点后放行';
    const r = core.ackSaveAbnormal({ project, by, note });
    return { action, ...r };
  }
  if (action === 'restore_session') {
    const saveId = data.save_id ? String(data.save_id) : '';
    const project = data.project ? String(data.project) : '';
    let wake;
    if (data.wake !== undefined) {
      wake = Array.isArray(data.wake)
        ? data.wake.map(String).filter(Boolean)
        : String(data.wake)
            .split(',')
            .map((s) => s.trim())
            .filter((s) => s && s !== 'none' && s !== '0');
    } else {
      wake = core.readWakeTargets(project);
    }
    const r = core.restoreSession({ by, saveId, project });
    const watchers = [];
    for (const agent of wake) {
      try {
        watchers.push({ agent, project, pid: core.spawnWatcher(agent, 1800, project) });
      } catch {
        /* ignore */
      }
    }
    return { action, ...r, wake, watchers };
  }
  // T-016（v1.9）：开发者「关闭协作体」——记录关闭事件后让 Hub 进程退出（看板显示"协作体已关闭"；数据已保存在磁盘）
  if (action === 'shutdown_hub') {
    const project = data.project ? String(data.project) : '';
    try {
      core.appendEvent({ type: 'control', action: 'hub_shutdown', by, from: by, ...(project ? { project } : {}) });
    } catch {
      /* ignore */
    }
    console.log(`[hub] 收到开发者关闭协作体指令（by ${by}${project ? '，项目 ' + project : ''}），Hub 即将退出（pid=${process.pid}）`);
    setTimeout(() => {
      try {
        process.exit(0);
      } catch {
        /* ignore */
      }
    }, 350);
    return { action, closing: true, pid: process.pid };
  }
  throw new Error(`未知 action: ${action}`);
}

function readJsonBody(req, res, onData) {
  let body = '';
  let tooBig = false;
  req.on('data', (c) => {
    body += c;
    if (body.length > 200_000) {
      tooBig = true;
      req.destroy();
    }
  });
  req.on('end', () => {
    if (tooBig) return json(res, 413, { ok: false, error: 'payload too large' });
    try {
      onData(JSON.parse(body || '{}'));
    } catch (err) {
      return json(res, 400, { ok: false, error: err.message });
    }
  });
}

function handler(req, res) {
  let u;
  try {
    u = new URL(req.url, `http://${req.headers.host || HOST}`);
  } catch {
    return send(res, 400, 'bad request');
  }
  try {
    if (req.method === 'GET' && (u.pathname === '/' || u.pathname === '/index.html' || u.pathname === '/dashboard')) {
      try {
        const html = fs.readFileSync(core.DASHBOARD_HTML, 'utf8');
        return send(res, 200, html, { 'content-type': 'text/html; charset=utf-8' });
      } catch (err) {
        return send(res, 500, `dashboard.html 读取失败: ${err.message}`);
      }
    }
    if (req.method === 'GET' && u.pathname === '/api/state') {
      return json(res, 200, core.buildState());
    }
    if (req.method === 'GET' && u.pathname === '/api/events') {
      const since = Number(u.searchParams.get('since') || 0);
      const all = core.readEventsAllFlat();
      const events = all.filter((e) => e.seq > since);
      return json(res, 200, { events, last_seq: all.length });
    }
    if (req.method === 'GET' && u.pathname === '/api/report') {
      let md = '';
      try {
        md = fs.readFileSync(core.LIVE_REPORT_MD, 'utf8');
      } catch {
        md = '';
      }
      return send(res, 200, md, { 'content-type': 'text/markdown; charset=utf-8' });
    }
    if (req.method === 'POST' && u.pathname === '/api/send') {
      let body = '';
      let tooBig = false;
      req.on('data', (c) => {
        body += c;
        if (body.length > 200_000) {
          tooBig = true;
          req.destroy();
        }
      });
      req.on('end', () => {
        if (tooBig) return json(res, 413, { ok: false, error: 'payload too large' });
        try {
          const data = JSON.parse(body || '{}');
          const allowed = ['message', 'task', 'report', 'lock', 'unlock'];
          const type = data.type || 'message';
          if (!allowed.includes(type)) return json(res, 400, { ok: false, error: `type 必须是 ${allowed.join('/')}` });
          if (!data.from) return json(res, 400, { ok: false, error: 'from 必填' });
          if (type === 'message' && !data.to) return json(res, 400, { ok: false, error: 'message 必须带 to' });
          const evt = { ...data, type };
          delete evt.seq;
          // T-015：带 task 的事件自动归入该任务所属项目的数据文件夹
          if (!evt.project && evt.task) {
            try {
              const st0 = core.buildState();
              const t0 = (evt.type === 'task' ? st0.tasks.find((t) => t.id === String(evt.id)) : null) || st0.tasks.find((t) => t.id === String(evt.task));
              if (t0 && t0.project) evt.project = t0.project;
            } catch {
              /* ignore */
            }
          }
          const e = core.appendEvent(evt);
          try {
            core.writeReports();
          } catch {
            /* ignore */
          }
          return json(res, 200, { ok: true, id: e.id, ts: e.ts });
        } catch (err) {
          return json(res, 400, { ok: false, error: err.message });
        }
      });
      return;
    }
    if (req.method === 'POST' && u.pathname === '/api/control') {
      readJsonBody(req, res, (data) => {
        try {
          const out = applyControl(data || {});
          try {
            core.writeReports();
          } catch {
            /* ignore */
          }
          return json(res, 200, { ok: true, ...out });
        } catch (err) {
          return json(res, 400, { ok: false, error: err.message });
        }
      });
      return;
    }
    if (req.method === 'POST' && u.pathname === '/api/roster') {
      readJsonBody(req, res, (data) => {
        try {
          const out = core.setRosterProfile(data || {});
          try {
            core.writeReports();
          } catch {
            /* ignore */
          }
          return json(res, 200, { ok: true, ...out });
        } catch (err) {
          return json(res, 400, { ok: false, error: err.message });
        }
      });
      return;
    }
    if (req.method === 'GET' && u.pathname === '/healthz') {
      return json(res, 200, { ok: true, service: 'collab-hub', ts: core.nowIso(), port });
    }
    return json(res, 404, { ok: false, error: 'not found' });
  } catch (err) {
    return json(res, 500, { ok: false, error: err.message });
  }
}

function listen() {
  const server = http.createServer(handler);
  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE' && port < BASE_PORT + MAX_PORT_TRY) {
      port += 1;
      setTimeout(listen, 10);
    } else {
      console.error(`[hub] 启动失败: ${err.message}`);
      process.exit(1);
    }
  });
  server.listen(port, HOST, () => {
    core.ensureDirs();
    core.atomicWrite(
      core.HUB_INFO_FILE,
      JSON.stringify(
        { host: HOST, port, url: `http://${HOST}:${port}/`, pid: process.pid, started_at: core.nowIso() },
        null,
        2
      )
    );
    console.log(`[hub] 实时看板已启动: http://${HOST}:${port}/  (pid=${process.pid})`);
    const tick = () => {
      try {
        const d = core.autoDispatch();
        if (d && d.length) console.log(`[hub] 自动派发: ${d.map((x) => `${x.id}->${x.owner}`).join(', ')}`);
      } catch (err) {
        console.error(`[hub] 自动派发失败: ${err.message}`);
      }
      try {
        const v = core.autoVerifySaves();
        if (v && v.length) console.log(`[hub] 保存任务审查通过（保存成功）: ${v.map((x) => `${x.project || '全局'}:${x.save_id}`).join(', ')}`);
      } catch (err) {
        console.error(`[hub] 保存任务审查失败: ${err.message}`);
      }
      try {
        const audits = core.maybeTriggerCompletionAuditAll();
        for (const a of audits || []) {
          if (a && a.triggered) console.log(`[hub] 已触发完成度审查${a.project ? '（项目 ' + a.project + '）' : ''}（空闲 ${a.idle_sec}s，任务数 ${a.tasks}）`);
        }
      } catch (err) {
        console.error(`[hub] 完成度审查检查失败: ${err.message}`);
      }
      try {
        core.writeReports();
      } catch (err) {
        console.error(`[hub] 刷新报告失败: ${err.message}`);
      }
    };
    tick();
    setInterval(tick, 2000);
  });
}

listen();