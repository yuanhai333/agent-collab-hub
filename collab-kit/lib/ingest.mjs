// collab-kit/lib/ingest.mjs
// T-002（Doubao）无文件权限端（ChatGPT 网页版 / 豆包网页版）输出抓取与落盘（零依赖，Node >= 18）
// 导出:
//   extractBlocks(text) -> [{ file, content, partIndex, partTotal, wrapped }]
//   ingestText(text, { root, force }) -> [{ file, saved, error?, bytes?, parts?, warning? }]
//
// 规则（与 COLLAB_PROTOCOL v1.0/v1.1 一致）:
//   - 只认包裹在 <<<COLLAB-BEGIN>>> … <<<COLLAB-END>>> 之间的块；未闭合的块忽略
//   - FILE: 行给目标文件（必须是工作目录内相对路径；越界/绝对路径拒绝写入）
//   - 只新建、不覆盖已有文件（除非 opts.force===true）
//   - 多段续传：同一 FILE 出现多个带 <!-- PART n/m --> 标记的块时，按 n 升序合并：
//     头部取第 1 段，各段正文依次拼接（后续段若重复头部会自动剥离）
//   - 写盘采用 .tmp → rename 原子写

import fs from 'node:fs';
import path from 'node:path';

const BEGIN = '<<<COLLAB-BEGIN>>>';
const END = '<<<COLLAB-END>>>';
const HEADER_LINE_RE = /^[A-Za-z][A-Za-z0-9_-]*:\s*/;

function atomicWriteUtf8(abs, content) {
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  const tmp = `${abs}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, content, 'utf8');
  fs.renameSync(tmp, abs);
}

/**
 * 从任意文本中提取所有完整 COLLAB 块。
 * @param {string} text
 * @returns {{file: string, content: string, partIndex: number, partTotal: number, wrapped: boolean}[]}
 */
export function extractBlocks(text) {
  const src = String(text ?? '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const blocks = [];
  let pos = 0;
  while (pos < src.length) {
    const b = src.indexOf(BEGIN, pos);
    if (b === -1) break;
    const e = src.indexOf(END, b + BEGIN.length);
    if (e === -1) break; // 未闭合 → 忽略该块
    const inner = src.slice(b + BEGIN.length, e);

    // 段标记可在块内（BEGIN 之后）或块前一行（上一个 END 之后）
    let partIndex = 0;
    let partTotal = 0;
    const before = src.slice(Math.max(0, b - 60), b);
    const pm = inner.match(/<!--\s*PART\s+(\d+)\s*\/\s*(\d+)\s*-->/i) || before.match(/<!--\s*PART\s+(\d+)\s*\/\s*(\d+)\s*-->\s*$/i);
    if (pm) {
      partIndex = Number(pm[1]);
      partTotal = Number(pm[2]);
    }

    let file = '';
    const lines = inner.split('\n');
    for (const l of lines.slice(0, 8)) {
      const m = l.trim().match(/^FILE:\s*(.+)$/i);
      if (m) {
        file = m[1].trim().replace(/^["'`]|["'`]$/g, '');
        break;
      }
    }

    blocks.push({
      file,
      content: `${BEGIN}\n${inner.replace(/^\n+/, '').replace(/\n+$/, '')}\n${END}`,
      partIndex,
      partTotal,
      wrapped: true,
    });
    pos = e + END.length;
  }
  return blocks;
}

/** 拆出块内头部的键值行与正文（用于多段续传合并） */
function splitHeaderAndBody(inner) {
  const lines = inner.split('\n');
  let i = 0;
  while (i < lines.length && (/^\s*<!--.*-->\s*$/.test(lines[i]) || !lines[i].trim())) i++;
  const headerLines = [];
  while (i < lines.length && HEADER_LINE_RE.test(lines[i])) {
    headerLines.push(lines[i]);
    i++;
  }
  if (i < lines.length && !lines[i].trim()) i++;
  return { headerLines, body: lines.slice(i).join('\n').replace(/\s+$/, '') };
}

/**
 * 解析文本并把其中的 COLLAB 块落盘到 root。
 * @param {string} text
 * @param {{ root?: string, force?: boolean }} [opts]
 * @returns {{file: string, saved: boolean, error?: string, bytes?: number, parts?: number, warning?: string}[]}
 */
export function ingestText(text, opts = {}) {
  const root = path.resolve(opts.root || process.cwd());
  const force = !!opts.force;
  const rootWithSep = root.endsWith(path.sep) ? root : root + path.sep;

  const blocks = extractBlocks(text);
  if (!blocks.length) {
    return [
      {
        file: '',
        saved: false,
        error: '未找到完整的 <<<COLLAB-BEGIN>>> … <<<COLLAB-END>>> 块（请把整条回复包在边界符内，并在首行写 FILE: 相对路径）',
      },
    ];
  }

  const groups = new Map();
  for (const b of blocks) {
    const key = b.file || '';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(b);
  }

  const results = [];
  for (const [file, list] of groups) {
    if (!file) {
      results.push({ file: '', saved: false, error: '缺少 FILE: 目标文件名，已跳过该块' });
      continue;
    }
    const rel = file.replace(/\\/g, '/');
    const abs = path.resolve(root, rel);
    const isAbsLike = path.isAbsolute(rel) || /^[A-Za-z]:/.test(rel) || rel.startsWith('//');
    if (isAbsLike || !abs.startsWith(rootWithSep)) {
      results.push({ file: rel, saved: false, error: '路径越界：FILE 必须是工作目录内的相对路径，已拒绝写入' });
      continue;
    }
    if (fs.existsSync(abs) && !force) {
      results.push({ file: rel, saved: false, error: '目标文件已存在（只新建不覆盖；确需覆盖请传 force: true）' });
      continue;
    }

    let out;
    let warning;
    if (list.length === 1 && !(list[0].partTotal > 1)) {
      out = list[0].content + '\n';
    } else {
      const sorted = [...list].sort((a, b) => (a.partIndex || 0) - (b.partIndex || 0));
      const parts = sorted.map((b) => {
        const inner = b.content.slice(BEGIN.length, b.content.length - END.length).replace(/^\n+/, '');
        return splitHeaderAndBody(inner);
      });
      const header = parts[0].headerLines.join('\n');
      const body = parts.map((p) => p.body).filter((s) => s !== '').join('\n');
      out = `${BEGIN}\n${header}\n\n${body}\n${END}\n`;
      const total = sorted[0].partTotal || 0;
      if (total && sorted.length < total) {
        warning = `仅收到部分片段（${sorted.length}/${total}），已按已到片段保存`;
      }
    }

    try {
      atomicWriteUtf8(abs, out);
      const r = { file: rel, saved: true, bytes: Buffer.byteLength(out, 'utf8'), parts: list.length };
      if (warning) r.warning = warning;
      results.push(r);
    } catch (err) {
      results.push({ file: rel, saved: false, error: `写入失败: ${err.message}` });
    }
  }
  return results;
}