#!/usr/bin/env node
// collab-kit/collab.mjs — 跨平台智能体协同 CLI（零依赖，Node >= 18）
// 子命令: init | status | post | validate | lock | unlock | digest | ingest | help

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  atomicWrite,
  normalizeAgentId,
  readState,
  resolveRoot,
  updateStateHeader,
} from './lib/fsutil.mjs';
import {
  formatEnvelope,
  parseEnvelope,
  validateEnvelope,
} from './lib/envelope.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const BOOL_FLAGS = new Set([
  'force',
  'json',
  'strict',
  'stdin',
  'help',
  'h',
  'clipboard',
]);

export function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      if (BOOL_FLAGS.has(key)) {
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
    } else if (a === '-h') {
      args.help = true;
    } else {
      args._.push(a);
    }
  }
  return args;
}

function nowIsoLocal(d = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  const ah = pad(Math.floor(Math.abs(off) / 60));
  const am = pad(Math.abs(off) % 60);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())} (${sign}${ah}:${am})`;
}

function fail(msg, code = 2) {
  console.error(`[collab] 错误: ${msg}`);
  process.exit(code);
}

async function loadBusCore(root) {
  process.env.COLLAB_ROOT = path.resolve(root);
  // 附带时间戳 query 以确保单元测试在同进程切换 COLLAB_ROOT 时能拿到新实例
  const url = `${pathToFileURL(path.join(__dirname, 'lib', 'bus-core.mjs')).href}?root=${encodeURIComponent(process.env.COLLAB_ROOT)}`;
  return import(url);
}

function printHelp() {
  console.log(`collab-kit CLI（零依赖，Node >= 18）
用法: collab <command> [options]

命令:
  init     [--root <dir>] [--project <name>] [--mode PEER|LEAD+ASSIST] [--lead <agent>] [--force]
           初始化协同项目目录骨架（STATE.md / dialogues / tasks / docs / reports）
  status   [--root <dir>] [--json]
           查看 STATE.md 状态、对话计数、任务看板与文件锁
  post     --from <agent> --to <agent> --topic <slug> [--role PEER|LEAD|ASSIST]
           [--task T-001] [--action PROPOSE|IMPLEMENT|REVIEW|VERIFY|BLOCKED|DECISION]
           [--status awaiting_reply|DONE|...] [--target-files "a,b"] [--next-actor <agent>]
           [--body "..." | --body-file <path>] [--root <dir>] [--force]
           自动递增编号写入 dialogues/NNN_<from>_<topic>.md 并推进 STATE.md
  validate [<file> | --stdin] [--strict]
           解析并校验标准交接信封（退出码 0=通过，1=不通过）
  lock     --file <path> --owner <agent> [--task T-xxx] [--ttl 600] [--root <dir>] [--force]
           申请共享文件租约（冲突退出码 3）
  unlock   --file <path> --owner <agent> [--root <dir>]
           释放文件租约
  digest   [--root <dir>] [--task T-xxx] [--question "..."]
           生成 Context Bundle（由 T-002 lib/digest.mjs 提供）
  ingest   [<file> | --clipboard | --stdin] [--root <dir>]
           解析 <<<COLLAB-BEGIN/END>>> 块并落盘（由 T-002 lib/ingest.mjs 提供）`);
}

function cmdInit(args) {
  const root = path.resolve(args.root || process.cwd());
  const project = args.project && args.project !== true ? args.project : path.basename(root);
  const mode = args.mode && args.mode !== true ? args.mode : 'PEER';
  const lead = args.lead && args.lead !== true ? args.lead : mode === 'PEER' ? '无（PEER 平等协商）' : 'Antigravity-Gemini';
  const firstTurn = args['next-actor'] && args['next-actor'] !== true ? args['next-actor'] : 'Antigravity-Gemini';

  for (const d of ['dialogues', 'tasks', 'docs', 'reports']) {
    fs.mkdirSync(path.join(root, d), { recursive: true });
  }

  const statePath = path.join(root, 'STATE.md');
  if (!fs.existsSync(statePath) || args.force) {
    const content = `# 协作状态看板 (STATE)

- **Project**: ${project}
- **Last Updated**: ${nowIsoLocal()}
- **Last Actor**: init
- **Next Turn**: **${firstTurn}**
- **Current Round**: \`000 -> 001\`
- **Current Phase**: \`Phase 1: 初始化\`

## 角色记录（role_assignments）
- **协作模式**：\`${mode}\`
- **LEAD**：${lead}

## 议题协商追踪表

| 议题编号 | 议题名称 | 结论/立场 | rounds_used | 状态 |
| :--- | :--- | :--- | :---: | :--- |
| T-01 | 初始目标与分工 | 待首轮提出 | 0/2 | \`Open\` |
`;
    atomicWrite(statePath, content);
    console.log(`[collab] 已初始化工作区: ${root}`);
  } else {
    console.log(`[collab] STATE.md 已存在（如需覆盖请加 --force），已补齐目录: ${root}`);
  }
}

async function cmdStatus(args) {
  const root = resolveRoot(args.root);
  const st = readState(root);
  const dialoguesDir = path.join(root, 'dialogues');
  let dialogues = [];
  if (fs.existsSync(dialoguesDir)) {
    dialogues = fs.readdirSync(dialoguesDir).filter((f) => f.endsWith('.md')).sort();
  }

  let busState = null;
  if (fs.existsSync(path.join(root, 'bus', 'events.jsonl'))) {
    const core = await loadBusCore(root);
    busState = core.buildState();
  }

  const summary = {
    root,
    stateExists: st.exists,
    lastUpdated: st.lastUpdated,
    lastActor: st.lastActor,
    nextActor: st.nextActor,
    currentRound: st.currentRound,
    currentPhase: st.currentPhase,
    dialoguesCount: dialogues.length,
    latestDialogue: dialogues[dialogues.length - 1] || '',
    bus: busState
      ? {
          events: busState.event_count,
          tasks: busState.tasks.length,
          locks: busState.locks,
        }
      : null,
  };

  if (args.json) {
    console.log(JSON.stringify(summary, null, 2));
    return;
  }

  console.log(`=== COLLAB STATUS (${root}) ===`);
  if (!st.exists) {
    console.log('STATE.md: 未初始化（可运行 collab init）');
  } else {
    console.log(`Phase     : ${st.currentPhase || '—'}`);
    console.log(`Round     : ${st.currentRound || '—'}`);
    console.log(`Last Actor: ${st.lastActor || '—'} (${st.lastUpdated || '—'})`);
    console.log(`Next Turn : ${st.nextActor || '—'}`);
  }
  console.log(`Dialogues : ${dialogues.length} 条${summary.latestDialogue ? `（最新: ${summary.latestDialogue}）` : ''}`);
  if (busState) {
    console.log(`Bus Events: ${busState.event_count} | Tasks: ${busState.tasks.length} | Active Locks: ${busState.locks.length}`);
    for (const l of busState.locks) {
      console.log(`  LOCK ${l.file} -> ${l.owner} (${l.task || '—'})`);
    }
  }
}

function nextRoundNumber(dialoguesDir) {
  if (!fs.existsSync(dialoguesDir)) return 1;
  let maxN = 0;
  for (const f of fs.readdirSync(dialoguesDir)) {
    const m = f.match(/^(\d{3})_/);
    if (m) maxN = Math.max(maxN, Number(m[1]));
  }
  return maxN + 1;
}

function cmdPost(args) {
  const root = resolveRoot(args.root);
  const from = args.from && args.from !== true ? String(args.from) : '';
  const to = args.to && args.to !== true ? String(args.to) : '';
  const topic = args.topic && args.topic !== true ? String(args.topic).replace(/[^a-zA-Z0-9_-]/g, '_') : 'note';
  if (!from) fail('post 缺少 --from <agent>');
  if (!to) fail('post 缺少 --to <agent>');

  const st = readState(root);
  if (st.exists && st.nextActor && !args.force) {
    const nextNorm = normalizeAgentId(st.nextActor);
    const fromNorm = normalizeAgentId(from);
    const eventDriven = st.nextActor.includes('事件驱动') || st.nextActor.toLowerCase().includes('bus');
    if (!eventDriven && nextNorm && fromNorm && nextNorm !== fromNorm) {
      fail(`单写者校验拒绝：当前 STATE.md Next Turn 为 "${st.nextActor}"，而非 "${from}"（如确需强制写入请加 --force）`, 3);
    }
  }

  let body = '';
  if (args['body-file'] && args['body-file'] !== true) {
    body = fs.readFileSync(path.resolve(args['body-file']), 'utf8');
  } else if (args.body && args.body !== true) {
    body = String(args.body);
  } else {
    fail('post 缺少 --body "..." 或 --body-file <path>');
  }

  const dialoguesDir = path.join(root, 'dialogues');
  fs.mkdirSync(dialoguesDir, { recursive: true });
  const roundNum = nextRoundNumber(dialoguesDir);
  const nnn = String(roundNum).padStart(3, '0');
  const fromSlug = normalizeAgentId(from) || from.toLowerCase().replace(/[^a-z0-9_-]/g, '');
  const relPath = `dialogues/${nnn}_${fromSlug}_${topic}.md`;
  const absPath = path.join(root, relPath);

  const nextActor = args['next-actor'] && args['next-actor'] !== true ? String(args['next-actor']) : to;
  const header = {
    file: relPath,
    round: roundNum,
    from,
    to,
    role: args.role && args.role !== true ? String(args.role).toUpperCase() : 'PEER',
    task: args.task && args.task !== true ? String(args.task) : undefined,
    action: args.action && args.action !== true ? String(args.action).toUpperCase() : 'PROPOSE',
    status: args.status && args.status !== true ? String(args.status) : 'awaiting_reply',
    target_files: args['target-files'] && args['target-files'] !== true ? args['target-files'] : undefined,
    next_actor: nextActor,
  };

  const v = validateEnvelope(header);
  if (!v.ok) {
    fail(`信封头部校验失败: ${v.errors.join('; ')}`);
  }

  const formatted = formatEnvelope(header, body);
  atomicWrite(absPath, formatted);

  if (st.exists) {
    const nextRoundStr = `\`${nnn} -> ${String(roundNum + 1).padStart(3, '0')}\``;
    updateStateHeader(root, {
      lastUpdated: nowIsoLocal(),
      lastActor: from,
      nextActor: `**${nextActor}**`,
      currentRound: nextRoundStr,
    });
  }

  console.log(`[collab] 已写入 ${relPath} (round=${roundNum}, next_actor=${nextActor})`);
}

function cmdValidate(args) {
  let raw = '';
  let label = '<stdin>';
  if (args.stdin) {
    raw = fs.readFileSync(0, 'utf8');
  } else {
    const target = args._[0] || args.file;
    if (!target || target === true) fail('validate 需要提供 <file> 或 --stdin');
    const abs = path.resolve(target);
    if (!fs.existsSync(abs)) fail(`文件不存在: ${abs}`);
    label = target;
    raw = fs.readFileSync(abs, 'utf8');
  }

  const parsed = parseEnvelope(raw);
  const validated = validateEnvelope(parsed.header, { strict: !!args.strict });
  const errors = [...parsed.errors, ...validated.errors];
  const warnings = validated.warnings;

  if (args.json) {
    console.log(JSON.stringify({ ok: errors.length === 0, file: label, parsed, validation: validated }, null, 2));
    process.exit(errors.length === 0 ? 0 : 1);
  }

  if (errors.length === 0) {
    console.log(`[collab] 校验通过: ${label} (from=${parsed.header.from}, to=${parsed.header.to}, status=${parsed.header.status})`);
    for (const w of warnings) console.log(`  [警告] ${w}`);
    process.exit(0);
  } else {
    console.error(`[collab] 校验失败: ${label}`);
    for (const e of errors) console.error(`  - ${e}`);
    for (const w of warnings) console.error(`  [警告] ${w}`);
    process.exit(1);
  }
}

async function cmdLock(args) {
  const root = resolveRoot(args.root);
  const file = args.file && args.file !== true ? args.file : args._[0];
  const owner = args.owner && args.owner !== true ? args.owner : '';
  if (!file) fail('lock 缺少 --file <path>');
  if (!owner) fail('lock 缺少 --owner <agent>');

  const ttl = Number(args.ttl) || 600;
  const core = await loadBusCore(root);
  const st = core.buildState();
  const cur = st.locks.find((l) => l.file === file);
  if (cur && cur.owner !== owner && !args.force) {
    console.error(`[collab] 锁冲突: "${file}" 已被 ${cur.owner} 持有（task=${cur.task || '—'}）`);
    process.exit(3);
  }
  core.appendEvent({
    type: 'lock',
    file,
    owner,
    from: owner,
    task: args.task && args.task !== true ? args.task : '',
    ttl_sec: ttl,
  });
  core.writeReports();
  console.log(`[collab] locked: ${file} by ${owner} (ttl=${ttl}s)`);
}

async function cmdUnlock(args) {
  const root = resolveRoot(args.root);
  const file = args.file && args.file !== true ? args.file : args._[0];
  const owner = args.owner && args.owner !== true ? args.owner : '';
  if (!file) fail('unlock 缺少 --file <path>');
  if (!owner) fail('unlock 缺少 --owner <agent>');

  const core = await loadBusCore(root);
  core.appendEvent({ type: 'unlock', file, owner, from: owner });
  core.writeReports();
  console.log(`[collab] unlocked: ${file} by ${owner}`);
}

async function cmdDelegateT002(kind, args) {
  const modPath = path.join(__dirname, 'lib', `${kind}.mjs`);
  if (!fs.existsSync(modPath)) {
    fail(`模块 ${kind}.mjs 尚未就绪（属于 T-002 豆包交付物）`, 4);
  }
  const mod = await import(pathToFileURL(modPath).href);
  const root = resolveRoot(args.root);
  if (kind === 'digest') {
    if (typeof mod.buildDigest !== 'function') fail('lib/digest.mjs 缺少 buildDigest 导出');
    const out = await mod.buildDigest({
      root,
      task: args.task && args.task !== true ? args.task : '',
      question: args.question && args.question !== true ? args.question : '',
    });
    console.log(out);
  } else {
    if (typeof mod.ingestText !== 'function') fail('lib/ingest.mjs 缺少 ingestText 导出');
    let text = '';
    if (args.stdin) {
      text = fs.readFileSync(0, 'utf8');
    } else if (args.clipboard) {
      if (process.platform !== 'win32') fail('--clipboard 目前仅支持 Windows，请改用 --stdin');
      text = execFileSync('powershell.exe', ['-NoProfile', '-Command', 'Get-Clipboard -Raw'], {
        encoding: 'utf8',
      });
    } else if (args._[0]) {
      text = fs.readFileSync(path.resolve(args._[0]), 'utf8');
    } else if (args.file && args.file !== true) {
      text = fs.readFileSync(path.resolve(args.file), 'utf8');
    } else {
      fail('ingest 请提供 <file>、--stdin 或 --clipboard');
    }
    const res = await mod.ingestText(text, { root });
    console.log(JSON.stringify(res, null, 2));
  }
}

async function main() {
  const argv = process.argv.slice(2);
  const cmd = argv.shift();
  const args = parseArgs(argv);

  if (!cmd || args.help || cmd === 'help') {
    printHelp();
    process.exit(0);
  }

  switch (cmd) {
    case 'init':
      cmdInit(args);
      break;
    case 'status':
      await cmdStatus(args);
      break;
    case 'post':
      cmdPost(args);
      break;
    case 'validate':
      cmdValidate(args);
      break;
    case 'lock':
      await cmdLock(args);
      break;
    case 'unlock':
      await cmdUnlock(args);
      break;
    case 'digest':
      await cmdDelegateT002('digest', args);
      break;
    case 'ingest':
      await cmdDelegateT002('ingest', args);
      break;
    default:
      fail(`未知命令: ${cmd}（运行 collab help 查看用法）`);
  }
}

const isEntry = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isEntry) {
  main().catch((err) => {
    console.error(`[collab] 运行异常: ${err?.stack || err}`);
    process.exit(1);
  });
}
