#!/usr/bin/env node
// collab-kit/launch.mjs — 手动打开协作体（T-014）
// 作用：① 检查实时看板 Hub 是否在运行；没运行就以独立后台进程启动 hub.mjs（隐藏窗口）；
//       ② 等它就绪后自动用默认浏览器打开看板 http://127.0.0.1:<port>/；
//       ③ 顺带打印各项目概况。
// 用法: node collab-kit/launch.mjs [--no-open] [--dry-run]
//   --no-open  只确保 Hub 在跑，不打开浏览器
//   --dry-run  只检查并打印将要做什么（不启动 Hub、不开浏览器）
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as core from './lib/bus-core.mjs';

const args = process.argv.slice(2);
const NO_OPEN = args.includes('--no-open');
const DRY = args.includes('--dry-run');
const KIT_DIR = path.dirname(fileURLToPath(import.meta.url));
const HUB_MJS = path.join(KIT_DIR, 'hub.mjs');
const LEAD_MONITOR_MJS = path.join(KIT_DIR, 'lead-monitor.mjs');
const LEAD_MONITOR_PID = path.join(core.BUS_DIR, 'lead-monitor.json');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function leadMonitorAlive() {
  try {
    const j = JSON.parse(fs.readFileSync(LEAD_MONITOR_PID, 'utf8'));
    if (!j || !j.pid) return false;
    process.kill(Number(j.pid), 0);
    return true;
  } catch {
    return false;
  }
}

function startLeadMonitor() {
  if (leadMonitorAlive()) return false;
  try {
    const child = spawn(process.execPath, [LEAD_MONITOR_MJS, '--agent', 'doubao', '--interval', '4000'], {
      cwd: core.ROOT,
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      env: process.env,
    });
    child.unref();
    return true;
  } catch {
    return false;
  }
}

function hubInfo() {
  try {
    return JSON.parse(fs.readFileSync(path.join(core.ROOT, 'bus', 'hub.json'), 'utf8'));
  } catch {
    return null;
  }
}

function probe(port, timeoutMs = 900) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/healthz', timeout: timeoutMs }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => {
        try {
          const j = JSON.parse(body);
          resolve(!!(res.statusCode === 200 && j && j.ok));
        } catch {
          resolve(false);
        }
      });
    });
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
    req.on('error', () => resolve(false));
  });
}

function openBrowser(url) {
  try {
    if (process.platform === 'win32') {
      spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    } else if (process.platform === 'darwin') {
      spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    } else {
      spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
    }
    return true;
  } catch {
    return false;
  }
}

async function main() {
  const info = hubInfo();
  let port = info && info.port ? Number(info.port) : 47823;
  let alive = await probe(port);
  if (!alive && port !== 47823) {
    port = 47823;
    alive = await probe(47823);
  }

  if (DRY) {
    const url = `http://127.0.0.1:${port}/`;
    console.log(`[launch] dry-run: hub ${alive ? '已在运行' : '未运行（实际启动时会自动拉起）'} @ ${url}；主导监控守护=${leadMonitorAlive() ? '运行中' : '未运行（实际启动时会自动拉起）'}；将打开浏览器=${!NO_OPEN}`);
    return 0;
  }

  if (!alive) {
    console.log('[launch] 看板 Hub 未运行，正在后台启动…');
    try {
      const child = spawn(process.execPath, [HUB_MJS], {
        cwd: core.ROOT,
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
        env: process.env,
      });
      child.unref();
    } catch (err) {
      console.error('[launch] 启动 Hub 失败: ' + err.message);
      return 1;
    }
    for (let i = 0; i < 40; i++) {
      await sleep(250);
      const ni = hubInfo();
      const p = ni && ni.port ? Number(ni.port) : port;
      if (await probe(p)) {
        port = p;
        alive = true;
        break;
      }
    }
    if (!alive) {
      console.error('[launch] Hub 启动超时（详见 bus/hub.err.log）。可手动运行: node collab-kit/hub.mjs');
      return 1;
    }
    console.log('[launch] Hub 已启动。');
  }

  const url = `http://127.0.0.1:${port}/`;
  if (startLeadMonitor()) console.log('[launch] 已启动主导模型常驻监控守护（lead-monitor.mjs：持续刷新主导心跳、实时监控辅助模型并自动警示离线）。');
  let st = null;
  try {
    st = core.buildState();
  } catch {
    /* ignore */
  }
  if (st) {
    console.log(`[launch] 实时看板: ${url}`);
    console.log(`[launch] 事件 ${st.event_count} 条 ｜ 项目 ${st.projects.length} 个：`);
    for (const p of st.projects) {
      console.log(`  - ${p.id} · ${p.title || ''} ｜ ${p.done_count}/${p.task_count} 完成（${p.progress}%）｜ 模型: ${(p.agents || []).join(', ') || '—'}`);
    }
  }
  if (!NO_OPEN) {
    const ok = openBrowser(url);
    console.log(ok ? `[launch] 已在默认浏览器打开 ${url}` : `[launch] 请手动在浏览器打开 ${url}`);
  }
  return 0;
}

main().then((code) => process.exit(code));