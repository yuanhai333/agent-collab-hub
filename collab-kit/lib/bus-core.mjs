// collab-kit/lib/bus-core.mjs
// 跨平台智能体协作 · 实时总线核心（零依赖，Node >= 18）
// 数据源：<项目根>/bus/events.jsonl（append-only 事件日志）
// 派生：  <项目根>/bus/heartbeat/<agent>.json（心跳）
//         <项目根>/bus/cursors/<agent>.json（各端已读游标）
//         <项目根>/reports/state.json + LIVE_REPORT.md（不间断汇报）

import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const KIT_DIR = path.resolve(__dirname, '..');
export const ROOT = process.env.COLLAB_ROOT ? path.resolve(process.env.COLLAB_ROOT) : path.resolve(KIT_DIR, '..');
export const BUS_DIR = path.join(ROOT, 'bus');
export const EVENTS_FILE = path.join(BUS_DIR, 'events.jsonl');
export const HEARTBEAT_DIR = path.join(BUS_DIR, 'heartbeat');
export const CURSOR_DIR = path.join(BUS_DIR, 'cursors');
export const REPORTS_DIR = path.join(ROOT, 'reports');
export const STATE_JSON = path.join(REPORTS_DIR, 'state.json');
export const LIVE_REPORT_MD = path.join(REPORTS_DIR, 'LIVE_REPORT.md');
export const HUB_INFO_FILE = path.join(BUS_DIR, 'hub.json');
export const DASHBOARD_HTML = path.join(KIT_DIR, 'dashboard.html');
export const SAVES_DIR = path.join(ROOT, 'saves');
export const LATEST_SAVE_FILE = path.join(SAVES_DIR, 'latest.json');
export const WAKE_FILE = path.join(BUS_DIR, 'wake.json');

// T-015（v1.8）：项目数据完全隔离 —— 每个项目一个独立数据文件夹：
//   <ROOT>/data/projects/<pid>/events.jsonl     本项目事件日志（含项目元数据、任务、消息、汇报、控制、锁）
//   <ROOT>/data/projects/<pid>/project.json     项目元数据快照（人可读）
//   <ROOT>/data/projects/<pid>/heartbeat/       本项目各模型对话心跳
//   <ROOT>/data/projects/<pid>/cursors/         本项目各模型对话游标
//   <ROOT>/data/projects/<pid>/saves/           本项目保存点
// 旧版全局（未归属项目）数据保留在 <ROOT>/bus 与 <ROOT>/saves（仅兼容旧命令/旧测试）。
export const DATA_DIR = path.join(ROOT, 'data');
export const PROJECTS_DATA_DIR = path.join(DATA_DIR, 'projects');
export const PROJECT_ID_RE = /^[A-Za-z0-9_-]{1,24}$/;

export function validProjectId(project) {
  return !!project && PROJECT_ID_RE.test(String(project));
}

export function projectDataDir(project) {
  const pid = project ? String(project) : '';
  if (!pid) return '';
  if (!validProjectId(pid)) throw new Error(`非法项目编号: ${pid}`);
  return path.join(PROJECTS_DATA_DIR, pid);
}

export function projectEventsFile(project) {
  return project ? path.join(projectDataDir(project), 'events.jsonl') : EVENTS_FILE;
}

export function listProjectIds() {
  let dirs = [];
  try {
    dirs = fs.readdirSync(PROJECTS_DATA_DIR, { withFileTypes: true }).filter((d) => d.isDirectory() && validProjectId(d.name)).map((d) => d.name);
  } catch {
    return [];
  }
  return dirs.filter((pid) => fs.existsSync(path.join(PROJECTS_DATA_DIR, pid, 'events.jsonl')) || fs.existsSync(path.join(PROJECTS_DATA_DIR, pid, 'project.json'))).sort();
}

/* ---------------- 项目共享记忆（T-022） ---------------- */
export function memoryFile(project = '') {
  const pid = project ? String(project) : '';
  if (pid && !validProjectId(pid)) throw new Error(`非法项目编号: ${pid}`);
  return pid ? path.join(projectDataDir(pid), 'memory.jsonl') : path.join(BUS_DIR, 'memory.jsonl');
}

export function addMemory({ project = '', from = '', tag = 'note', text = '' } = {}) {
  const pid = project ? String(project) : '';
  if (!text || !String(text).trim()) throw new Error('缺少记忆内容 text');
  ensureDirs(pid);
  const file = memoryFile(pid);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const e = {
    ts: nowIso(),
    id: `mem-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    project: pid,
    from: String(from || 'system'),
    tag: String(tag || 'note'),
    text: String(text).trim(),
  };
  fs.appendFileSync(file, JSON.stringify(e) + '\n', 'utf8');
  return e;
}

export function readMemories(project = '', limit = 0) {
  try {
    const file = memoryFile(project);
    if (!fs.existsSync(file)) return [];
    const lines = fs
      .readFileSync(file, 'utf8')
      .split(/\r?\n/)
      .filter((l) => l.trim());
    const out = [];
    for (const l of lines) {
      try {
        out.push(JSON.parse(l));
      } catch {
        /* ignore broken line */
      }
    }
    return limit > 0 ? out.slice(-limit) : out;
  } catch {
    return [];
  }
}

export const TASK_STATUS = {
  todo: { label: '待开始', emoji: '⚪' },
  staged: { label: '暂存待发布', emoji: '📦' },
  queued: { label: '排队中', emoji: '📥' },
  assigned: { label: '已派发', emoji: '📨' },
  in_progress: { label: '进行中', emoji: '🔵' },
  review: { label: '待验收', emoji: '🟡' },
  done: { label: '已完成', emoji: '🟢' },
  rework: { label: '打回返工', emoji: '♻️' },
  blocked: { label: '阻塞', emoji: '🔴' },
  cancelled: { label: '已终止', emoji: '⛔' },
};

// 占用辅助模型的状态：存在任一此类任务时，不再向该模型自动派发下一条排队任务
export const ACTIVE_TASK_STATUS = new Set(['assigned', 'in_progress', 'blocked']);

export function ensureDirs(project = '') {
  for (const d of [BUS_DIR, HEARTBEAT_DIR, CURSOR_DIR, REPORTS_DIR, SAVES_DIR, DATA_DIR, PROJECTS_DATA_DIR]) {
    fs.mkdirSync(d, { recursive: true });
  }
  if (project) {
    const base = projectDataDir(project);
    for (const d of [base, path.join(base, 'heartbeat'), path.join(base, 'cursors'), path.join(base, 'saves')]) fs.mkdirSync(d, { recursive: true });
  }
}

export function nowIso(d = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  const ah = pad(Math.floor(Math.abs(off) / 60));
  const am = pad(Math.abs(off) % 60);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${sign}${ah}:${am}`;
}

export function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

export function atomicWrite(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // T-020：唯一临时文件名 + Windows 文件被 Hub 轮询读取占用时（EPERM/EBUSY/EACCES）退避重试，避免 watcher 心跳写失败退出
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  try {
    fs.writeFileSync(tmp, content, 'utf8');
    let lastErr;
    for (let i = 0; i < 10; i++) {
      try {
        fs.renameSync(tmp, file);
        return;
      } catch (err) {
        lastErr = err;
        const code = err && err.code;
        if (!['EPERM', 'EBUSY', 'EACCES'].includes(code)) throw err;
        sleepSync(20 + i * 15);
      }
    }
    throw lastErr;
  } finally {
    try {
      if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
    } catch {
      /* ignore cleanup error */
    }
  }
}

export function appendEvent(evt) {
  const e = { ts: nowIso(), ...evt };
  if (!e.id) e.id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  // 路由：带 project 的事件 / project 元数据事件 → 该项目独立数据文件夹；无 project → 旧版全局日志
  let project = e.project ? String(e.project) : '';
  if (!project && e.type === 'project' && e.id) project = String(e.id);
  if (project) {
    if (!validProjectId(project)) throw new Error(`非法项目编号: ${project}`);
    e.project = project;
  }
  const file = project ? projectEventsFile(project) : EVENTS_FILE;
  ensureDirs(project);
  const line = JSON.stringify(e) + '\n';
  let lastErr;
  for (let i = 0; i < 8; i++) {
    try {
      fs.appendFileSync(file, line, 'utf8');
      if (e.type === 'project') syncProjectMetaFile(project, e);
      return e;
    } catch (err) {
      lastErr = err;
      sleepSync(15);
    }
  }
  throw lastErr;
}

// 把项目元数据事件同步写入 data/projects/<pid>/project.json（人可读快照；权威数据仍是 events.jsonl）
function syncProjectMetaFile(pid, evt) {
  try {
    const file = path.join(projectDataDir(pid), 'project.json');
    let cur = { id: pid, title: '', desc: '', status: 'active', agents: [...DEFAULT_ROSTER_AGENTS], lead: DEFAULT_PROJECT_LEAD };
    try {
      cur = { ...cur, ...JSON.parse(fs.readFileSync(file, 'utf8')) };
    } catch {
      /* first time */
    }
    for (const k of ['title', 'desc', 'status', 'lead']) if (evt[k] !== undefined && evt[k] !== null && evt[k] !== '') cur[k] = evt[k];
    if (evt.agents !== undefined) cur.agents = normalizeAgents(evt.agents);
    if (evt.add_agents !== undefined) cur.agents = normalizeAgents([...(cur.agents || []), ...normalizeAgents(evt.add_agents)]);
    if (evt.remove_agents !== undefined) {
      const rm = normalizeAgents(evt.remove_agents);
      cur.agents = (cur.agents || []).filter((a) => !rm.includes(a));
    }
    if (evt.lead && !(cur.agents || []).includes(evt.lead)) cur.agents = normalizeAgents([...(cur.agents || []), evt.lead]);
    if (!cur.lead || !(cur.agents || []).includes(cur.lead)) {
      cur.lead = (cur.agents || []).includes(DEFAULT_PROJECT_LEAD) ? DEFAULT_PROJECT_LEAD : (cur.agents || [])[0] || '';
    }
    cur.id = pid;
    cur.updated_at = nowIso();
    atomicWrite(file, JSON.stringify(cur, null, 2));
  } catch {
    /* ignore meta snapshot errors */
  }
}

export function readProjectMetaFile(pid) {
  try {
    return JSON.parse(fs.readFileSync(path.join(projectDataDir(pid), 'project.json'), 'utf8'));
  } catch {
    return null;
  }
}

export function readEvents(project = '') {
  const pid = project ? String(project) : '';
  if (pid && !validProjectId(pid)) return [];
  const file = pid ? projectEventsFile(pid) : EVENTS_FILE;
  let txt = '';
  try {
    txt = fs.readFileSync(file, 'utf8');
  } catch {
    return [];
  }
  const out = [];
  for (const line of txt.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const e = JSON.parse(line);
      if (pid && !e.project) e.project = pid;
      out.push({ ...e, seq: out.length + 1 });
    } catch {
      /* 跳过损坏行，不影响其余事件 */
    }
  }
  return out;
}

// 合并读取（仅用于跨项目只读展示：tail / /api/events）；各项目仍分别保存在自己的文件夹
export function readEventsAllFlat() {
  const out = [];
  for (const e of readEvents('')) out.push(e);
  for (const pid of listProjectIds()) {
    for (const e of readEvents(pid)) out.push({ ...e, project: e.project || pid });
  }
  return out.map((e, i) => ({ ...e, seq: i + 1 }));
}

/* ---------------- 心跳 ---------------- */

// T-011：working 心跳的保持时长（watch 每 10s 续期心跳时，在此期间保留 working 状态与当前工作描述）
export const WORKING_HOLD_MS = 15 * 60 * 1000;

// T-014/T-015：每个项目拥有独立的模型对话（心跳/游标/警示互不相通）。
//   带 project → <ROOT>/data/projects/<project>/heartbeat/<agent>.json；不带 project → <ROOT>/bus/heartbeat/<agent>.json（全局/旧版兼容）。
export function heartbeatDir(project = '') {
  const pid = project ? String(project) : '';
  return pid ? path.join(projectDataDir(pid), 'heartbeat') : HEARTBEAT_DIR;
}

export function writeHeartbeat(agent, state, activity = '', workingSinceMs, project = '') {
  const pid = project ? String(project) : '';
  ensureDirs(pid);
  const dir = heartbeatDir(pid);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${agent}.json`);
  const now = Date.now();
  const st = state || 'idle';
  const data = {
    agent,
    project: pid,
    state: st,
    activity: activity || '',
    pid: process.pid,
    updated_at: nowIso(),
    updated_ms: now,
  };
  if (st === 'working') data.working_since_ms = Number(workingSinceMs) || now;
  atomicWrite(file, JSON.stringify(data, null, 2));
  return data;
}

export function readHeartbeats(project = '') {
  const pid = project ? String(project) : '';
  const dir = heartbeatDir(pid);
  const out = {};
  let files = [];
  try {
    files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
  } catch {
    return out;
  }
  for (const f of files) {
    try {
      const h = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      if (h.project === undefined) h.project = pid;
      out[h.agent || f.replace(/\.json$/, '')] = h;
    } catch {
      /* ignore */
    }
  }
  return out;
}

/* ---------------- 游标（T-014：按项目隔离） ---------------- */

export function cursorFile(agent, project = '') {
  const pid = project ? String(project) : '';
  return pid ? path.join(projectDataDir(pid), 'cursors', `${agent}.json`) : path.join(CURSOR_DIR, `${agent}.json`);
}

export function hasCursor(agent, project = '') {
  return fs.existsSync(cursorFile(agent, project));
}

export function getCursor(agent, project = '') {
  try {
    return Number(JSON.parse(fs.readFileSync(cursorFile(agent, project), 'utf8')).seq) || 0;
  } catch {
    return 0;
  }
}

export function setCursor(agent, seq, project = '') {
  const pid = project ? String(project) : '';
  ensureDirs(pid);
  const file = cursorFile(agent, project);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  atomicWrite(file, JSON.stringify({ agent, project: pid, seq, updated_at: nowIso() }, null, 2));
}

// T-014：判断一条消息是否属于某项目（显式 project，或消息所挂任务所属 project）；无 project/task 的为全局广播
export function messageProject(e, taskProjectOf) {
  if (!e) return '';
  if (e.project) return String(e.project);
  if (e.task && taskProjectOf) {
    const p = taskProjectOf.get ? taskProjectOf.get(e.task) : taskProjectOf[e.task];
    if (p) return String(p);
  }
  return '';
}

export function messageBelongsToProject(e, project, taskProjectOf) {
  const pid = project ? String(project) : '';
  if (!pid) return true;
  const mp = messageProject(e, taskProjectOf);
  return mp === pid;
}

/* ---------------- Hub 信息 ---------------- */

export function readHubInfo() {
  try {
    return JSON.parse(fs.readFileSync(HUB_INFO_FILE, 'utf8'));
  } catch {
    return null;
  }
}

/* ---------------- 模型优势画像（ROSTER，用户维护，供 LEAD 派活调用） ---------------- */

export const ROSTER_DIR = path.join(ROOT, 'roster');
export const ROSTER_FILE = path.join(ROSTER_DIR, 'agents.json');
export const ROSTER_MD = path.join(ROSTER_DIR, 'ROSTER.md');
export const DEFAULT_ROSTER_AGENTS = ['gemini', 'doubao', 'chatgpt', 'deepseek'];
// T-016（v1.9）：主导模型（LEAD）由开发者从项目模型成员中选择；默认豆包（历史主开发者）
export const DEFAULT_PROJECT_LEAD = 'doubao';

// T-013：项目成员模型列表规范化（支持数组或逗号/顿号/分号/空白分隔的字符串，去重）
export function normalizeAgents(v) {
  const arr = Array.isArray(v) ? v : String(v == null ? '' : v).split(/[,，、;；\s]+/);
  const out = [];
  for (const s of arr) {
    const a = String(s == null ? '' : s).trim();
    if (a && /^[A-Za-z0-9_-]{1,32}$/.test(a) && !out.includes(a)) out.push(a);
  }
  return out;
}

function defaultModelName(agent) {
  if (agent === 'gemini') return 'Antigravity-Gemini';
  if (agent === 'doubao') return '豆包 (Doubao)';
  if (agent === 'chatgpt') return 'ChatGPT';
  if (agent === 'deepseek') return 'DeepSeek Harness';
  return agent;
}

export function readRoster() {
  try {
    const r = JSON.parse(fs.readFileSync(ROSTER_FILE, 'utf8'));
    if (!r.models || typeof r.models !== 'object') r.models = {};
    return r;
  } catch {
    return { schema: 'collab-roster/v1', updated_at: '', models: {} };
  }
}

export function saveRoster(r) {
  fs.mkdirSync(ROSTER_DIR, { recursive: true });
  r.schema = 'collab-roster/v1';
  r.updated_at = nowIso();
  atomicWrite(ROSTER_FILE, JSON.stringify(r, null, 2));
  atomicWrite(ROSTER_MD, renderRosterMd(r));
  return r;
}

export function ensureRoster() {
  const r = readRoster();
  let changed = false;
  for (const a of DEFAULT_ROSTER_AGENTS) {
    if (!r.models[a]) {
      r.models[a] = {
        display_name: defaultModelName(a),
        strengths: [],
        best_for: [],
        avoid: [],
        notes: '',
        updated_by: 'pending',
        updated_at: '',
      };
      changed = true;
    }
  }
  if (changed || !fs.existsSync(ROSTER_MD) || !fs.existsSync(ROSTER_FILE)) saveRoster(r);
  return r;
}

export function rosterFilled(m) {
  return !!(m && ((m.strengths && m.strengths.length) || (m.best_for && m.best_for.length)));
}

// T-012：浏览器看板直接编辑并保存模型画像（写 roster/agents.json 并自动重渲染 roster/ROSTER.md）
export function setRosterProfile(data = {}) {
  const agent = String(data.agent || '').trim();
  if (!agent) throw new Error('缺少 agent（模型标识）');
  if (!/^[A-Za-z0-9_-]{1,32}$/.test(agent)) throw new Error('agent 只能是字母/数字/下划线/短横线（≤32 个字符）');
  const r = ensureRoster();
  const existed = !!r.models[agent];
  const cur = r.models[agent] || { display_name: defaultModelName(agent), strengths: [], best_for: [], avoid: [], notes: '', updated_by: 'pending', updated_at: '' };
  const toArr = (v) => {
    if (Array.isArray(v)) return v.map((s) => String(s).trim()).filter(Boolean);
    return String(v == null ? '' : v)
      .split(/[,，、;；\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
  };
  const next = { ...cur };
  if (data.display_name !== undefined) next.display_name = String(data.display_name || '').trim() || agent;
  if (data.strengths !== undefined) next.strengths = toArr(data.strengths);
  if (data.best_for !== undefined) next.best_for = toArr(data.best_for);
  if (data.avoid !== undefined) next.avoid = toArr(data.avoid);
  if (data.notes !== undefined) next.notes = String(data.notes == null ? '' : data.notes).trim();
  next.updated_by = data.by && String(data.by) !== 'true' ? String(data.by) : 'user';
  next.updated_at = nowIso();
  r.models[agent] = next;
  saveRoster(r);
  return { agent, created: !existed, model: next, filled: rosterFilled(next) };
}

function joinList(v) {
  return Array.isArray(v) && v.length ? v.join('、') : '—';
}

export function renderRosterMd(r) {
  const L = [];
  L.push('# 模型优势画像 · ROSTER（由用户维护，供 LEAD 派活调用）');
  L.push('');
  L.push('> **谁维护**：用户（推荐直接在实时看板「模型优势画像」卡片点「✏️ 编辑」修改并保存；也可 `bus.mjs profile set --by user` 写入或直接编辑 `roster/agents.json`）。');
  L.push('> **谁调用**：主导模型（LEAD）在派发任务前先读本文件（或 `bus.mjs profile list` / `profile match --need "需求"`），据此选择最合适的辅助模型并安排任务顺序。');
  L.push('> **纪律**：智能体只读不改画像；画像与现状冲突时先向用户确认。');
  L.push(`> 最后更新：${r.updated_at || '—'}`);
  L.push('');
  L.push('| 模型 | 显示名 | 核心优势（strengths） | 最适合（best_for） | 避免/不适合（avoid） | 备注 | 更新 |');
  L.push('| :--- | :--- | :--- | :--- | :--- | :--- | :--- |');
  for (const [name, m] of Object.entries(r.models)) {
    const filled = rosterFilled(m);
    L.push(
      `| **${name}** | ${oneLine(m.display_name || name, 24)} | ${filled ? joinList(m.strengths) : '（待用户填写）'} | ${joinList(m.best_for)} | ${joinList(m.avoid)} | ${oneLine(m.notes || '', 40)} | ${m.updated_by || 'pending'}${m.updated_at ? ' ' + fmtClock(m.updated_at) : ''} |`
    );
  }
  L.push('');
  L.push('## 如何更新（两种方式任选）');
  L.push('');
  L.push('```powershell');
  L.push('# 方式 1：命令行写入（推荐，AI 可代执行）');
  L.push('node collab-kit\\bus.mjs profile set --agent gemini --name "Antigravity-Gemini" `');
  L.push('  --strengths "本地终端执行, 插件封装, 工程实现" --best-for "代码实现, 构建测试, 插件打包" `');
  L.push('  --avoid "网页端对话读取" --notes "带自带 Node v24（agy-node）" --by user');
  L.push('');
  L.push('# 方式 2：直接编辑 roster/agents.json 后刷新：');
  L.push('node collab-kit\\bus.mjs profile list');
  L.push('```');
  L.push('');
  L.push('## LEAD 派活前怎么用');
  L.push('');
  L.push('```powershell');
  L.push('node collab-kit\\bus.mjs profile list                      # 速览全部画像');
  L.push('node collab-kit\\bus.mjs profile match --need "写浏览器扩展"  # 按需求关键词匹配推荐');
  L.push('node collab-kit\\bus.mjs assign --from <LEAD> --to <最合适的模型> --id T-101 --title "..." --acceptance "..."');
  L.push('```');
  return L.join('\n') + '\n';
}

export function renderRosterSummary() {
  const r = ensureRoster();
  const L = [];
  const entries = Object.entries(r.models);
  const filled = entries.filter(([, m]) => rosterFilled(m)).length;
  L.push(`=== 模型优势画像 ROSTER（已填写 ${filled}/${entries.length}）· 最后更新 ${r.updated_at || '—'} ===`);
  for (const [name, m] of entries) {
    const ok = rosterFilled(m);
    L.push(`● ${name}（${m.display_name || name}）${ok ? '' : ' [待用户填写]'}`);
    L.push(`   优势: ${ok ? joinList(m.strengths) : '—'}`);
    L.push(`   最适合: ${joinList(m.best_for)}`);
    L.push(`   避免: ${joinList(m.avoid)}`);
    if (m.notes) L.push(`   备注: ${m.notes}`);
    L.push(`   来源: ${m.updated_by || 'pending'}${m.updated_at ? ' @ ' + m.updated_at : ''}`);
  }
  L.push('');
  L.push('更新示例: node collab-kit/bus.mjs profile set --agent gemini --strengths "a,b" --best-for "c,d" --avoid "e" --notes ".." --by user');
  return L.join('\n');
}

export function renderRosterModel(agent) {
  const r = ensureRoster();
  const m = r.models[agent];
  if (!m) return `[roster] 未找到模型 "${agent}"（现有: ${Object.keys(r.models).join(', ')}）`;
  const L = [];
  L.push(`=== ${agent} · ${m.display_name || agent} ===`);
  L.push(`核心优势: ${joinList(m.strengths)}`);
  L.push(`最适合: ${joinList(m.best_for)}`);
  L.push(`避免/不适合: ${joinList(m.avoid)}`);
  L.push(`备注: ${m.notes || '—'}`);
  L.push(`更新: ${m.updated_by || 'pending'}${m.updated_at ? ' @ ' + m.updated_at : ''}`);
  if (!rosterFilled(m)) L.push('（该模型画像尚未填写：node collab-kit/bus.mjs profile set --agent ' + agent + ' --strengths "..." --best-for "..." --avoid "..." --by user）');
  return L.join('\n');
}

export function matchRoster(need) {
  const r = ensureRoster();
  const q = String(need || '').trim();
  const rows = [];
  for (const [name, m] of Object.entries(r.models)) {
    const terms = [...(m.best_for || []), ...(m.strengths || [])];
    const matched = [...new Set(terms.filter((t) => t && (q.includes(t) || (q.length >= 2 && t.length >= 2 && t.includes(q)))))];
    const avoidHit = (m.avoid || []).filter((t) => t && q.includes(t));
    rows.push({ name, display: m.display_name || name, score: matched.length - avoidHit.length, matched, avoidHit, filled: rosterFilled(m) });
  }
  rows.sort((a, b) => b.score - a.score);
  const L = [];
  L.push(`[roster match] 需求: "${q}"`);
  const any = rows.some((x) => x.score > 0);
  if (!any) L.push('  未命中任何画像关键词（可查看 profile list 人工判断，或先让用户补充画像）。');
  rows.forEach((x, i) => {
    const tag = x.filled ? '' : '（画像待填写）';
    const hit = x.matched.length ? `命中: ${x.matched.join('、')}` : '命中: —';
    const av = x.avoidHit.length ? ` ｜ ⚠避开词命中: ${x.avoidHit.join('、')}` : '';
    L.push(`  ${i + 1}. ${x.name}（${x.display}） score=${x.score} ｜ ${hit}${av}${tag}`);
  });
  return L.join('\n');
}

/* ---------------- 任务派发队列（LEAD 连续派活 → 辅助模型空闲时自动下发） ---------------- */

function fmtTaskBrief(t) {
  const arr = (v) => (Array.isArray(v) ? v : v ? [v] : []);
  const lines = [];
  lines.push(`【任务派发】${t.id} · ${t.title || ''}`);
  lines.push(`派发人: ${t.assigned_by || 'lead'} ｜ 优先级: P${Number(t.priority) || 3}`);
  if (t.desc) lines.push(`目标: ${t.desc}`);
  if (t.acceptance) lines.push(`验收标准: ${t.acceptance}`);
  if (arr(t.inputs).length) lines.push(`输入文件: ${arr(t.inputs).join(', ')}`);
  if (arr(t.files).length) lines.push(`允许改动文件(Target-Files): ${arr(t.files).join(', ')}`);
  lines.push('请按顺序操作:');
  lines.push(`1) 认领: node collab-kit/bus.mjs task --id ${t.id} --status in_progress --progress 0 --note "已认领"`);
  lines.push(`2) 执行: 改共享文件前 bus.mjs lock --file <路径> --owner <你> --task ${t.id}，改完 unlock`);
  lines.push(`3) 交付: bus.mjs task --id ${t.id} --status review --progress 100 --note "已交付" 并 bus.mjs send --from <你> --to ${t.assigned_by || 'lead'} --kind handoff --task ${t.id} --text "完成说明" --needs-reply`);
  lines.push('4) 交付后总线会自动派发队列中的下一条任务。');
  return lines.join('\n');
}

function withDispatchLock(fn, fallback) {
  ensureDirs();
  const lockFile = path.join(BUS_DIR, '.dispatch.lock');
  let fd;
  try {
    fd = fs.openSync(lockFile, 'wx');
  } catch (err) {
    if (err && err.code === 'EEXIST') {
      try {
        const stt = fs.statSync(lockFile);
        if (Date.now() - stt.mtimeMs > 15000) fs.unlinkSync(lockFile);
      } catch {
        /* ignore */
      }
    }
    return fallback;
  }
  try {
    fs.writeSync(fd, String(process.pid));
    fs.closeSync(fd);
    fd = undefined;
    return fn();
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {
        /* ignore */
      }
    }
    try {
      fs.unlinkSync(lockFile);
    } catch {
      /* ignore */
    }
  }
}

/**
 * 自动派发：对每个 owner，若其没有占用态任务（assigned / in_progress / blocked），
 * 从 queued 队列按 priority（小=高，默认 3）→ 入队顺序 取第一条，置为 assigned 并写入其收件箱（kind=assign）。
 * 幂等且带文件锁（bus/.dispatch.lock），可安全被 bus 命令与 hub tick 并发调用。
 */
export function autoDispatch() {
  return withDispatchLock(() => {
    const st = buildState();
    if (st.controls && st.controls.dispatch_paused) return [];
    const pausedProjects = (st.controls && st.controls.paused_projects) || {};
    const dispatched = [];
    const byOwner = new Map();
    for (const t of st.tasks) {
      if (!t.owner) continue;
      if (!byOwner.has(t.owner)) byOwner.set(t.owner, []);
      byOwner.get(t.owner).push(t);
    }
    for (const [owner, list] of byOwner) {
      if (list.some((t) => ACTIVE_TASK_STATUS.has(t.status))) continue;
      // T-013：项目级暂停只作用于归属该项目的排队任务
      // T-022：任务依赖 depends_on 未全部 done 时暂不派发（依赖完成触发 autoDispatch 后自动解锁）
      const depsOk = (t) => {
        const deps = Array.isArray(t.depends_on) ? t.depends_on : [];
        if (!deps.length) return true;
        return deps.every((dep) => {
          const dt = st.tasks.find((x) => x.id === dep && (x.project || '') === (t.project || ''));
          return dt && dt.status === 'done';
        });
      };
      const queued = list.filter((t) => t.status === 'queued' && !(t.project && pausedProjects[t.project]) && depsOk(t));
      if (!queued.length) continue;
      queued.sort((a, b) => (Number(a.priority) || 3) - (Number(b.priority) || 3) || (a.last_seq || 0) - (b.last_seq || 0));
      const t = queued[0];
      const lead = t.assigned_by || 'lead';
      appendEvent({ type: 'task', id: t.id, from: lead, status: 'assigned', progress: t.progress || 0, note: `已派发给 ${owner}（已写入收件箱并唤醒监听）`, ...(t.project ? { project: t.project } : {}) });
      appendEvent({ type: 'message', from: lead, to: owner, kind: 'assign', task: t.id, ...(t.project ? { project: t.project } : {}), text: fmtTaskBrief(t), requires_reply: false });
      dispatched.push({ id: t.id, owner, lead });
    }
    return dispatched;
  }, []);
}

/**
 * 空闲完成度审查触发器（T-009，协议 v1.3 增补）：
 * 触发条件（全部满足）：
 *   ① 任务板上所有任务均为 done（且至少 1 条任务）；
 *   ② 没有未过期的活跃文件锁；
 *   ③ 距离最近一次"协作活动事件"已超过 idleThresholdMs（默认 5 分钟 = 300000ms）。
 * 触发效果：向 all 广播一条 from=system、kind=audit 的【完成度审查触发】消息，并写一条 system report；
 *   各端 watch 被唤醒后执行最终完成度审查：
 *   - 确认全部完成 → 发 report（正文以 COMPLETION_CONFIRM_MARK「【完成度审查确认】」开头）+ 心跳置 idle，终止工作（不再重启 watch）；
 *   - 发现仍有未完成项 → 用 bus.mjs task 把对应任务改回 in_progress（属于新协作活动，重新计时）。
 * 防重触发：每个"完成窗口"只触发一次——系统 audit 事件与【完成度审查确认】report 都不算新协作活动；
 *   只有当出现新的协作活动（task/message/lock/unlock/非确认类 report）后才重新打开下一个窗口。
 */
function auditScope(project, idleThresholdMs, nowMs) {
  if (!idleThresholdMs || idleThresholdMs <= 0) return null;
  return withDispatchLock(() => {
    const events = readEvents(project);
    if (!events.length) return null;
    const derived = deriveState(events);
    const allTasks = [...derived.tasks.values()];
    const tasks = allTasks.filter((t) => t.status !== 'staged'); // 暂存待发布任务由开发者掌控，不阻塞完成度审查
    if (!tasks.length) return null;
    if (tasks.some((t) => t.status !== 'done' && t.status !== 'cancelled')) return null;
    if (derived.locks.size > 0) return null;
    const pTag = project ? { project } : {};
    const where = project ? `项目 ${project} ` : '';

    let lastWorkSeq = 0;
    let lastWorkMs = 0;
    let lastAuditSeq = 0;
    for (const e of events) {
      const isSysAudit =
        (e.type === 'message' && e.from === 'system' && e.kind === 'audit') ||
        (e.type === 'report' && e.from === 'system' && String(e.text || '').includes('完成度审查触发'));
      const isAuditConfirm = e.type === 'report' && String(e.text || '').includes(COMPLETION_CONFIRM_MARK);
      if (isSysAudit) {
        lastAuditSeq = Math.max(lastAuditSeq, e.seq || 0);
      } else if (isAuditConfirm) {
        // 审查确认 report 属于审查闭环本身：不计为新协作活动，也不重置窗口，防止 5 分钟后再次误触发
      } else {
        lastWorkSeq = Math.max(lastWorkSeq, e.seq || 0);
        lastWorkMs = Math.max(lastWorkMs, tsMs(e.ts));
      }
    }

    if (lastAuditSeq > lastWorkSeq) return null;
    if (!lastWorkMs || nowMs - lastWorkMs < idleThresholdMs) return null;

    const idleSec = Math.round((nowMs - lastWorkMs) / 1000);
    appendEvent({
      type: 'message',
      from: 'system',
      to: 'all',
      kind: 'audit',
      task: '',
      ...pTag,
      text:
        `【完成度审查触发${project ? ' · ' + project : ''}】${where}全部 ${tasks.length} 项任务均已终结（done/cancelled），且已超过 ${Math.round(idleThresholdMs / 1000)} 秒（实际空闲 ${idleSec} 秒）无新协作活动。` +
        `请${project ? '本项目' : '所有'}模型立即进行最终完成度审查（核对交付文件、复跑测试、确认无遗留锁与文档一致）：` +
        `① 若确认任务已全部完成 → 发 report（正文以「${COMPLETION_CONFIRM_MARK}」开头）+ 心跳置 idle，终止工作（不再重启 watch）；` +
        `② 若发现仍有未完成项 → 用 bus.mjs task 把对应任务改回 in_progress 并继续处理（将重新计时）。`,
      requires_reply: true,
    });
    appendEvent({
      type: 'report',
      from: 'system',
      task: '',
      ...pTag,
      text: `完成度审查触发${project ? '（项目 ' + project + '）' : ''}：全部 ${tasks.length} 项任务均已终结（done/cancelled）且空闲超 ${Math.round(idleThresholdMs / 1000)} 秒，已广播通知${project ? '本项目' : '所有'}模型审查；确认完成后将终止工作。`,
    });
    writeReports();
    return { triggered: true, idle_sec: idleSec, tasks: tasks.length, project };
  }, null);
}

export function maybeTriggerCompletionAudit(idleThresholdMs = IDLE_AUDIT_MS, nowMs = Date.now(), project = '') {
  return auditScope(project ? String(project) : '', idleThresholdMs, nowMs);
}

// T-015：旧版全局 + 每个项目各自独立判断完成度审查（互不影响）
export function maybeTriggerCompletionAuditAll(idleThresholdMs = IDLE_AUDIT_MS, nowMs = Date.now()) {
  const out = [];
  const r0 = auditScope('', idleThresholdMs, nowMs);
  if (r0 && r0.triggered) out.push(r0);
  for (const pid of listProjectIds()) {
    const r = auditScope(pid, idleThresholdMs, nowMs);
    if (r && r.triggered) out.push(r);
  }
  return out;
}

/* ---------------- 状态派生 ---------------- */

function tsMs(ts) {
  const n = Date.parse(ts || '');
  return Number.isFinite(n) ? n : Date.now();
}

export function deriveState(events) {
  const tasks = new Map();
  const messages = [];
  const reports = [];
  const locks = new Map();
  const projects = new Map();
  const controls = {
    dispatch_paused: false,
    dispatch_paused_by: '',
    dispatch_paused_reason: '',
    dispatch_paused_at: '',
    paused_projects: {},
    last_saves: {},
    save_verified: {},
    last_save_id: '',
    last_save_at: '',
    last_save_by: '',
    last_save_note: '',
    restore_at: '',
    restore_by: '',
    restore_save_id: '',
    restores: {},
    summons: {},
  };
  const alerts = new Map();

  for (const e of events) {
    if (e.type === 'task') {
      const cur =
        tasks.get(e.id) || {
          id: e.id,
          title: '',
          owner: '',
          status: 'todo',
          progress: 0,
          note: '',
          desc: '',
          acceptance: '',
          inputs: [],
          files: [],
          priority: 3,
          depends_on: [],
          rework_count: 0,
          evidence: '',
          assigned_by: '',
          last_seq: 0,
          updated_at: e.ts,
          updated_ms: tsMs(e.ts),
        };
      const next = { ...cur };
      for (const k of ['title', 'owner', 'status', 'progress', 'note', 'desc', 'acceptance', 'inputs', 'files', 'priority', 'depends_on', 'rework_count', 'evidence', 'assigned_by', 'project']) {
        if (e[k] !== undefined && e[k] !== null && e[k] !== '') next[k] = e[k];
      }
      if (!Array.isArray(next.depends_on)) next.depends_on = [];
      next.rework_count = Number(next.rework_count) || 0;
      if (TASK_STATUS[next.status] === undefined) next.status = 'todo';
      next.progress = Math.max(0, Math.min(100, Number(next.progress) || 0));
      if (next.status === 'done') next.progress = 100;
      next.last_seq = e.seq || next.last_seq;
      next.updated_at = e.ts;
      next.updated_ms = tsMs(e.ts);
      tasks.set(e.id, next);
    } else if (e.type === 'message') {
      messages.push(e);
    } else if (e.type === 'report') {
      reports.push(e);
    } else if (e.type === 'lock') {
      const ttl = (Number(e.ttl_sec) || 300) * 1000;
      locks.set(e.file, {
        file: e.file,
        owner: e.owner,
        task: e.task || '',
        ttl_sec: Math.round(ttl / 1000),
        since: e.ts,
        expires_ms: tsMs(e.ts) + ttl,
      });
    } else if (e.type === 'unlock') {
      const l = locks.get(e.file);
      if (l && (!e.owner || l.owner === e.owner)) locks.delete(e.file);
    } else if (e.type === 'project') {
      // 项目元数据（T-011 v1.5；T-013 v1.6 增加该项目独立的模型成员列表 agents）
      const cur = projects.get(e.id) || { id: e.id, title: '', desc: '', status: 'active', agents: [...DEFAULT_ROSTER_AGENTS], lead: DEFAULT_PROJECT_LEAD, created_at: e.ts, updated_at: e.ts, updated_ms: tsMs(e.ts), last_seq: 0 };
      const next = { ...cur };
      for (const k of ['title', 'desc', 'status', 'lead']) {
        if (e[k] !== undefined && e[k] !== null && e[k] !== '') next[k] = e[k];
      }
      if (!Array.isArray(next.agents)) next.agents = normalizeAgents(next.agents);
      if (e.agents !== undefined) next.agents = normalizeAgents(e.agents);
      if (e.add_agents !== undefined) next.agents = normalizeAgents([...next.agents, ...normalizeAgents(e.add_agents)]);
      if (e.remove_agents !== undefined) {
        const rm = normalizeAgents(e.remove_agents);
        next.agents = next.agents.filter((a) => !rm.includes(a));
      }
      if (next.lead && !next.agents.includes(next.lead)) next.agents = normalizeAgents([...next.agents, next.lead]);
      if (!next.lead || !next.agents.includes(next.lead)) {
        next.lead = next.agents.includes(DEFAULT_PROJECT_LEAD) ? DEFAULT_PROJECT_LEAD : next.agents[0] || '';
      }
      next.last_seq = e.seq || next.last_seq;
      next.updated_at = e.ts;
      next.updated_ms = tsMs(e.ts);
      projects.set(e.id, next);
    } else if (e.type === 'control') {
      // 开发者 / LEAD 控制事件（T-010 v1.4）：终止任务、暂停/恢复自动派发、离线警示、清除警示
      // T-013 v1.6：pause_dispatch / resume_dispatch 可带 project → 只暂停/恢复该项目
      const act = e.action || '';
      const pid = e.project ? String(e.project) : '';
      if (act === 'pause_dispatch') {
        if (pid) {
          controls.paused_projects[pid] = { project: pid, by: e.by || '', reason: e.reason || '', at: e.ts || '' };
        } else {
          controls.dispatch_paused = true;
          controls.dispatch_paused_by = e.by || '';
          controls.dispatch_paused_reason = e.reason || '';
          controls.dispatch_paused_at = e.ts || '';
        }
      } else if (act === 'resume_dispatch') {
        if (pid) {
          delete controls.paused_projects[pid];
        } else {
          controls.dispatch_paused = false;
          controls.dispatch_paused_by = e.by || '';
          controls.dispatch_paused_reason = e.reason || '';
          controls.dispatch_paused_at = e.ts || '';
        }
      } else if (act === 'terminate_task') {
        const cur = tasks.get(e.id);
        if (cur && cur.status !== 'done') {
          const next = { ...cur };
          next.status = 'cancelled';
          next.note = `⛔ 已由 ${e.by || 'developer'} 终止：${e.reason || '（未填写原因）'}`;
          next.updated_at = e.ts;
          next.updated_ms = tsMs(e.ts);
          next.last_seq = e.seq || cur.last_seq;
          next.terminated_by = e.by || 'developer';
          next.terminate_reason = e.reason || '';
          tasks.set(e.id, next);
        }
      } else if (act === 'alert') {
        // T-014：警示按项目隔离（key = project::agent）
        if (e.agent) {
          const apid = e.project ? String(e.project) : '';
          alerts.set(`${apid}::${e.agent}`, { agent: e.agent, project: apid, reason: e.reason || '', by: e.by || '', ts: e.ts || '', updated_ms: tsMs(e.ts) });
        }
      } else if (act === 'resolve_alert') {
        if (e.agent) {
          const apid = e.project ? String(e.project) : '';
          alerts.delete(`${apid}::${e.agent}`);
        }
      } else if (act === 'save_progress') {
        // T-015：每次保存按项目（或全局 ''）记录，供「保存任务审查」核对是否所有模型都已保存并停止
        controls.last_saves[pid] = {
          save_id: e.save_id || '',
          saved_at: e.ts || '',
          saved_ms: tsMs(e.ts),
          by: e.by || '',
          note: e.note || '',
          tasks_total: e.tasks_total,
          pending: Array.isArray(e.pending) ? e.pending : [],
        };
        controls.last_save_id = e.save_id || '';
        controls.last_save_at = e.ts || '';
        controls.last_save_by = e.by || '';
        controls.last_save_note = e.note || '';
      } else if (act === 'save_verified') {
        // 保存任务审查通过（所有模型均已确认保存并停止运作）；T-024：overridden=异常经人工核查后放行
        controls.save_verified[pid] = {
          save_id: e.save_id || '',
          at: e.ts || '',
          by: e.by || 'system',
          overridden: !!e.overridden,
          note: e.note || '',
          abnormal_agents: Array.isArray(e.abnormal_agents) ? e.abnormal_agents : [],
        };
      } else if (act === 'restore_session') {
        const rpid = e.project ? String(e.project) : '';
        controls.restore_at = e.ts || '';
        controls.restore_by = e.by || '';
        controls.restore_save_id = e.save_id || '';
        controls.restores[rpid] = { at: e.ts || '', at_ms: tsMs(e.ts), by: e.by || '', save_id: e.save_id || '' };
      } else if (act === 'summon_agent') {
        // T-026：主动召唤（按项目+模型记录最近一次召唤，供看板显示「已召唤，等待上线」）
        const spid = e.project ? String(e.project) : '';
        if (!controls.summons[spid]) controls.summons[spid] = {};
        const targets = Array.isArray(e.agents) ? e.agents : e.agent ? [e.agent] : [];
        for (const ag of targets) {
          if (!ag) continue;
          controls.summons[spid][ag] = {
            agent: ag,
            project: spid,
            by: e.by || e.from || 'developer',
            from: e.from || e.by || 'developer',
            reason: e.reason || '',
            at: e.ts || '',
            at_ms: tsMs(e.ts),
            via: e.via || '',
          };
        }
      }
    }
  }
  const now = Date.now();
  for (const [file, l] of locks) {
    if (l.expires_ms < now) locks.delete(file);
  }
  return { tasks, messages, reports, locks, controls, alerts, projects };
}

export const HEARTBEAT_INTERVAL_MS = 10000;
export const HEARTBEAT_TTL_MS = 35000;
export const IDLE_AUDIT_MS = 300000; // 全部任务完成后空闲超 5 分钟触发完成度审查
export const COMPLETION_CONFIRM_MARK = '【完成度审查确认】'; // 审查通过后 report 的固定开头标记（不计入新协作活动）

// T-015：保存任务审查 —— 检查本项目（或全局）所有模型是否都已成功保存并停止运作。
//   saved  = 保存点之后发过 report（含「【进度保存】」）或心跳活动含「已保存进度/保存进度」
//   stopped = 心跳 state=idle（或已离线）；保存时允许名下仍有未完成任务（保存点就是为恢复准备的）
//   保存前就已经离线/从未上线/已空闲的模型：视为「保存前已停止」，无需再次保存确认（不会卡住审查）
//   T-023 修复：
//     ① 已回报保存并置 idle 即视为通过（不再因名下还有未完成任务而永远等待）；
//     ② 模型在保存广播时仍在运行、之后异常结束（心跳超时离线 / 直接 idle 但没回报保存）
//        → 记为 abnormal「异常结束/未确认保存，按已停止处理」，不再无限卡住审查；
//     ③ 一旦 save_verified 已落盘，verified 永久保持（不会因恢复后心跳回来又变回“等待确认”）；
//     ④ restore_session 之后旧保存审查标记 archived，不再显示等待。
function computeSaveReview({ project = '', agents = [], heartbeats = {}, tasks = [], reports = [], lastSave = null, verified = null, restored = null, now = Date.now() }) {
  if (!lastSave || !lastSave.save_id) return null;
  const saveMs = Number(lastSave.saved_ms) || tsMs(lastSave.saved_at);
  const sinceSave = now - saveMs;
  const restoredAfterSave = !!(restored && (Number(restored.at_ms) || 0) >= saveMs);
  const entries = (agents || []).map((agent) => {
    const h = heartbeats[agent] || null;
    const hbMs = h ? Number(h.updated_ms) || 0 : 0;
    const hbState = h ? String(h.state || 'idle') : '';
    const onlineNow = !!(h && hbMs > 0 && now - hbMs <= HEARTBEAT_TTL_MS);
    const offlineNow = !h || !onlineNow;
    const activeTask = tasks.find((t) => t.owner === agent && ['assigned', 'in_progress', 'blocked', 'review'].includes(t.status));
    const wasRunning = !!(h && hbMs >= saveMs - HEARTBEAT_TTL_MS && (hbState === 'watching' || hbState === 'working'));
    const savedReport = reports.some((r) => r.from === agent && tsMs(r.ts) >= saveMs - 1000 && /【进度保存】/.test(String(r.text || '')));
    const savedHeartbeat = !!(h && hbMs >= saveMs - 1000 && /已保存进度|保存进度/.test(String(h.activity || '')));
    const saved = savedReport || savedHeartbeat;
    const isIdleHeartbeat = !!h && hbState === 'idle';
    let status;
    let label;
    if (saved && isIdleHeartbeat) {
      status = 'ok';
      label = activeTask ? `已保存并停止（名下未完成任务 ${activeTask.id} 待恢复）` : '已保存并停止';
    } else if (saved && offlineNow) {
      // 已回报保存，但随后离线（未写 idle 心跳）→ 视为已停止，不再卡审查
      status = 'ok';
      label = activeTask ? `已回报保存并离线停止（名下未完成任务 ${activeTask.id} 待恢复）` : '已回报保存并离线停止';
    } else if (saved && !isIdleHeartbeat) {
      status = 'pending';
      label = `已回报保存，但仍在运作（state=${hbState || '未知'}）`;
    } else if (wasRunning && isIdleHeartbeat) {
      // 心跳已停（idle）但没回报保存 → 异常，必须有主导核查/开发者手工放行，不能算保存成功
      status = 'abnormal';
      label = '异常结束：已停止但未回报【进度保存】（不能算保存成功；请主导核查或开发者核查后手工放行）';
    } else if (wasRunning && offlineNow && sinceSave >= HEARTBEAT_TTL_MS) {
      // 保存广播时还在运行，之后心跳超时/崩溃退出，未回报保存 → 异常，不再无限等待，但也不能绿勾“保存成功”
      status = 'abnormal';
      label = '异常结束：未回报【进度保存】且心跳超时离线（不能算保存成功；请主导核查或开发者核查后手工放行）';
    } else if (wasRunning) {
      status = 'pending';
      label = '等待保存确认（尚未回报【进度保存】并停止）';
    } else {
      status = 'stopped';
      label = h ? `保存前已停止（${hbState === 'idle' ? '已空闲' : '离线'}，无需再次保存）` : '保存前从未上线（无需保存确认）';
    }
    const ok = status === 'ok' || status === 'stopped'; // T-024：abnormal 不算成功，必须显式核查放行
    return {
      agent,
      ok,
      status,
      label,
      saved,
      stopped: status === 'ok' || status === 'stopped' || status === 'abnormal',
      heartbeat_state: hbState || 'offline',
      online: onlineNow,
      updated_at: h ? h.updated_at || '' : '',
      updated_ms: hbMs,
    };
  });
  const archived = restoredAfterSave;
  const verifiedEv = verified && verified.save_id === lastSave.save_id ? verified : null;
  const recordedAbnormal = verifiedEv && Array.isArray(verifiedEv.abnormal_agents) ? verifiedEv.abnormal_agents : [];
  const hadAbnormal = entries.some((e) => e.status === 'abnormal') || recordedAbnormal.some((a) => entries.some((e) => e.agent === a));
  // T-024：存在异常结束模型时，自动审查绝不能判「保存成功」；
  //        只有开发者/主导显式核查放行（save_verified.overridden=true）才允许归档，且界面仍显示橙色异常告警而非绿色成功。
  const verifiedNow = !!(verifiedEv && (!hadAbnormal || verifiedEv.overridden));
  for (const e of entries) {
    if (verifiedNow && recordedAbnormal.includes(e.agent)) {
      // 人工核查放行后永久保留异常告警（即使模型恢复上线/会话恢复也不洗白成绿色成功）
      e.status = 'abnormal';
      e.ok = false;
      e.stopped = true;
      e.label = '异常结束（未回报【进度保存】；已人工核查放行，保留异常告警）';
    } else if (verifiedNow && e.status !== 'abnormal' && !e.ok) {
      e.status = 'ok';
      e.label = '已随保存结论归档';
      e.ok = true;
      e.stopped = true;
    } else if (archived && !verifiedNow && e.status === 'pending') {
      e.status = 'stopped';
      e.label = '会话已恢复，上次保存审查归档（未确认保存）';
      e.ok = true;
      e.stopped = true;
    }
  }
  const pending = entries.filter((e) => e.status === 'pending').map((e) => e.agent);
  const abnormalAgents = entries.filter((e) => e.status === 'abnormal').map((e) => e.agent);
  const all_ok = entries.length > 0 && pending.length === 0 && abnormalAgents.length === 0 && entries.every((e) => e.ok);
  const overridden = !!(verifiedNow && verifiedEv && verifiedEv.overridden && abnormalAgents.length > 0);
  return {
    project,
    save_id: lastSave.save_id,
    saved_at: lastSave.saved_at || '',
    saved_ms: saveMs,
    by: lastSave.by || '',
    note: lastSave.note || '',
    total: entries.length,
    ok_count: entries.filter((e) => e.ok).length,
    saved_count: entries.filter((e) => e.saved).length,
    stopped_count: entries.filter((e) => e.stopped).length,
    abnormal_count: abnormalAgents.length,
    abnormal_agents: abnormalAgents,
    pending,
    all_ok,
    verified: verifiedNow,
    verified_at: verifiedNow ? verifiedEv.at || '' : '',
    overridden,
    override_note: overridden ? verifiedEv.note || '' : '',
    archived,
    restored_at: archived ? (restored && restored.at) || '' : '',
    agents: entries,
  };
}

export function buildState() {
  const now = Date.now();
  const shapeAgent = (name, h, taskList) => {
    const age = now - (Number(h.updated_ms) || 0);
    const online = age <= HEARTBEAT_TTL_MS;
    const workingTask = taskList.find((t) => t.owner === name && t.status === 'in_progress');
    const displayState = online ? (workingTask ? 'working' : h.state || 'idle') : 'offline';
    return {
      ...h,
      age_sec: Math.round(age / 1000),
      online,
      display_state: displayState,
      working_task: workingTask ? { id: workingTask.id, title: workingTask.title || '', progress: workingTask.progress || 0 } : null,
      work_desc: workingTask
        ? `正在工作：${workingTask.id} · ${workingTask.title || ''}（${workingTask.progress || 0}%）`
        : h.activity || '',
    };
  };

  // 停止工作 / 离线警示（T-010 v1.4；T-014/T-015 按项目隔离）：
  //   在线 → 不告警；显式 alert 事件（含原因）优先；否则按心跳超时推导原因；
  //   若最后心跳是「【完成度审查确认】→ 终止工作」的正常终局，则不告警。
  const buildWarningsFor = (heartbeats, agentMap, taskList, alertList, projectId, scopeNames = []) => {
    const alertByAgent = new Map(alertList.map((a) => [a.agent, a]));
    const out = [];
    const names = new Set([...Object.keys(heartbeats), ...alertList.map((a) => a.agent), ...scopeNames]);
    for (const name of names) {
      const a = agentMap[name];
      if (a && a.online) continue;
      const ex = alertByAgent.get(name);
      const h = heartbeats[name];
      const graceful = h && h.state === 'idle' && /终止工作|已完成度审查确认/.test(String(h.activity || ''));
      if (graceful && !ex) continue;
      const pending = taskList.filter((t) => t.owner === name && ['assigned', 'in_progress', 'blocked', 'review', 'queued'].includes(t.status)).map((t) => t.id);
      let reason;
      let source;
      let by = '';
      if (ex && ex.reason) {
        reason = ex.reason;
        by = ex.by || '';
        source = 'alert';
      } else if (!h) {
        reason = '从未上线（无心跳记录）';
        source = 'heartbeat';
      } else {
        const ageSec = Math.round((now - (Number(h.updated_ms) || 0)) / 1000);
        reason = `心跳超时：已 ${ageSec} 秒无心跳（最后状态 ${h.state || '—'}：${h.activity || '—'}，最后心跳 ${fmtClock(h.updated_at)}）`;
        source = 'heartbeat';
      }
      out.push({
        agent: name,
        project: projectId,
        reason,
        by,
        source,
        pending_tasks: pending,
        last_state: h ? h.state || '' : '',
        last_activity: h ? h.activity || '' : '',
        last_seen: h ? h.updated_at || '' : '',
      });
    }
    return out;
  };

  /* ---------- 1) 旧版全局（未归属项目）数据：bus/ ---------- */
  const legacyEvents = readEvents('');
  const legacyDerived = deriveState(legacyEvents);
  const legacyHeartbeats = readHeartbeats('');
  const legacyTasks = [...legacyDerived.tasks.values()].sort((a, b) => String(a.id).localeCompare(String(b.id)));
  const agents = {};
  for (const [name, h] of Object.entries(legacyHeartbeats)) agents[name] = shapeAgent(name, h, legacyTasks);
  const legacyAlerts = [...legacyDerived.alerts.values()];
  const warnings = buildWarningsFor(legacyHeartbeats, agents, legacyTasks, legacyAlerts.filter((a) => !a.project), '');

  const allTasks = [...legacyTasks];
  const allMessages = [...legacyDerived.messages];
  const allReports = [...legacyDerived.reports];
  const allLocks = [...legacyDerived.locks.values()];
  const alerts = [...legacyAlerts];
  const controls = {
    ...legacyDerived.controls,
    paused_projects: { ...legacyDerived.controls.paused_projects },
    last_saves: { ...legacyDerived.controls.last_saves },
    save_verified: { ...legacyDerived.controls.save_verified },
  };
  let eventCount = legacyEvents.length;

  /* ---------- 2) 每个项目：只读自己的数据文件夹 data/projects/<pid>/，互不相通 ---------- */
  const agents_by_project = {};
  const warnings_by_project = {};
  const save_review_by_project = {};
  const summons_by_project = {};
  const projects = [];
  for (const pid of listProjectIds()) {
    const events = readEvents(pid);
    if (!events.length && !readProjectMetaFile(pid)) continue;
    eventCount += events.length;
    const d = deriveState(events);
    const metaFile = readProjectMetaFile(pid);
    const pmeta = d.projects.get(pid) || {
      id: pid,
      title: (metaFile && metaFile.title) || pid,
      desc: (metaFile && metaFile.desc) || '',
      status: (metaFile && metaFile.status) || 'active',
      agents: (metaFile && metaFile.agents) || [...DEFAULT_ROSTER_AGENTS],
      lead: (metaFile && metaFile.lead) || DEFAULT_PROJECT_LEAD,
      created_at: (metaFile && metaFile.updated_at) || nowIso(),
      updated_at: (metaFile && metaFile.updated_at) || nowIso(),
      updated_ms: now,
      last_seq: 0,
    };
    const projAgents = Array.isArray(pmeta.agents) && pmeta.agents.length ? pmeta.agents : [...DEFAULT_ROSTER_AGENTS];
    // T-016：主导模型必须是本项目模型成员；否则回退到默认主导模型/首位成员
    const projLead = pmeta.lead && projAgents.includes(pmeta.lead) ? pmeta.lead : (projAgents.includes(DEFAULT_PROJECT_LEAD) ? DEFAULT_PROJECT_LEAD : projAgents[0] || '');
    const ptasks = [...d.tasks.values()]
      .map((t) => ({ ...t, project: t.project || pid }))
      .sort((a, b) => String(a.id).localeCompare(String(b.id)));
    const pmsgs = d.messages.map((m) => ({ ...m, project: m.project || pid }));
    const preps = d.reports.map((r) => ({ ...r, project: r.project || pid }));
    const plocks = [...d.locks.values()].map((l) => ({ ...l, project: l.project || pid }));
    const palerts = [...d.alerts.values()].map((a) => ({ ...a, project: a.project || pid }));

    allTasks.push(...ptasks);
    allMessages.push(...pmsgs);
    allReports.push(...preps);
    allLocks.push(...plocks);
    alerts.push(...palerts);
    Object.assign(controls.paused_projects, d.controls.paused_projects || {});
    Object.assign(controls.last_saves, d.controls.last_saves || {});
    Object.assign(controls.save_verified, d.controls.save_verified || {});
    controls.restores = { ...(controls.restores || {}), ...(d.controls.restores || {}) };
    if (d.controls.summons && d.controls.summons[pid]) {
      controls.summons[pid] = { ...(controls.summons[pid] || {}), ...d.controls.summons[pid] };
    }
    summons_by_project[pid] = (controls.summons && controls.summons[pid]) || {};

    const hbs = readHeartbeats(pid);
    const amap = {};
    for (const [name, h] of Object.entries(hbs)) amap[name] = { ...shapeAgent(name, h, ptasks), project: pid };
    agents_by_project[pid] = amap;
    const pw = buildWarningsFor(hbs, amap, ptasks, palerts, pid, projAgents);
    warnings_by_project[pid] = pw;
    warnings.push(...pw);

    const review = computeSaveReview({
      project: pid,
      agents: projAgents,
      heartbeats: hbs,
      tasks: ptasks,
      reports: preps,
      lastSave: controls.last_saves[pid] || null,
      verified: controls.save_verified[pid] || null,
      restored: (controls.restores && controls.restores[pid]) || null,
      now,
    });
    save_review_by_project[pid] = review;

    const pinfo = controls.paused_projects[pid] || null;
    const done = ptasks.filter((t) => t.status === 'done' || t.status === 'cancelled').length;
    const active = ptasks.filter((t) => ['assigned', 'in_progress', 'blocked', 'review'].includes(t.status)).length;
    const staged = ptasks.filter((t) => t.status === 'staged').length;
    const queued = ptasks.filter((t) => t.status === 'queued').length;
    projects.push({
      ...pmeta,
      agents: projAgents,
      lead: projLead,
      paused: !!pinfo,
      paused_info: pinfo,
      task_count: ptasks.length,
      done_count: done,
      active_count: active,
      staged_count: staged,
      queued_count: queued,
      progress: ptasks.length ? Math.round((done / ptasks.length) * 100) : 0,
      data_dir: projectDataDir(pid),
      events_count: events.length,
    });
  }
  projects.sort((a, b) => String(a.id).localeCompare(String(b.id)));

  // 旧版全局保存审查（不带 project 的 save）
  const rosterModels = readRoster().models || {};
  const legacyAgentNames = [...new Set([...Object.keys(rosterModels), ...Object.keys(legacyHeartbeats), ...DEFAULT_ROSTER_AGENTS])];
  const save_review = computeSaveReview({
    project: '',
    agents: legacyAgentNames,
    heartbeats: legacyHeartbeats,
    tasks: legacyTasks,
    reports: legacyDerived.reports,
    lastSave: controls.last_saves[''] || null,
    verified: controls.save_verified[''] || null,
    restored: (controls.restores && controls.restores['']) || null,
    now,
  });

  // 每个项目各自的最新保存点（data/projects/<pid>/saves/latest.json）+ 全局最新保存点
  const latest_saves = {};
  for (const p of projects) {
    const meta = readLatestSaveMeta(p.id);
    if (meta) latest_saves[p.id] = meta;
  }

  allTasks.sort((a, b) => String(a.id).localeCompare(String(b.id)));
  allMessages.sort((a, b) => tsMs(a.ts) - tsMs(b.ts));
  allReports.sort((a, b) => tsMs(a.ts) - tsMs(b.ts));

  return {
    generated_at: nowIso(),
    generated_ms: now,
    root: ROOT,
    data_dir: DATA_DIR,
    hub: readHubInfo(),
    agents,
    agents_by_project,
    tasks: allTasks,
    messages: allMessages,
    reports: allReports,
    locks: allLocks,
    controls,
    alerts,
    warnings,
    warnings_by_project,
    summons_by_project,
    projects,
    save_review,
    save_review_by_project,
    latest_save: readLatestSaveMeta(''),
    latest_saves,
    roster: ensureRoster(),
    event_count: eventCount,
  };
}
/* ---------------- 保存点 / 一键恢复 / 项目（T-011 v1.5） ---------------- */

export const PENDING_TASK_STATUS = new Set(['assigned', 'in_progress', 'blocked', 'review', 'queued']);

function compactStamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

export function projectSavesDir(project = '') {
  const pid = project ? String(project) : '';
  return pid ? path.join(projectDataDir(pid), 'saves') : SAVES_DIR;
}

export function readLatestSaveMeta(project = '') {
  const pid = project ? String(project) : '';
  const file = pid ? path.join(projectSavesDir(pid), 'latest.json') : LATEST_SAVE_FILE;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

// 唤醒名单：项目文件夹内 wake.json 优先，其次 bus/wake.json（数组或 {agents:[...]}）；restore 一键恢复时只自动拉起名单里的本地端 watcher
export function readWakeTargets(project = '') {
  const pid = project ? String(project) : '';
  const files = [];
  if (pid) files.push(path.join(projectDataDir(pid), 'wake.json'));
  files.push(WAKE_FILE);
  for (const f of files) {
    try {
      const j = JSON.parse(fs.readFileSync(f, 'utf8'));
      const arr = Array.isArray(j) ? j : j && Array.isArray(j.agents) ? j.agents : null;
      if (arr) return arr.map(String).filter(Boolean);
    } catch {
      /* try next */
    }
  }
  return [];
}

// 以独立后台进程挂起 watcher（detached，不阻塞调用方）；带 project 时监听该项目的数据文件夹
// opts.activity：给「主动召唤」拉起 watcher 时写入心跳的固定活动文案（让看板明确显示“已被召唤，等待接管”）
export function spawnWatcher(agent, timeoutSec = 1800, project = '', opts = {}) {
  const args = [path.join(KIT_DIR, 'watch.mjs'), '--agent', String(agent), '--timeout', String(timeoutSec)];
  if (project) args.push('--project', String(project));
  if (opts && opts.activity) args.push('--activity', String(opts.activity));
  if (opts && opts.passive) args.push('--passive');
  const child = spawn(process.execPath, args, {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    env: process.env,
  });
  child.unref();
  return child.pid;
}

// T-026（v2.0.4）：主动召唤其他模型
//   - 目标：具体模型名（逗号/数组）、offline（所有离线成员）、all（除召唤者外全部成员）
//   - 对每个目标：写入专属 kind=summon 消息（其活跃的 watch 会立刻被唤醒）；离线模型默认同时拉起本地 watcher 监听；
//   - 记录 control/summon_agent 事件（看板显示「已召唤，等待上线」）；返回可直接粘贴到对应平台对话的【召唤令】
export function summonAgents(opts = {}) {
  const by = opts.by || opts.from || 'developer';
  const project = opts.project ? String(opts.project) : '';
  const reason = String(opts.reason || '').trim();
  const spawnWatch = opts.spawnWatch !== false && opts.spawnWatch !== 'false';
  if (project && !validProjectId(project)) throw new Error(`非法项目编号: ${project}`);
  const st = buildState();
  const proj = project ? st.projects.find((p) => p.id === project) : null;
  if (project && !proj) throw new Error(`项目不存在: ${project}`);
  const scope = project ? [...(proj.agents || [])] : [...new Set([...(proj ? proj.agents : []), ...DEFAULT_ROSTER_AGENTS, ...Object.keys(st.agents || {})])];
  const hbMap = project ? (st.agents_by_project && st.agents_by_project[project]) || {} : st.agents || {};
  const scopeTasks = project ? st.tasks.filter((t) => (t.project || '') === project) : st.tasks;
  const saveMeta = readLatestSaveMeta(project);
  const raw = opts.agents !== undefined ? opts.agents : opts.to;
  const tokens = raw === undefined || raw === null || raw === '' ? ['offline'] : normalizeAgents(Array.isArray(raw) ? raw : String(raw).split(/[,，、;；\s]+/));
  if (!tokens.length) tokens.push('offline');
  const targets = [];
  for (const tk of tokens) {
    if (tk === 'all' || tk === '*') {
      for (const a of scope) if (a !== by && !targets.includes(a)) targets.push(a);
    } else if (tk === 'offline') {
      for (const a of scope) {
        const h = hbMap[a];
        if (a !== by && !(h && h.online) && !targets.includes(a)) targets.push(a);
      }
    } else if (scope.includes(tk)) {
      if (tk === by && scope.includes(by)) throw new Error(`不能召唤自己（${by}）；请指定其他模型名、offline 或 all`);
      if (!targets.includes(tk)) targets.push(tk);
    } else {
      throw new Error(`模型 ${tk} 不在项目 ${project || '（未指定）'} 的成员列表（${scope.join(', ')}）中`);
    }
  }
  const pFlag = project ? ` --project ${project}` : '';
  const pendingStatus = new Set(['assigned', 'in_progress', 'blocked', 'review', 'queued', 'rework', 'todo']);
  const results = [];
  for (const t of targets) {
    const h = hbMap[t] || null;
    const online = !!(h && h.online);
    const isLead = !!(proj && proj.lead === t);
    const ptasks = scopeTasks.filter((x) => x.owner === t && pendingStatus.has(x.status));
    const hbDesc = online
      ? `在线（${h.display_state || h.state || 'watching'}：${h.activity || '—'}）`
      : h
        ? `离线（最后状态 ${h.state || '—'}：${h.activity || '—'}，最后心跳 ${fmtClock(h.updated_at)}）`
        : '从未上线（无心跳记录）';
    const ctxCmd = project ? `node collab-kit\\bus.mjs context --project ${project}` : 'node collab-kit\\bus.mjs state';
    const text = [
      `【主动召唤${project ? ' · ' + project : ''}】${by} 正在召唤你（${t}）立即回到${project ? '项目 ' + project : '协作体'} 继续协作！`,
      `召唤原因：${reason || '（未填写具体原因，请立刻上线响应并确认任务）'}`,
      `你的身份：${isLead ? '本项目主导模型（LEAD）' : '辅助模型（ASSIST）'} ｜ 平台：${defaultModelName(t)} ｜ 项目目录：${ROOT}`,
      `你当前状态：${hbDesc}`,
      '你名下未完成任务：',
      ptasks.length
        ? ptasks.map((x) => `- ${x.id} · ${x.title || ''}（${x.status} ${x.progress || 0}%）${x.note ? '｜' + x.note : ''}`).join('\n')
        : '（无；请查看收件箱/共享记忆是否需接续，或向主导/开发者确认新任务）',
      `最近保存点：${saveMeta && saveMeta.id ? saveMeta.id + ' @ ' + (saveMeta.saved_at || '—') : '（暂无）'}`,
      '请立即按顺序执行：',
      `1) 看收件箱：node collab-kit\\bus.mjs inbox --agent ${t}${pFlag}`,
      `2) 读项目上下文与规则：${ctxCmd}；${isLead ? `主导提示词 prompts（主导模型提示词）/LEAD_PROMPT_${t}.md` : `辅助规则 prompts（辅助模型提示词）/KICKOFF_${project || 'P-1'}_${t}.md（如存在）与 STATE.md`}`,
      `3) 写心跳并接续任务：node collab-kit\\bus.mjs heartbeat --agent ${t}${pFlag} --state working --activity "响应主动召唤：接续任务"`,
      `4) 处理完成后重新挂起监听：node collab-kit\\watch.mjs --agent ${t}${pFlag} --timeout 1800`,
      `5) 原因/优先级不清楚 → bus.mjs send --from ${t} --to ${by === 'developer' ? 'all' : by}${pFlag} --kind question --needs-reply --text "..."`,
    ].join('\n');
    const msg = appendEvent({ type: 'message', from: by, to: t, kind: 'summon', requires_reply: true, ...(project ? { project } : {}), text });
    let watcherPid = 0;
    let watcherError = '';
    if (!online && spawnWatch) {
      try {
        const act = `📣 已被主动召唤（by ${by}${reason ? '：' + reason.slice(0, 30) : ''}），等待接管监听`;
        watcherPid = spawnWatcher(t, opts.timeoutSec || 1800, project, { activity: act, passive: true });
      } catch (err) {
        watcherError = err && err.message ? err.message : String(err);
      }
    }
    results.push({
      agent: t,
      was_online: online,
      role: isLead ? 'lead' : 'assist',
      pending_tasks: ptasks.map((x) => x.id),
      message_id: msg.id,
      watcher_spawned: !!watcherPid,
      watcher_pid: watcherPid || null,
      watcher_error: watcherError,
      prompt: text,
    });
  }
  if (targets.length) {
    appendEvent({
      type: 'control', action: 'summon_agent', by, from: by,
      ...(project ? { project } : {}),
      agents: targets,
      reason,
      via: opts.via || 'bus',
      watchers: results.filter((r) => r.watcher_spawned).map((r) => ({ agent: r.agent, pid: r.watcher_pid })),
    });
  }
  return { ok: true, project, by, reason, agents: targets, results };
}

// 开发者「保存任务」：写快照（项目数据文件夹内 saves/）+ 暂停自动派发 + 广播【保存进度】给所有模型收工；
//   随后由「保存任务审查」(checkSaveReview / autoVerifySaves) 核对所有模型是否都已保存并停止运作。
export function saveProgress(opts = {}) {
  const by = opts.by || 'developer';
  const note = opts.note || '';
  const project = opts.project ? String(opts.project) : '';
  if (project && !validProjectId(project)) throw new Error(`非法项目编号: ${project}`);
  ensureDirs(project);
  const dir = projectSavesDir(project);
  fs.mkdirSync(dir, { recursive: true });
  const st = buildState();
  if (project && !st.projects.some((p) => p.id === project)) throw new Error(`项目不存在: ${project}`);
  const scopedTasks = project ? st.tasks.filter((t) => (t.project || '') === project) : st.tasks;
  const id = 'save-' + compactStamp() + '-' + String(Date.now() % 1000).padStart(3, '0');
  const pending = scopedTasks.filter((t) => PENDING_TASK_STATUS.has(t.status));
  const staged = scopedTasks.filter((t) => t.status === 'staged');
  const scopeAgents = project ? st.agents_by_project[project] || {} : st.agents;
  const scopeWarnings = project ? st.warnings_by_project[project] || [] : st.warnings;
  const snapshot = {
    id,
    project,
    saved_at: nowIso(),
    saved_ms: Date.now(),
    by,
    note,
    event_count: st.event_count,
    controls: st.controls,
    projects: project ? st.projects.filter((p) => p.id === project) : st.projects,
    agents: scopeAgents,
    locks: project ? st.locks.filter((l) => l.project === project) : st.locks,
    pending_tasks: pending,
    staged_tasks: staged,
    tasks: scopedTasks,
  };
  const file = path.join(dir, `${id}.json`);
  atomicWrite(file, JSON.stringify(snapshot, null, 2));
  const meta = {
    id,
    project,
    file,
    saved_at: snapshot.saved_at,
    by,
    note,
    tasks_total: scopedTasks.length,
    pending: pending.map((t) => t.id),
    staged: staged.map((t) => t.id),
    warnings: scopeWarnings,
  };
  atomicWrite(path.join(dir, 'latest.json'), JSON.stringify(meta, null, 2));
  // 兼容旧字段：项目保存不再写全局 latest.json；只有全局保存才写
  appendEvent({ type: 'control', action: 'save_progress', save_id: id, by, note, from: by, ...(project ? { project } : {}), tasks_total: scopedTasks.length, pending: meta.pending });
  appendEvent({ type: 'control', action: 'pause_dispatch', by, reason: `保存任务（${id}）`, from: by, ...(project ? { project } : {}) });
  const pFlag = project ? ` --project ${project}` : '';
  const lines = pending.length
    ? pending.map((t) => `- ${t.id} · ${t.title || ''}（负责人 ${t.owner || '—'}，${t.status} ${t.progress}%）`).join('\n')
    : '（当前没有未终结任务）';
  const stagedLine = staged.length ? `\n暂存待发布（不会被派发，恢复后由开发者决定发布）：${staged.map((t) => `${t.id}(${t.owner || '—'})`).join(', ')}` : '';
  const msgText = [
    `【保存进度${project ? ' · ' + project : ''}】开发者已保存任务，请所有模型立即保存当前进度并收工（随后进行保存任务审查，核对每个模型是否都已保存并停止运作）：`,
    lines + stagedLine,
    '请按顺序执行：',
    `1) 更新自己名下任务保存点：bus.mjs task --id <T-xxx> --status in_progress|blocked --progress N --note "保存点：<做到哪、下一步做什么>"${pFlag}`,
    `2) 写一条阶段汇报：bus.mjs report --from <你> --task <T-xxx> --text "【进度保存】已完成：…；未完成：…；下一步：…"${pFlag}`,
    `3) 心跳置空闲：bus.mjs heartbeat --agent <你> --state idle --activity "已保存进度，等待一键恢复"${pFlag}`,
    '4) 结束本会话，不再挂 watch。开发者查看保存审查确认全部模型已保存并停止后，会收到「保存成功」提示；下次「一键恢复任务」时会广播【恢复任务】并重新派发。',
  ].join('\n');
  appendEvent({ type: 'message', from: 'system', to: 'all', kind: 'save', requires_reply: true, ...(project ? { project } : {}), text: msgText });
  return { ok: true, id, project, file, saved_at: snapshot.saved_at, pending: meta.pending, staged: meta.staged, tasks_total: meta.tasks_total };
}

// 开发者「一键恢复任务」：记录恢复事件 + 恢复自动派发 + 广播【恢复任务】给所有模型（含未完成任务与保存点）+ 立即尝试派发队列
export function restoreSession(opts = {}) {
  const by = opts.by || 'developer';
  const project = opts.project ? String(opts.project) : '';
  if (project && !validProjectId(project)) throw new Error(`非法项目编号: ${project}`);
  const saveId = opts.saveId || '';
  const dir = projectSavesDir(project);
  let snap = null;
  if (saveId) {
    try {
      snap = JSON.parse(fs.readFileSync(path.join(dir, `${saveId}.json`), 'utf8'));
    } catch {
      snap = null;
    }
  } else {
    const meta = readLatestSaveMeta(project);
    if (meta && meta.id) {
      try {
        snap = JSON.parse(fs.readFileSync(path.join(dir, `${meta.id}.json`), 'utf8'));
      } catch {
        snap = meta;
      }
    }
  }
  const st = buildState();
  const scopedTasks = project ? st.tasks.filter((t) => (t.project || '') === project) : st.tasks;
  const pending = scopedTasks.filter((t) => PENDING_TASK_STATUS.has(t.status));
  const staged = scopedTasks.filter((t) => t.status === 'staged');
  appendEvent({ type: 'control', action: 'restore_session', by, save_id: snap ? snap.id || '' : '', from: by, ...(project ? { project } : {}) });
  appendEvent({ type: 'control', action: 'resume_dispatch', by, reason: `一键恢复任务${snap ? '（' + (snap.id || '') + '）' : ''}`, from: by, ...(project ? { project } : {}) });
  const pFlag = project ? ` --project ${project}` : '';
  const lines = pending.length
    ? pending.map((t) => `- ${t.id} · ${t.title || ''}（负责人 ${t.owner || '—'}，${t.status} ${t.progress}%）${t.note ? '｜' + t.note : ''}`).join('\n')
    : '（当前没有未终结任务；暂存任务可用 bus.mjs release --all 或看板「📦 发布暂存任务」发布）';
  const stagedLine = staged.length ? `\n暂存待发布任务（开发者确认后再发布）：${staged.map((t) => `${t.id}(${t.owner || '—'})`).join(', ')}` : '';
  const msgText = [
    `【恢复任务${project ? ' · ' + project : ''}】开发者一键恢复（${by}${snap ? '，保存点 ' + (snap.id || '') + ' @ ' + (snap.saved_at || '—') : '，无保存点'}）。所有模型请立即恢复工作：`,
    '当前未完成任务：',
    lines + stagedLine,
    '请按顺序执行：',
    `1) 读 bus.mjs context --project ${project || 'P-x'} 与 bus.mjs tail --lines 20${pFlag}，确认自己名下任务与最新保存点（note / report 里的【进度保存】）。`,
    `2) 接续自己名下的任务：bus.mjs task --id <T-xxx> --owner <你> --status in_progress --progress N --note "恢复：从保存点继续"${pFlag}；已完成的直接交付 review。`,
    `3) 重新挂起监听：node collab-kit/watch.mjs --agent <你>${pFlag} --timeout 1800。`,
    '4) 阻塞或缺信息 → bus.mjs report / send --needs-reply。自动派发已恢复。',
  ].join('\n');
  appendEvent({ type: 'message', from: 'system', to: 'all', kind: 'resume', requires_reply: true, ...(project ? { project } : {}), text: msgText });
  const dispatched = autoDispatch();
  return {
    ok: true,
    project,
    save_id: snap ? snap.id || '' : '',
    pending: pending.map((t) => t.id),
    staged: staged.map((t) => t.id),
    dispatched: dispatched.map((d) => ({ id: d.id, owner: d.owner })),
  };
}

// T-015：保存任务审查（手动检查 / 出具保存成功结论）。全部模型已保存并停止 → 追加 save_verified 控制事件（幂等）。
export function checkSaveReview(project = '') {
  const pid = project ? String(project) : '';
  if (pid && !validProjectId(pid)) throw new Error(`非法项目编号: ${pid}`);
  let st = buildState();
  let r = pid ? st.save_review_by_project[pid] : st.save_review;
  if (pid && !st.projects.some((p) => p.id === pid)) throw new Error(`项目不存在: ${pid}`);
  if (!r) return { ok: false, verified: false, project: pid, error: '尚无保存点（先执行 save）', pending: [], agents: [] };
  if (r.archived) return { ok: r.all_ok, ...r, just_verified: false };
  if (r.abnormal_count > 0 && !r.verified) {
    return { ok: false, ...r, just_verified: false, error: `存在 ${r.abnormal_count} 个异常结束模型（${r.abnormal_agents.join(', ')}），不能自动判定保存成功；请主导核查后用 save-ack 手工放行` };
  }
  if (!r.all_ok || r.verified) return { ok: r.all_ok, ...r, just_verified: false };
  appendEvent({ type: 'control', action: 'save_verified', save_id: r.save_id, by: 'system', from: 'system', ...(pid ? { project: pid } : {}) });
  writeReports();
  st = buildState();
  r = pid ? st.save_review_by_project[pid] : st.save_review;
  return { ok: true, ...r, just_verified: true };
}

// T-024：存在异常结束模型时，人工核查后显式放行（记录 save_verified.overridden=true；界面仍显示橙色异常告警，不弹绿色成功）
export function ackSaveAbnormal(opts = {}) {
  const project = opts.project ? String(opts.project) : '';
  if (project && !validProjectId(project)) throw new Error(`非法项目编号: ${project}`);
  const by = opts.by || 'developer';
  const note = opts.note || '';
  const st = buildState();
  const r = project ? st.save_review_by_project[project] : st.save_review;
  if (!r || !r.save_id) throw new Error('尚无保存点，无需放行');
  if (r.verified) return { ok: true, ...r, just_acknowledged: false };
  if (r.pending.length) throw new Error(`仍有模型等待确认保存：${r.pending.join(', ')}（请先等待它们响应或超时判异常）`);
  if (!r.abnormal_count) throw new Error('当前没有异常结束模型需要放行');
  appendEvent({
    type: 'control', action: 'save_verified', save_id: r.save_id, by, from: by,
    overridden: true, note, abnormal_agents: r.abnormal_agents,
    ...(project ? { project } : {}),
  });
  writeReports();
  const ns = buildState();
  const nr = project ? ns.save_review_by_project[project] : ns.save_review;
  return { ok: true, ...nr, just_acknowledged: true };
}

// 自动审查（hub tick 调用）：全局 + 每个项目各自检查；全部模型保存并停止后自动记录 save_verified → 看板弹「保存成功」再消失
// T-024：存在 abnormal 模型时 all_ok=false，绝不会自动判保存成功。
export function autoVerifySaves() {
  const st = buildState();
  const out = [];
  if (st.save_review && st.save_review.all_ok && !st.save_review.verified && !st.save_review.archived) {
    const x = checkSaveReview('');
    if (x.just_verified) out.push({ project: '', save_id: x.save_id });
  }
  for (const p of st.projects) {
    const r = st.save_review_by_project && st.save_review_by_project[p.id];
    if (r && r.all_ok && !r.verified && !r.archived) {
      const x = checkSaveReview(p.id);
      if (x.just_verified) out.push({ project: p.id, save_id: x.save_id });
    }
  }
  return out;
}

/* ---------------- 文本渲染 ---------------- */

export function fmtClock(ts) {
  try {
    const d = new Date(ts);
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  } catch {
    return String(ts || '');
  }
}

export function ago(ms) {
  const s = Math.max(0, Math.round((Date.now() - (Number(ms) || 0)) / 1000));
  if (s < 60) return `${s} 秒前`;
  if (s < 3600) return `${Math.floor(s / 60)} 分钟前`;
  return `${Math.floor(s / 3600)} 小时前`;
}

function oneLine(text, max = 90) {
  const t = String(text || '')
    .replace(/\r?\n/g, ' ⏎ ')
    .replace(/\|/g, '\\|')
    .trim();
  return t.length > max ? t.slice(0, max) + '…' : t;
}

const AGENT_STATE_EMOJI = { watching: '🟢', working: '🔵', idle: '⚪' };

export function renderLiveReport(state) {
  const L = [];
  L.push('# 实时协作汇报 · LIVE REPORT');
  L.push('');
  L.push(`> 自动生成：${state.generated_at} ｜ 事件总数：${state.event_count} ｜ 数据源：\`bus/events.jsonl\` ｜ 实时看板：${state.hub?.url || '（Hub 未运行，见 docs/REALTIME_BUS_v1.0.md）'}`);
  L.push('');

  L.push('## 一、在线状态（心跳，每 10 秒一次，35 秒内有效）');
  L.push('');
  L.push('| 智能体 | 状态 | 当前活动 | 最后心跳 |');
  L.push('| :--- | :--- | :--- | :--- |');
  const agentNames = Object.keys(state.agents);
  if (!agentNames.length) L.push('| — | ⚫ 未上线 | 无心跳记录 | — |');
  for (const name of agentNames.sort()) {
    const a = state.agents[name];
    const st = a.online ? `${AGENT_STATE_EMOJI[a.state] || '⚪'} ${a.state}` : `⚫ 离线（${a.state}）`;
    L.push(`| **${name}** | ${st} | ${oneLine(a.work_desc || a.activity || '—', 60)} | ${ago(a.updated_ms)} |`);
  }
  L.push('');

  L.push('## 二、任务看板（进度总览）');
  L.push('');
  const tasks = state.tasks;
  const done = tasks.filter((t) => t.status === 'done').length;
  const cancelled = tasks.filter((t) => t.status === 'cancelled').length;
  const pct = tasks.length ? Math.round((done / tasks.length) * 100) : 0;
  L.push(`**总进度：${done}/${tasks.length} 已完成（${pct}%）${cancelled ? `；⛔ 已终止 ${cancelled} 项` : ''}**`);
  L.push('');
  L.push('| 任务 | 名称 | 负责人 | 状态 | 进度 | 最近更新 | 备注 |');
  L.push('| :--- | :--- | :--- | :--- | :---: | :--- | :--- |');
  if (!tasks.length) L.push('| — | 暂无任务 | — | — | — | — | — |');
  for (const t of tasks) {
    const s = TASK_STATUS[t.status] || TASK_STATUS.todo;
    L.push(`| **${t.id}** | ${oneLine(t.title, 34)} | ${t.owner || '—'} | ${s.emoji} ${s.label} | ${t.progress}% | ${fmtClock(t.updated_at)} | ${oneLine(t.note || '', 40)} |`);
  }
  L.push('');

  L.push('## 三、阶段汇报（给用户）');
  L.push('');
  const reps = state.reports.slice(-8).reverse();
  if (!reps.length) L.push('- （暂无）');
  for (const r of reps) {
    L.push(`- **[${fmtClock(r.ts)}] ${r.from || 'system'}**${r.task ? `（${r.task}）` : ''}：${String(r.text || '').replace(/\r?\n/g, '\n  ')}`);
  }
  L.push('');

  L.push('## 四、最新消息（最近 10 条）');
  L.push('');
  L.push('| 时间 | 发 → 收 | 类型 | 任务 | 摘要 |');
  L.push('| :--- | :--- | :--- | :--- | :--- |');
  const msgs = state.messages.slice(-10).reverse();
  if (!msgs.length) L.push('| — | — | — | — | （暂无消息） |');
  for (const m of msgs) {
    const kind = `${m.kind || 'message'}${m.requires_reply ? ' ❗需回复' : ''}`;
    L.push(`| ${fmtClock(m.ts)} | ${m.from} → ${m.to} | ${kind} | ${m.task || '—'} | ${oneLine(m.text, 60)} |`);
  }
  L.push('');

  L.push('## 五、文件锁（进行中）');
  L.push('');
  if (!state.locks.length) L.push('- 无');
  for (const l of state.locks) {
    L.push(`- \`${l.file}\` ｜ 持有者：**${l.owner}** ｜ 任务：${l.task || '—'} ｜ 剩余约 ${Math.max(0, Math.round((l.expires_ms - Date.now()) / 1000))} 秒`);
  }
  L.push('');

  L.push('## 六、阻塞 / 待用户裁决');
  L.push('');
  const blockers = state.messages.filter((m) => ['blocker', 'decision'].includes(m.kind));
  if (!blockers.length) L.push('- 无');
  for (const b of blockers.slice(-5)) {
    L.push(`- **[${fmtClock(b.ts)}] ${b.from}**（${b.kind}）：${oneLine(b.text, 140)}`);
  }
  L.push('');

  L.push('## 七、模型优势画像（用户维护，供 LEAD 派活调用，详见 `roster/ROSTER.md`）');
  L.push('');
  const rmodels = state.roster && state.roster.models ? Object.entries(state.roster.models) : [];
  if (!rmodels.length) L.push('- （尚未初始化：运行 `node collab-kit/bus.mjs profile init`）');
  for (const [name, m] of rmodels) {
    const filled = rosterFilled(m);
    L.push(
      `- **${name}**（${m.display_name || name}）${filled ? '' : '⚠ 待用户填写'}：优势 ${filled ? joinList(m.strengths) : '—'} ｜ 最适合 ${joinList(m.best_for)} ｜ 避免 ${joinList(m.avoid)}${m.notes ? ' ｜ ' + oneLine(m.notes, 40) : ''}`
    );
  }
  L.push('');
  L.push('## 八、开发者控制与停止工作警示（v1.4）');
  L.push('');
  const ctrl = state.controls || {};
  L.push(`- 自动派发：${ctrl.dispatch_paused ? `⏸ 已暂停（by ${ctrl.dispatch_paused_by || '—'}：${ctrl.dispatch_paused_reason || '—'} @ ${fmtClock(ctrl.dispatch_paused_at)}）` : '▶ 运行中'}`);
  const pausedProj = Object.values(ctrl.paused_projects || {});
  if (pausedProj.length) L.push(`- 按项目暂停自动派发：${pausedProj.map((x) => `${x.project}（by ${x.by || '—'}：${x.reason || '—'} @ ${fmtClock(x.at)}）`).join('；')}`);
  if (!state.warnings || !state.warnings.length) {
    L.push('- 停止工作警示：无');
  } else {
    for (const w of state.warnings) {
      L.push(`- ⚠ **${w.agent} 已停止工作**：${w.reason}${w.by ? `（发布者：${w.by}）` : ''}${w.pending_tasks && w.pending_tasks.length ? ` ｜ 未完成任务：${w.pending_tasks.join(', ')}` : ''}`);
    }
  }
  const stagedCount = state.tasks.filter((t) => t.status === 'staged').length;
  if (stagedCount) L.push(`- 📦 暂存待发布任务：${stagedCount} 条（bus.mjs release --all 或看板「📦 发布暂存任务」）`);
  L.push('');
  L.push('## 九、项目列表与保存点（v1.5 / T-011）');
  L.push('');
  if (!state.projects || !state.projects.length) {
    L.push('- 暂无项目：node collab-kit/bus.mjs project create --id P-1 --title "..." --desc "..."');
  } else {
    for (const p of state.projects) {
      L.push(`- **${p.id} · ${p.title || ''}**（${p.status || 'active'}，${p.done_count}/${p.task_count} 完成 ${p.progress}%${p.active_count ? '，进行中 ' + p.active_count : ''}${p.queued_count ? '，排队 ' + p.queued_count : ''}${p.staged_count ? '，暂存 ' + p.staged_count : ''}${p.paused ? '，⏸ 派发已暂停' : ''}）｜ 模型列表：${(p.agents || []).join(', ') || '—'}${p.desc ? '：' + oneLine(p.desc, 60) : ''}`);
    }
  }
  const ls = state.latest_save;
  if (ls) {
    L.push(`- 最近保存点：${ls.id} @ ${ls.saved_at}（by ${ls.by || '—'}${ls.note ? '：' + ls.note : ''}）｜ 未完成任务：${ls.pending && ls.pending.length ? ls.pending.join(', ') : '无'} ｜ 暂存：${ls.staged && ls.staged.length ? ls.staged.join(', ') : '无'}`);
  } else {
    L.push('- 最近保存点：无（bus.mjs save 或看板「💾 保存任务」）');
  }
  L.push('');
  L.push('---');
  L.push('_本文件由 `collab-kit` 自动刷新；实时看板页面由 `hub.mjs` 提供（默认 http://127.0.0.1:47823/）。请勿手工编辑。_');
  return L.join('\n') + '\n';
}

export function writeReports() {
  const state = buildState();
  atomicWrite(STATE_JSON, JSON.stringify(state, null, 2));
  atomicWrite(LIVE_REPORT_MD, renderLiveReport(state));
  return state;
}

export function formatInboxMessage(e) {
  const head = `[seq ${e.seq} | ${fmtClock(e.ts)} | ${e.from} → ${e.to} | kind=${e.kind || 'message'}${e.task ? ` | task=${e.task}` : ''}${e.requires_reply ? ' | 需回复' : ''}]`;
  return `${head}\n${String(e.text || '').trim()}\n---`;
}

export function summarizeEvent(e) {
  switch (e.type) {
    case 'message':
      return `#${e.seq} ${fmtClock(e.ts)} [msg] ${e.from}→${e.to} (${e.kind || 'message'}${e.task ? '/' + e.task : ''}${e.requires_reply ? ',需回复' : ''}): ${oneLine(e.text, 70)}`;
    case 'task':
      return `#${e.seq} ${fmtClock(e.ts)} [task] ${e.id} → ${e.status || ''} ${e.progress !== undefined ? e.progress + '%' : ''} ${e.owner ? '(' + e.owner + ')' : ''} ${oneLine(e.note || e.title || '', 50)}`;
    case 'report':
      return `#${e.seq} ${fmtClock(e.ts)} [report] ${e.from || ''}: ${oneLine(e.text, 70)}`;
    case 'lock':
      return `#${e.seq} ${fmtClock(e.ts)} [lock] ${e.file} by ${e.owner} (${e.task || ''})`;
    case 'unlock':
      return `#${e.seq} ${fmtClock(e.ts)} [unlock] ${e.file} by ${e.owner}`;
    case 'control':
      return `#${e.seq} ${fmtClock(e.ts)} [control] ${e.action || ''} ${e.id || e.agent || ''} by ${e.by || ''}${e.reason ? '：' + oneLine(e.reason, 50) : ''}`;
    default:
      return `#${e.seq} ${fmtClock(e.ts)} [${e.type || '?'}] ${oneLine(JSON.stringify(e), 80)}`;
  }
}