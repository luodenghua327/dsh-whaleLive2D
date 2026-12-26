// desktop-manager.test.mjs —— 桌面悬浮窗（Electron）启动/停止/自动安装管理（M1–M11，全部用注入假实现，不启动真实 Electron）
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import {
  createDesktopManager,
  electronBinary,
  defaultUserDataDir,
  desktopSupported,
  desktopDir,
  DESKTOP_OWNER,
  DESKTOP_APP_NAME,
  DEFAULT_ELECTRON_MIRROR,
} from '../src/desktop-manager.mjs';

function harness({ installed = true, mainExists = true, platform = 'win32', writeInstance = true, env = {}, failNpm = false } = {}) {
  const root = 'C:/fake/plugin';
  const desktop = desktopDir(root);
  const electron = electronBinary(root, platform);
  const mainMjs = join(desktop, 'main.mjs');
  const userDataDir = join('C:/fake/appdata', DESKTOP_APP_NAME);
  const instancePath = join(userDataDir, 'instance.json');
  const state = {
    alive: new Set(),
    files: new Map(),
    spawns: [],
    kills: [],
    procs: [],
    nextPid: 5000,
    failNpm,
  };
  if (mainExists) state.files.set(mainMjs, '// main');
  if (installed) state.files.set(electron, 'exe');
  const existsFn = (p) => state.files.has(p);
  const readFileFn = (p) => state.files.get(p) ?? '';
  const aliveFn = (pid) => state.alive.has(pid);
  const killFn = (pid, { sync = false } = {}) => {
    state.kills.push({ pid, sync });
    state.alive.delete(pid);
    state.files.delete(instancePath);
  };
  const sleepFn = () => Promise.resolve();
  const spawnFn = (cmd, args, opts = {}) => {
    state.spawns.push({ cmd, args, opts });
    const c = String(cmd);
    if (state.failNpm && c.includes('npm')) throw new Error('npm not found');
    const handlers = {};
    const proc = {
      pid: state.nextPid++,
      stderr: { on() {} },
      stdout: { on() {} },
      on(ev, cb) { handlers[ev] = cb; return proc; },
      kill() { state.alive.delete(proc.pid); return true; },
      emit(ev, ...a) { if (handlers[ev]) handlers[ev](...a); },
    };
    state.procs.push({ cmd: c, proc });
    if (c.includes('npm')) {
      setTimeout(() => {
        state.files.set(electron, 'exe');
        proc.emit('exit', 0);
      }, 0);
    } else {
      state.alive.add(proc.pid);
      if (writeInstance) {
        state.files.set(instancePath, JSON.stringify({ pid: proc.pid, owner: DESKTOP_OWNER, startedAt: 1 }));
      }
    }
    return proc;
  };
  const spawnSyncFn = (cmd, args, opts) => {
    state.spawns.push({ cmd, args, opts, sync: true });
    return { status: 0 };
  };
  const mgr = createDesktopManager({
    root,
    env: { APPDATA: 'C:/fake/appdata', ...env },
    platform,
    spawnFn,
    spawnSyncFn,
    existsFn,
    readFileFn,
    aliveFn,
    killFn,
    sleepFn,
    readyTimeoutMs: 120,
    installTimeoutMs: 2000,
  });
  return { mgr, state, root, desktop, electron, mainMjs, userDataDir, instancePath };
}

test('M1 辅助函数：默认 userData / Electron 路径 / 平台支持', () => {
  assert.equal(defaultUserDataDir({ APPDATA: 'C:/A' }, 'win32'), join('C:/A', 'dsh-whale-live2d-desktop'));
  assert.equal(defaultUserDataDir({ WHALE_DESKTOP_USER_DATA: 'C:/X', APPDATA: 'C:/A' }, 'win32'), 'C:/X');
  assert.equal(defaultUserDataDir({ XDG_CONFIG_HOME: '/x' }, 'linux'), join('/x', 'dsh-whale-live2d-desktop'));
  assert.equal(electronBinary('C:/P', 'win32'), join('C:/P', 'desktop', 'node_modules', 'electron', 'dist', 'electron.exe'));
  assert.match(electronBinary('C:/P', 'linux'), /electron$/);
  assert.equal(desktopSupported('win32'), true);
  assert.equal(desktopSupported('linux'), false);
  assert.ok(DEFAULT_ELECTRON_MIRROR.startsWith('https://'));
});

test('M2 首次启动：先 npm 安装 Electron 再启动，带 —bridge 与 OWNER、去掉 ELECTRON_RUN_AS_NODE', async () => {
  const h = harness({ installed: false, env: { ELECTRON_RUN_AS_NODE: '1' } });
  const st = await h.mgr.start({ bridgeUrl: 'http://127.0.0.1:8765/' });
  assert.equal(h.state.spawns.length, 2);
  const [install, run] = h.state.spawns;
  assert.match(install.cmd, /npm/);
  assert.deepEqual(install.args, ['install', '--no-fund', '--no-audit', '--loglevel=error']);
  assert.equal(install.opts.cwd, h.desktop);
  assert.equal(install.opts.env.ELECTRON_MIRROR, DEFAULT_ELECTRON_MIRROR);
  assert.equal(install.opts.env.ELECTRON_RUN_AS_NODE, undefined, '安装进程不能继承 ELECTRON_RUN_AS_NODE');
  assert.equal(install.opts.shell, true, 'Windows 下 npm 经 shell 启动');
  assert.equal(run.cmd, h.electron);
  assert.deepEqual(run.args, [h.mainMjs, '--bridge', 'http://127.0.0.1:8765']);
  assert.equal(run.opts.env.WHALE_DESKTOP_OWNER, DESKTOP_OWNER);
  assert.equal(run.opts.env.ELECTRON_RUN_AS_NODE, undefined, 'Electron 不能继承 ELECTRON_RUN_AS_NODE');
  assert.equal(run.opts.cwd, h.desktop);
  assert.equal(st.running, true);
  assert.equal(st.installed, true);
  assert.equal(st.error, '');
  assert.equal(st.code, '');
  assert.equal(st.starting, false);
  assert.equal(st.installing, false);
  assert.ok(st.pid > 0);
  assert.equal(st.owner, DESKTOP_OWNER);
});

test('M3 已安装：直接启动、不跑 npm；无 bridgeUrl 时不带 --bridge；status 字段完整', async () => {
  const h = harness();
  const s0 = h.mgr.status();
  assert.equal(s0.supported, true);
  assert.equal(s0.installed, true);
  assert.equal(s0.running, false);
  assert.equal(s0.pid, 0);
  assert.equal(s0.owner, '');
  assert.equal(s0.error, '');
  assert.equal(s0.desktopDir, h.desktop);
  assert.equal(s0.userDataDir, h.userDataDir);
  const st = await h.mgr.start({});
  assert.equal(h.state.spawns.length, 1);
  assert.equal(h.state.spawns[0].cmd, h.electron);
  assert.deepEqual(h.state.spawns[0].args, [h.mainMjs]);
  assert.equal(st.running, true);
  assert.equal(h.mgr.scan().running, true);
  assert.equal(h.mgr.scan().managed, true);
});

test('M4 非 Windows：不支持，start 返回 unsupported_platform，不 spawn', async () => {
  const h = harness({ platform: 'linux' });
  assert.equal(h.mgr.status().supported, false);
  const st = await h.mgr.start({});
  assert.equal(st.running, false);
  assert.equal(st.code, 'unsupported_platform');
  assert.match(st.error, /仅支持 Windows/);
  assert.equal(h.state.spawns.length, 0);
});

test('M5 外部实例（owner 非本插件）：start 不接管不重复拉起；dispose 不杀；stop 可停止', async () => {
  const h = harness();
  h.state.files.set(h.instancePath, JSON.stringify({ pid: 7777, owner: '' }));
  h.state.alive.add(7777);
  const s = h.mgr.status();
  assert.equal(s.running, true);
  assert.equal(s.owner, 'external');
  assert.equal(s.pid, 7777);
  const st = await h.mgr.start({});
  assert.equal(st.running, true);
  assert.equal(h.state.spawns.length, 0, '已有实例不应再 spawn');
  h.mgr.dispose();
  assert.equal(h.state.kills.length, 0, 'dispose 不杀外部启动的桌宠');
  assert.equal(h.state.alive.has(7777), true);
  const s2 = await h.mgr.stop();
  assert.deepEqual(h.state.kills, [{ pid: 7777, sync: false }]);
  assert.equal(s2.running, false);
});

test('M6 本插件接管实例（owner=本插件）：dispose 同步结束', async () => {
  const h = harness();
  h.state.files.set(h.instancePath, JSON.stringify({ pid: 8888, owner: DESKTOP_OWNER }));
  h.state.alive.add(8888);
  assert.equal(h.mgr.status().running, true);
  h.mgr.dispose();
  assert.deepEqual(h.state.kills, [{ pid: 8888, sync: true }]);
  assert.equal(h.mgr.status().running, false);
});

test('M7 缺 main.mjs：不 spawn，报 missing_main', async () => {
  const h = harness({ mainExists: false });
  const st = await h.mgr.start({});
  assert.equal(st.running, false);
  assert.equal(st.code, 'missing_main');
  assert.match(st.error, /main\.mjs/);
  assert.equal(h.state.spawns.length, 0);
});

test('M8 npm 不可用：报 install_failed 与 Node/npm 提示，不再启动 Electron', async () => {
  const h = harness({ installed: false, failNpm: true });
  const st = await h.mgr.start({});
  assert.equal(st.running, false);
  assert.equal(st.installed, false);
  assert.equal(st.code, 'install_failed');
  assert.match(st.error, /npm/);
  assert.equal(h.state.spawns.filter((s) => s.cmd === h.electron).length, 0);
});

test('M9 启动后非零退出：status 记录 desktop_exited 与退出码', async () => {
  const h = harness();
  await h.mgr.start({});
  const proc = h.state.procs.find((p) => p.cmd === h.electron).proc;
  h.state.alive.delete(proc.pid);
  proc.emit('exit', 3);
  const s = h.mgr.status();
  assert.equal(s.running, false);
  assert.equal(s.code, 'desktop_exited');
  assert.match(s.error, /已退出（code 3）/);
});

test('M10 启动超时未就绪：杀掉子进程并报 not_ready', async () => {
  const h = harness({ writeInstance: false });
  const st = await h.mgr.start({});
  assert.equal(st.running, false);
  assert.equal(st.code, 'not_ready');
  assert.equal(h.state.kills.length, 1);
  assert.equal(h.state.kills[0].sync, false);
});

test('M11 stop 后再 start 可重新拉起', async () => {
  const h = harness();
  await h.mgr.start({});
  assert.equal(h.mgr.status().running, true);
  const s1 = await h.mgr.stop();
  assert.equal(s1.running, false);
  const s2 = await h.mgr.start({});
  assert.equal(s2.running, true);
  assert.equal(h.state.spawns.filter((s) => s.cmd === h.electron).length, 2);
});
