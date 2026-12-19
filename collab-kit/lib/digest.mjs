// collab-kit/lib/digest.mjs
// T-002（Doubao）Context Bundle 生成器（零依赖，Node >= 18）
// 导出: buildDigest({ root, task, question, maxFiles, maxLinesPerFile, maxTotalLines }) -> string
// 设计目标：给"无本地读盘权限的智能体（ChatGPT 网页版等）"一份最小但够用的上下文：
//   ① 项目总目标（1 句）  ② 当前任务卡  ③ 相关文件清单（≤10 个核心切片）  ④ 需要回答的 1~3 个问题

import fs from 'node:fs';
import path from 'node:path';

function nowIso(d = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  const ah = pad(Math.floor(Math.abs(off) / 60));
  const am = pad(Math.abs(off) % 60);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${sign}${ah}:${am}`;
}

function safeRead(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

function toArray(v) {
  if (!v) return [];
  if (Array.isArray(v)) return v.filter(Boolean).map(String);
  return String(v)
    .split(/[,，、;；]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** 读取 root 下 bus/events.jsonl 并派生任务表（只取 task 事件，upsert 语义） */
function readTasks(root) {
  const raw = safeRead(path.join(root, 'bus', 'events.jsonl'));
  const tasks = new Map();
  if (!raw) return tasks;
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let e;
    try {
      e = JSON.parse(line);
    } catch {
      continue;
    }
    if (!e || e.type !== 'task' || !e.id) continue;
    const cur =
      tasks.get(e.id) ||
      { id: e.id, title: '', owner: '', status: 'todo', progress: 0, note: '', desc: '', acceptance: '', inputs: [], files: [], priority: 3 };
    for (const k of ['title', 'owner', 'status', 'progress', 'note', 'desc', 'acceptance', 'inputs', 'files', 'priority']) {
      if (e[k] !== undefined && e[k] !== null && e[k] !== '') cur[k] = e[k];
    }
    tasks.set(e.id, cur);
  }
  return tasks;
}

/** 从 STATE.md 提取项目名 / 当前阶段（缺省回退到目录名） */
function readProject(root) {
  const raw = safeRead(path.join(root, 'STATE.md')) || '';
  const pick = (re) => {
    const m = raw.match(re);
    return m ? m[1].replace(/\*\*/g, '').replace(/`/g, '').trim() : '';
  };
  const project = pick(/^-\s*\*\*(?:Project|项目名称?)\*\*:\s*(.+)$/im) || path.basename(root);
  const phase = pick(/^-\s*\*\*Current Phase\*\*:\s*(.+)$/im) || '';
  const round = pick(/^-\s*\*\*Current Round\*\*:\s*(.+)$/im) || '';
  return { project, phase, round };
}

function splitQuestions(question) {
  const q = String(question || '').trim();
  if (!q) return [];
  return q
    .split(/\r?\n+|；(?=\S)|;\s+(?=\S)/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 3);
}

function fenceFor(content) {
  // 内容含 ``` 时改用 4 个反引号围栏，避免正文里的代码围栏把切片截断
  return /```/.test(content) ? '````' : '```';
}

/**
 * @param {{ root: string, task?: string, question?: string, maxFiles?: number, maxLinesPerFile?: number, maxTotalLines?: number }} opts
 * @returns {string}
 */
export function buildDigest(opts = {}) {
  const root = path.resolve(opts.root || process.cwd());
  const maxFiles = Math.max(1, Math.min(10, Number(opts.maxFiles) || 10));
  const maxLinesPerFile = Math.max(5, Number(opts.maxLinesPerFile) || 60);
  const maxTotalLines = Math.max(20, Number(opts.maxTotalLines) || 360);

  const { project, phase, round } = readProject(root);
  const tasks = readTasks(root);
  const taskId = opts.task ? String(opts.task).trim() : '';
  const task = taskId ? tasks.get(taskId) : null;

  const L = [];
  L.push('=== COLLAB CONTEXT BUNDLE（digest）===');
  L.push(`生成时间: ${nowIso()}`);
  L.push(`工作目录: ${root}`);
  L.push('');

  // ① 项目总目标
  L.push('## ① 项目总目标（1 句）');
  L.push(`${project}${phase ? ` ｜ 当前阶段：${phase}` : ''}${round ? ` ｜ 轮次：${round}` : ''}`);
  L.push('');

  // ② 当前任务卡
  L.push('## ② 当前任务卡');
  if (task) {
    L.push(`- 任务: ${task.id} · ${task.title || '（未命名）'}`);
    L.push(`- 负责人: ${task.owner || '—'} ｜ 状态: ${task.status}（${task.progress || 0}%）｜ 优先级: P${task.priority || 3}`);
    if (task.desc) L.push(`- 目标: ${task.desc}`);
    if (task.acceptance) L.push(`- 验收标准: ${task.acceptance}`);
    if (toArray(task.inputs).length) L.push(`- 输入文件: ${toArray(task.inputs).join(', ')}`);
    if (toArray(task.files).length) L.push(`- 允许改动文件(Target-Files): ${toArray(task.files).join(', ')}`);
    if (task.note) L.push(`- 最新备注: ${task.note}`);
  } else if (taskId) {
    L.push(`- （任务板上未找到 ${taskId}；当前任务一览如下）`);
  } else {
    L.push('- （未指定 --task；当前任务一览如下）');
  }
  if (!task) {
    if (!tasks.size) L.push('- （任务板为空）');
    for (const t of [...tasks.values()].sort((a, b) => String(a.id).localeCompare(String(b.id)))) {
      L.push(`  - ${t.id} [${t.status} ${t.progress || 0}%] ${t.owner || '—'} · ${t.title || ''}`);
    }
  }
  L.push('');

  // ③ 相关文件清单（≤10 个核心切片）
  const candidates = [];
  if (task) {
    candidates.push(...toArray(task.inputs), ...toArray(task.files));
  }
  if (!candidates.length) {
    candidates.push('STATE.md', 'roster/ROSTER.md', 'docs/COLLAB_PROTOCOL_v1.0.md');
  }
  const seen = new Set();
  const picked = [];
  for (const c of candidates) {
    const rel = String(c).replace(/\\/g, '/');
    if (seen.has(rel)) continue;
    seen.add(rel);
    const abs = path.resolve(root, rel);
    const rootWithSep = root.endsWith(path.sep) ? root : root + path.sep;
    if (!abs.startsWith(rootWithSep)) continue; // 只允许工作目录内文件
    let st;
    try {
      st = fs.statSync(abs);
    } catch {
      continue;
    }
    if (!st.isFile()) continue;
    picked.push({ rel, abs, size: st.size });
    if (picked.length >= maxFiles) break;
  }

  L.push(`## ③ 相关文件清单（最多 ${maxFiles} 个核心切片）`);
  if (!picked.length) {
    L.push('- （未找到可用的相关文件；如需会诊请让用户在任务卡 inputs/files 里补充文件路径）');
  } else {
    let usedLines = 0;
    let idx = 0;
    for (const f of picked) {
      if (usedLines >= maxTotalLines) {
        L.push(`- （已达总切片预算 ${maxTotalLines} 行，其余文件请按需单独提供）`);
        break;
      }
      idx += 1;
      const content = safeRead(f.abs);
      if (content === null) continue;
      const lines = content.replace(/\r\n/g, '\n').split('\n');
      const budget = Math.min(maxLinesPerFile, maxTotalLines - usedLines);
      const slice = lines.slice(0, budget).join('\n');
      usedLines += Math.min(lines.length, budget);
      const truncated = lines.length > budget;
      const fence = fenceFor(slice);
      L.push('');
      L.push(`### ${idx}) ${f.rel} （${truncated ? `前 ${budget} 行 / 共 ${lines.length} 行` : `全文 ${lines.length} 行`}，${f.size} 字节）`);
      L.push(`${fence}text`);
      L.push(slice);
      if (fence.length === 4) L.push('````');
      else L.push('```');
    }
  }
  L.push('');

  // ④ 需要回答的问题
  const qs = splitQuestions(opts.question);
  L.push('## ④ 需要你回答的问题（1~3 个）');
  if (!qs.length) {
    L.push('1. 请针对「② 当前任务卡」给出：你的结论 / 风险点 / 建议的下一步（≤5 行）。');
  } else {
    qs.forEach((q, i) => L.push(`${i + 1}. ${q}`));
  }
  L.push('');
  L.push('---');
  L.push('回答要求：直接给结论与依据；不可引用本包之外的未知文件内容。若你的输出需要落盘，请整条包在 <<<COLLAB-BEGIN>>> … <<<COLLAB-END>>> 内并在第一行写 FILE: 相对路径。');

  return L.join('\n') + '\n';
}