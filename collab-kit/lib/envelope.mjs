// collab-kit/lib/envelope.mjs
// 标准交接信封解析、校验与格式化（零依赖，Node >= 18）
// 兼容：
//   1. <<<COLLAB-BEGIN>>> ... <<<COLLAB-END>>> 扁平键值头 + 正文
//   2. 顶层 YAML Frontmatter（--- ... ---）对话存档文件

export const VALID_ROLES = new Set(['LEAD', 'ASSIST', 'PEER']);
export const VALID_ACTIONS = new Set([
  'PROPOSE',
  'IMPLEMENT',
  'REVIEW',
  'VERIFY',
  'BLOCKED',
  'DECISION',
]);
export const VALID_STATUSES = new Set([
  'DONE',
  'PARTIAL',
  'FAILED',
  'awaiting_reply',
  'need_user_decision',
  'agreed',
  'blocked',
]);

const HEADER_KEY_RE = /^([A-Za-z][A-Za-z0-9_-]*):\s*(.*)$/;

/**
 * 解析单行 COLLAB-KV: k=v; k2=v2
 */
export function parseCollabKv(line) {
  const out = {};
  if (!line) return out;
  for (const part of String(line).split(';')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const k = trimmed.slice(0, eq).trim().toLowerCase();
    const v = trimmed.slice(eq + 1).trim();
    out[k] = v;
  }
  return out;
}

function stripOuterBlock(text) {
  const src = String(text || '').replace(/^\uFEFF/, '');
  const beginIdx = src.indexOf('<<<COLLAB-BEGIN>>>');
  const endIdx = src.lastIndexOf('<<<COLLAB-END>>>');
  if (beginIdx !== -1 && endIdx !== -1 && endIdx > beginIdx) {
    return {
      wrapped: true,
      inner: src.slice(beginIdx + '<<<COLLAB-BEGIN>>>'.length, endIdx).replace(/^\r?\n/, ''),
    };
  }
  return { wrapped: false, inner: src };
}

function normalizeHeaderKey(rawKey) {
  const k = rawKey.trim();
  if (k === 'FILE') return 'file';
  if (k === 'COLLAB-KV') return 'collab_kv';
  return k.toLowerCase().replace(/-/g, '_');
}

function cleanScalar(val) {
  let v = String(val ?? '').trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
    v = v.slice(1, -1);
  }
  if (v.startsWith('[') && v.endsWith(']')) {
    return v
      .slice(1, -1)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return v;
}

/**
 * 解析信封文本，返回 { ok, wrapped, file, header, kv, body, errors }
 */
export function parseEnvelope(text) {
  const errors = [];
  if (typeof text !== 'string' || !text.trim()) {
    return {
      ok: false,
      wrapped: false,
      file: '',
      header: {},
      kv: {},
      body: '',
      errors: ['信封内容为空'],
    };
  }

  const { wrapped, inner } = stripOuterBlock(text);
  const lines = inner.split(/\r?\n/);
  const header = {};
  let bodyStartIdx = 0;

  // 情况 A：YAML frontmatter（--- ... ---）
  if (lines[0]?.trim() === '---') {
    let closeIdx = -1;
    for (let i = 1; i < lines.length; i++) {
      if (lines[i].trim() === '---') {
        closeIdx = i;
        break;
      }
      const m = lines[i].match(HEADER_KEY_RE);
      if (m) {
        header[normalizeHeaderKey(m[1])] = cleanScalar(m[2]);
      } else if (lines[i].trim() && !lines[i].trim().startsWith('#')) {
        errors.push(`YAML 头部第 ${i + 1} 行格式非法: ${lines[i]}`);
      }
    }
    if (closeIdx === -1) {
      errors.push('检测到 YAML 头部起始 "---"，但缺少结束 "---"');
      bodyStartIdx = lines.length;
    } else {
      bodyStartIdx = closeIdx + 1;
    }
  } else {
    // 情况 B：扁平键值头（读到首个空行或 Markdown 标题为止）
    let sawAnyKey = false;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const trimmed = line.trim();
      if (!trimmed) {
        if (sawAnyKey) {
          bodyStartIdx = i + 1;
          break;
        }
        continue;
      }
      if (trimmed.startsWith('#') || trimmed.startsWith('<!--')) {
        if (!sawAnyKey) {
          errors.push(`缺少标准键值头部（第 ${i + 1} 行不能直接以 "${trimmed.slice(0, 20)}" 开头）`);
        }
        bodyStartIdx = i;
        break;
      }
      const m = line.match(HEADER_KEY_RE);
      if (m) {
        sawAnyKey = true;
        header[normalizeHeaderKey(m[1])] = cleanScalar(m[2]);
        bodyStartIdx = i + 1;
      } else {
        if (!sawAnyKey) {
          errors.push(`缺少标准键值头部（第 ${i + 1} 行: ${trimmed.slice(0, 60)}）`);
        }
        bodyStartIdx = i;
        break;
      }
    }
  }

  const kv = parseCollabKv(header.collab_kv);
  // 若提供了 COLLAB-KV，核对关键字段不冲突，缺失时可回填
  for (const k of ['task', 'from', 'to', 'role', 'action', 'status']) {
    if (kv[k]) {
      if (header[k] && String(header[k]).toLowerCase() !== kv[k].toLowerCase()) {
        errors.push(`COLLAB-KV 字段 "${k}=${kv[k]}" 与头部 "${header[k]}" 不一致`);
      } else if (!header[k]) {
        header[k] = kv[k];
      }
    }
  }

  const body = lines.slice(bodyStartIdx).join('\n').replace(/^\r?\n/, '').trimEnd();
  return {
    ok: errors.length === 0 && Object.keys(header).length > 0,
    wrapped,
    file: typeof header.file === 'string' ? header.file : '',
    header,
    kv,
    body,
    errors,
  };
}

/**
 * 校验解析后的信封头部字段是否符合 COLLAB_PROTOCOL v1.0。
 * @param {Record<string, any>} header
 * @param {{ strict?: boolean }} [opts]
 */
export function validateEnvelope(header, opts = {}) {
  const errors = [];
  const warnings = [];
  if (!header || typeof header !== 'object') {
    return { ok: false, errors: ['header 必须为对象'], warnings };
  }

  const req = ['from', 'to', 'status'];
  for (const k of req) {
    if (!header[k] || (Array.isArray(header[k]) && header[k].length === 0)) {
      errors.push(`缺少必填字段: ${k}`);
    }
  }

  if (header.round !== undefined && header.round !== '') {
    const r = Number(header.round);
    if (!Number.isInteger(r) || r <= 0) {
      errors.push(`round 必须为正整数，当前为: ${header.round}`);
    }
  } else if (!header.task) {
    warnings.push('建议提供 round 或 task 编号以便追踪');
  }

  if (header.role) {
    const roleUpper = String(header.role).toUpperCase();
    if (!VALID_ROLES.has(roleUpper)) {
      errors.push(`role 非法 (${header.role})，允许值: ${[...VALID_ROLES].join(' | ')}`);
    }
  } else if (opts.strict) {
    errors.push('严格模式下缺少必填字段: role');
  }

  if (header.action) {
    const actionUpper = String(header.action).toUpperCase();
    if (!VALID_ACTIONS.has(actionUpper)) {
      errors.push(`action 非法 (${header.action})，允许值: ${[...VALID_ACTIONS].join(' | ')}`);
    }
  } else if (opts.strict) {
    errors.push('严格模式下缺少必填字段: action');
  }

  if (header.status) {
    const st = String(header.status);
    const matched =
      VALID_STATUSES.has(st) ||
      VALID_STATUSES.has(st.toUpperCase()) ||
      VALID_STATUSES.has(st.toLowerCase());
    if (!matched) {
      errors.push(`status 非法 (${st})，允许值: ${[...VALID_STATUSES].join(' | ')}`);
    }
  }

  if (opts.strict && !header.collab_kv) {
    warnings.push('未包含 COLLAB-KV 单行控制行');
  }

  return { ok: errors.length === 0, errors, warnings };
}

/**
 * 将 header 与正文格式化为标准 <<<COLLAB-BEGIN>>> ... <<<COLLAB-END>>> 信封。
 */
export function formatEnvelope(header = {}, body = '') {
  const h = { ...header };
  const targetFiles = Array.isArray(h.target_files)
    ? h.target_files.join(', ')
    : h.target_files || '';

  const lines = ['<<<COLLAB-BEGIN>>>'];
  if (h.file) lines.push(`FILE: ${h.file}`);
  if (h.round !== undefined && h.round !== '') lines.push(`round: ${h.round}`);
  if (h.from) lines.push(`from: ${h.from}`);
  if (h.to) lines.push(`to: ${h.to}`);
  if (h.role) lines.push(`role: ${String(h.role).toUpperCase()}`);
  if (h.task) lines.push(`task: ${h.task}`);
  if (h.action) lines.push(`action: ${String(h.action).toUpperCase()}`);
  if (h.status) lines.push(`status: ${h.status}`);
  if (targetFiles) lines.push(`target_files: [${targetFiles}]`);
  if (h.next_actor) lines.push(`next_actor: ${h.next_actor}`);

  const kvParts = [
    h.task ? `task=${h.task}` : null,
    h.from ? `from=${h.from}` : null,
    h.to ? `to=${h.to}` : null,
    h.role ? `role=${String(h.role).toUpperCase()}` : null,
    h.action ? `action=${String(h.action).toUpperCase()}` : null,
    h.status ? `status=${h.status}` : null,
  ].filter(Boolean);
  if (kvParts.length) {
    lines.push(`COLLAB-KV: ${kvParts.join('; ')}`);
  }

  lines.push('');
  lines.push(String(body || '').trimEnd());
  lines.push('<<<COLLAB-END>>>');
  return lines.join('\n') + '\n';
}
