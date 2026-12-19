// collab-kit/lib/fsutil.mjs
// 跨平台协同 CLI 文件系统工具（零依赖，Node >= 18）

import fs from 'node:fs';
import path from 'node:path';

const sleepSync = (ms) => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
};

/**
 * 原子写文件：先写入同目录临时文件，再 rename 覆盖目标路径。
 * 针对 Windows 偶发杀毒/索引 EPERM/EBUSY 提供短暂重试。
 */
export function atomicWrite(file, content) {
  const abs = path.resolve(file);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  const tmp = `${abs}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, content, 'utf8');

  let lastErr;
  for (let i = 0; i < 6; i++) {
    try {
      fs.renameSync(tmp, abs);
      return abs;
    } catch (err) {
      lastErr = err;
      if (err && (err.code === 'EPERM' || err.code === 'EBUSY') && i < 5) {
        sleepSync(20 * (i + 1));
        continue;
      }
      try {
        if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
      } catch {
        /* ignore cleanup error */
      }
      throw err;
    }
  }
  throw lastErr;
}

/**
 * 安全读取 JSON 文件；文件不存在或解析失败时返回 fallback。
 */
export function readJsonSafe(file, dflt = null) {
  try {
    const raw = fs.readFileSync(file, 'utf8');
    return JSON.parse(raw);
  } catch {
    return dflt;
  }
}

/**
 * 解析工作区根路径：优先显式参数 -> COLLAB_ROOT 环境变量 -> 向上查找 STATE.md / bus / collab-kit -> cwd。
 */
export function resolveRoot(explicitRoot) {
  if (explicitRoot) return path.resolve(explicitRoot);
  if (process.env.COLLAB_ROOT) return path.resolve(process.env.COLLAB_ROOT);
  let cur = path.resolve(process.cwd());
  for (let i = 0; i < 8; i++) {
    if (
      fs.existsSync(path.join(cur, 'STATE.md')) ||
      fs.existsSync(path.join(cur, 'bus', 'events.jsonl')) ||
      fs.existsSync(path.join(cur, 'collab-kit', 'collab.mjs'))
    ) {
      return cur;
    }
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return path.resolve(process.cwd());
}

/**
 * 读取并解析根目录下的 STATE.md。
 */
export function readState(root = resolveRoot()) {
  const statePath = path.join(path.resolve(root), 'STATE.md');
  if (!fs.existsSync(statePath)) {
    return {
      exists: false,
      path: statePath,
      lastUpdated: '',
      lastActor: '',
      nextActor: '',
      currentRound: '',
      currentPhase: '',
      raw: '',
    };
  }
  const raw = fs.readFileSync(statePath, 'utf8');
  const pick = (re) => {
    const m = raw.match(re);
    return m ? m[1].replace(/\*\*/g, '').replace(/`/g, '').trim() : '';
  };

  return {
    exists: true,
    path: statePath,
    lastUpdated: pick(/^-\s*\*\*Last Updated\*\*:\s*(.+)$/im),
    lastActor: pick(/^-\s*\*\*Last Actor\*\*:\s*(.+)$/im),
    nextActor:
      pick(/^-\s*\*\*(?:Next Turn|next_actor)\*\*:\s*(.+)$/im) ||
      pick(/^next_actor:\s*(.+)$/im),
    currentRound: pick(/^-\s*\*\*Current Round\*\*:\s*(.+)$/im),
    currentPhase: pick(/^-\s*\*\*Current Phase\*\*:\s*(.+)$/im),
    raw,
  };
}

/**
 * 规范化 agent 名称用于单写者比较（提取别名，如 "Antigravity (Gemini)" -> "gemini"）。
 */
export function normalizeAgentId(name) {
  const s = String(name || '').toLowerCase();
  if (s.includes('gemini') || s.includes('antigravity')) return 'gemini';
  if (s.includes('doubao') || s.includes('豆包')) return 'doubao';
  if (s.includes('chatgpt') || s.includes('gpt')) return 'chatgpt';
  if (s.includes('user') || s.includes('用户')) return 'user';
  return s.replace(/[^a-z0-9_-]/g, '');
}

/**
 * 更新 STATE.md 顶部元信息行（若字段存在则替换，保证结构完整）。
 */
export function updateStateHeader(root, { lastUpdated, lastActor, nextActor, currentRound } = {}) {
  const st = readState(root);
  if (!st.exists) return false;
  let nextRaw = st.raw;
  const replaceLine = (label, val) => {
    if (!val) return;
    const re = new RegExp(`^(-\\s*\\*\\*${label}\\*\\*:\\s*)(.+)$`, 'im');
    if (re.test(nextRaw)) {
      nextRaw = nextRaw.replace(re, `$1${val}`);
    }
  };
  replaceLine('Last Updated', lastUpdated);
  replaceLine('Last Actor', lastActor);
  replaceLine('Next Turn', nextActor);
  replaceLine('Current Round', currentRound);
  atomicWrite(st.path, nextRaw);
  return true;
}
