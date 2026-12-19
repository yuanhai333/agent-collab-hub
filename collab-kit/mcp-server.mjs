#!/usr/bin/env node
// collab-kit/mcp-server.mjs — 零依赖 MCP Server（stdio JSON-RPC 2.0，T-021 / v2.0 P0）
// 让任何支持 MCP 的客户端（Antigravity / 豆包 / ChatGPT / Claude / Cursor 等）直接调用 P-1 协作总线。
// 启动: node collab-kit/mcp-server.mjs    （环境变量 COLLAB_ROOT 可指定隔离根目录）

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import readline from 'node:readline';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BUS_MJS = path.join(__dirname, 'bus.mjs');
const SERVER_NAME = 'collab-kit-mcp';
const SERVER_VERSION = '2.0.0';

function runBus(args) {
  const r = spawnSync(process.execPath, [BUS_MJS, ...args], {
    env: { ...process.env, ...(process.env.COLLAB_ROOT ? { COLLAB_ROOT: process.env.COLLAB_ROOT } : {}) },
    encoding: 'utf8',
    timeout: 30000,
  });
  const out = `${r.stdout || ''}${r.stderr || ''}`.trim();
  return { ok: r.status === 0, text: out || '（无输出）', status: r.status };
}

function addOpt(args, name, value, isBool = false) {
  if (value === undefined || value === null) return;
  if (isBool) {
    if (value === true || value === 'true' || value === 1 || value === '1') args.push(name);
    return;
  }
  const s = Array.isArray(value) ? value.join(',') : String(value);
  if (s !== '') args.push(name, s);
}

function pickArgs(map, a) {
  const args = [];
  for (const [flag, key, isBool] of map) {
    const v = a[key] !== undefined ? a[key] : flag.startsWith('--') && a[key.replace(/^--/, '')] !== undefined ? a[key.replace(/^--/, '')] : undefined;
    addOpt(args, flag, v, !!isBool);
  }
  return args;
}

const S = {
  project: { type: 'string', description: '项目编号，例如 P-1' },
  agent: { type: 'string', description: '模型/智能体名，例如 doubao、deepseek、gemini、chatgpt' },
  task: { type: 'string', description: '任务编号，例如 T-001' },
  text: { type: 'string', description: '文本内容' },
  bool: { type: 'boolean' },
};

const TOOLS = [
  {
    name: 'collab_state',
    description: '查看协作总线当前状态（项目、模型在线状态、任务队列、警示、保存点、画像完成度）',
    inputSchema: { type: 'object', properties: {} },
    handler: () => ['state'],
  },
  {
    name: 'collab_inbox',
    description: '读取发给指定模型的新消息（可加 no_advance 只看不推进游标）',
    inputSchema: {
      type: 'object',
      properties: { agent: S.agent, project: S.project, since: { type: 'number' }, no_advance: S.bool },
      required: ['agent'],
    },
    handler: (a) => ['inbox', ...pickArgs([['--agent', 'agent'], ['--project', 'project'], ['--since', 'since'], ['--no-advance', 'no_advance', true]], a)],
  },
  {
    name: 'collab_send',
    description: '给项目内某个模型/全体/开发者发消息（支持 kind=question|review|blocker|decision|handoff|proposal 等）',
    inputSchema: {
      type: 'object',
      properties: {
        from: S.agent, to: { type: 'string', description: '接收方：模型名 / all / user' }, text: S.text,
        kind: { type: 'string' }, task: S.task, project: S.project, needs_reply: S.bool,
      },
      required: ['from', 'to', 'text'],
    },
    handler: (a) => ['send', ...pickArgs([['--from', 'from'], ['--to', 'to'], ['--text', 'text'], ['--kind', 'kind'], ['--task', 'task'], ['--project', 'project'], ['--needs-reply', 'needs_reply', true]], a)],
  },
  {
    name: 'collab_task',
    description: '更新任务（状态/进度/备注/验收证据/依赖）。负责人置 in_progress 会自动写心跳「正在工作」；置 done 后自动派发下一条',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' }, status: { type: 'string' }, progress: { type: 'number' }, note: { type: 'string' },
        evidence: { type: 'string', description: '验收证据：测试结果/改动文件/提交号' },
        depends_on: { type: 'string', description: '前置任务编号，逗号分隔' },
        owner: S.agent, title: { type: 'string' }, from: S.agent, project: S.project,
      },
      required: ['id'],
    },
    handler: (a) => ['task', ...pickArgs([['--id', 'id'], ['--status', 'status'], ['--progress', 'progress'], ['--note', 'note'], ['--evidence', 'evidence'], ['--depends-on', 'depends_on'], ['--owner', 'owner'], ['--title', 'title'], ['--from', 'from'], ['--project', 'project']], a)],
  },
  {
    name: 'collab_report',
    description: '向开发者写阶段汇报（写入项目实时汇报与看板）',
    inputSchema: { type: 'object', properties: { from: S.agent, text: S.text, task: S.task, project: S.project }, required: ['from', 'text'] },
    handler: (a) => ['report', ...pickArgs([['--from', 'from'], ['--text', 'text'], ['--task', 'task'], ['--project', 'project']], a)],
  },
  {
    name: 'collab_heartbeat',
    description: '写模型心跳（watching=监听待命 / working=正在工作 / idle=空闲）',
    inputSchema: { type: 'object', properties: { agent: S.agent, project: S.project, state: { type: 'string' }, activity: { type: 'string' } }, required: ['agent'] },
    handler: (a) => ['heartbeat', ...pickArgs([['--agent', 'agent'], ['--project', 'project'], ['--state', 'state'], ['--activity', 'activity']], a)],
  },
  {
    name: 'collab_assign',
    description: '主导模型给辅助模型派发任务（入队并自动派发；stage=true 仅暂存；priority 支持 P0~P3/high/normal/low；depends_on 声明依赖）',
    inputSchema: {
      type: 'object',
      properties: {
        from: S.agent, to: S.agent, id: { type: 'string' }, title: { type: 'string' },
        desc: { type: 'string' }, acceptance: { type: 'string' }, inputs: { type: 'string' }, files: { type: 'string' },
        priority: { type: 'string' }, depends_on: { type: 'string' }, project: S.project, stage: S.bool,
      },
      required: ['from', 'to', 'id', 'title'],
    },
    handler: (a) => ['assign', ...pickArgs([['--from', 'from'], ['--to', 'to'], ['--id', 'id'], ['--title', 'title'], ['--desc', 'desc'], ['--acceptance', 'acceptance'], ['--inputs', 'inputs'], ['--files', 'files'], ['--priority', 'priority'], ['--depends-on', 'depends_on'], ['--project', 'project'], ['--stage', 'stage', true]], a)],
  },
  {
    name: 'collab_rework',
    description: '主导模型打回返工：记录返工次数、通知负责人、重新入队并自动派发',
    inputSchema: { type: 'object', properties: { id: { type: 'string' }, reason: { type: 'string' }, by: S.agent, project: S.project }, required: ['id'] },
    handler: (a) => ['rework', ...pickArgs([['--id', 'id'], ['--reason', 'reason'], ['--by', 'by'], ['--project', 'project']], a)],
  },
  {
    name: 'collab_lock',
    description: '锁定共享文件（避免多模型同时改同一文件）',
    inputSchema: { type: 'object', properties: { file: { type: 'string' }, owner: S.agent, task: S.task, project: S.project, ttl: { type: 'number' }, force: S.bool }, required: ['file', 'owner'] },
    handler: (a) => ['lock', ...pickArgs([['--file', 'file'], ['--owner', 'owner'], ['--task', 'task'], ['--project', 'project'], ['--ttl', 'ttl'], ['--force', 'force', true]], a)],
  },
  {
    name: 'collab_unlock',
    description: '解锁共享文件',
    inputSchema: { type: 'object', properties: { file: { type: 'string' }, owner: S.agent, task: S.task, project: S.project }, required: ['file', 'owner'] },
    handler: (a) => ['unlock', ...pickArgs([['--file', 'file'], ['--owner', 'owner'], ['--task', 'task'], ['--project', 'project']], a)],
  },
  {
    name: 'collab_profile_list',
    description: '查看全部模型的优势画像（由开发者维护）',
    inputSchema: { type: 'object', properties: {} },
    handler: () => ['profile', 'list'],
  },
  {
    name: 'collab_profile_match',
    description: '按需求描述匹配最合适的模型（依据优势画像打分）',
    inputSchema: { type: 'object', properties: { need: { type: 'string' } }, required: ['need'] },
    handler: (a) => ['profile', 'match', ...pickArgs([['--need', 'need']], a)],
  },
  {
    name: 'collab_profile_show',
    description: '查看单个模型的优势画像',
    inputSchema: { type: 'object', properties: { agent: S.agent }, required: ['agent'] },
    handler: (a) => ['profile', 'show', ...pickArgs([['--agent', 'agent']], a)],
  },
  {
    name: 'collab_context',
    description: '获取项目共享上下文包（概况/在线状态/未完成任务/汇报/关键消息/共享记忆/锁/保存点/最近事件），辅助模型接手项目先调用它',
    inputSchema: { type: 'object', properties: { project: S.project, json: S.bool, out: { type: 'string' } } },
    handler: (a) => ['context', ...pickArgs([['--project', 'project'], ['--json', 'json', true], ['--out', 'out']], a)],
  },
  {
    name: 'collab_doctor',
    description: '运行系统自检（Node/原子写/Hub/主导守护/项目数据/心跳/警示/遗留锁/依赖阻塞/保存审查）',
    inputSchema: { type: 'object', properties: { project: S.project } },
    handler: (a) => ['doctor', ...pickArgs([['--project', 'project']], a)],
  },
  {
    name: 'collab_memory',
    description: '读写项目共享记忆：op=add（写一条决策/踩坑/笔记）| list | search',
    inputSchema: {
      type: 'object',
      properties: {
        op: { type: 'string', enum: ['add', 'list', 'search'] }, project: S.project, from: S.agent,
        tag: { type: 'string' }, text: S.text, query: { type: 'string' }, lines: { type: 'number' },
      },
      required: ['project'],
    },
    handler: (a) => ['memory', ...pickArgs([['--project', 'project'], ['--from', 'from'], ['--tag', 'tag'], ['--text', 'text'], ['--query', 'query'], ['--lines', 'lines']], a), `--op=${a.op || 'list'}`].filter((x) => !String(x).startsWith('--op=')),
  },
  {
    name: 'collab_release',
    description: '发布暂存任务（id 指定单个，all=true 全部）',
    inputSchema: { type: 'object', properties: { id: { type: 'string' }, all: S.bool, project: S.project, by: S.agent } },
    handler: (a) => ['release', ...pickArgs([['--id', 'id'], ['--all', 'all', true], ['--project', 'project'], ['--by', 'by']], a)],
  },
  {
    name: 'collab_summon',
    description: '主动召唤其他模型回项目协作：to 可为模型名（逗号分隔）、offline（所有离线成员）或 all；写入专属召唤消息，离线模型自动拉起本地监听，并返回可复制到平台对话的召唤令',
    inputSchema: {
      type: 'object',
      properties: { to: { type: 'string' }, from: S.agent, reason: { type: 'string' }, project: S.project, no_watch: S.bool },
      required: ['to'],
    },
    handler: (a) => ['summon', ...pickArgs([['--to', 'to'], ['--from', 'from'], ['--reason', 'reason'], ['--project', 'project'], ['--no-watch', 'no_watch', true]], a)],
  },
  {
    name: 'collab_tail',
    description: '查看项目最近事件流',
    inputSchema: { type: 'object', properties: { project: S.project, lines: { type: 'number' } } },
    handler: (a) => ['tail', ...pickArgs([['--project', 'project'], ['--lines', 'lines']], a)],
  },
  {
    name: 'collab_project_list',
    description: '列出所有项目及其模型成员、主导模型和进度',
    inputSchema: { type: 'object', properties: {} },
    handler: () => ['project', 'list'],
  },
];

const TOOL_MAP = new Map(TOOLS.map((t) => [t.name, t]));

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

function handleMessage(msg) {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
    send({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } });
    return;
  }
  const { id, method, params } = msg;
  const isNotification = id === undefined || id === null;
  if (method === 'notifications/initialized' || method === 'notifications/cancelled') return;
  try {
    if (method === 'initialize') {
      const protocolVersion = params && params.protocolVersion ? String(params.protocolVersion) : '2024-11-05';
      if (!isNotification) {
        send({
          jsonrpc: '2.0', id,
          result: {
            protocolVersion,
            capabilities: { tools: { listChanged: false } },
            serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
          },
        });
      }
      return;
    }
    if (method === 'ping') {
      if (!isNotification) send({ jsonrpc: '2.0', id, result: {} });
      return;
    }
    if (method === 'tools/list') {
      const tools = TOOLS.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema }));
      if (!isNotification) send({ jsonrpc: '2.0', id, result: { tools } });
      return;
    }
    if (method === 'tools/call') {
      const name = params && params.name;
      let a = (params && params.arguments) || {};
      if (typeof a === 'string') {
        try { a = JSON.parse(a); } catch { a = {}; }
      }
      const tool = TOOL_MAP.get(name);
      if (!tool) {
        if (!isNotification) {
          send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: `未知工具: ${name}` }], isError: true } });
        }
        return;
      }
      let args;
      try {
        args = tool.handler(a);
      } catch (err) {
        if (!isNotification) {
          send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: `参数错误: ${err && err.message ? err.message : String(err)}` }], isError: true } });
        }
        return;
      }
      const r = runBus(args);
      if (!isNotification) {
        send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: r.text }], isError: !r.ok } });
      }
      return;
    }
    if (!isNotification) {
      send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } });
    }
  } catch (err) {
    if (!isNotification) {
      send({ jsonrpc: '2.0', id, error: { code: -32603, message: `Internal error: ${err && err.message ? err.message : String(err)}` } });
    }
  }
}

// 处理 collab_memory 的 op：把 op 放到子命令位置（当前实现直接把 op 拼在 memory 后更稳妥）
const origHandler = TOOL_MAP.get('collab_memory').handler;
TOOL_MAP.get('collab_memory').handler = (a) => {
  const rest = origHandler(a);
  // rest 形如 ['memory', ...flags]；修正为 ['memory', op, ...flags]
  return ['memory', String(a.op || 'list'), ...rest.slice(1)];
};

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  const raw = line.trim();
  if (!raw) return;
  let msg;
  try {
    msg = JSON.parse(raw);
  } catch {
    send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
    return;
  }
  if (Array.isArray(msg)) {
    for (const m of msg) handleMessage(m);
  } else {
    handleMessage(msg);
  }
});
rl.on('close', () => process.exit(0));