// desktop-manager.mjs —— Windows 桌面悬浮窗（Electron 可选组件）的启动/停止/自动安装管理（零依赖）。
// 供 DSH 界面挂件与插件自动启动使用：插件启用后默认自动启动桌宠；首次若未装 Electron 会在
// desktop/ 下自动 `npm install`（约 100–370 MB，可用 WHALE_ELECTRON_MIRROR 换 Electron 源）。
// 不读写 profile 配置；状态经 /dsh-whale-live2d/api/status 暴露给挂件。
import { existsSync, readFileSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const DESKTOP_APP_NAME = 'dsh-whale-live2d-desktop';
export const DESKTOP_OWNER = 'dsh-whale-live2d-plugin';
export const DEFAULT_ELECTRON_MIRROR = 'https://npmmirror.com/mirrors/electron/';

export function desktopDir(root) { return join(root, 'desktop'); }

export function electronBinary(root, platform = process.platform) {
  const dist = join(desktopDir(root), 'node_modules', 'electron', 'dist');
  if (platform === 'win32') return join(dist, 'electron.exe');
  if (platform === 'darwin') return join(dist, 'Electron.app', 'Contents', 'MacOS', 'Electron');
  return join(dist, 'electron');
}

export function defaultUserDataDir(env = process.env, platform = process.platform) {
  if (env.WHALE_DESKTOP_USER_DATA) return env.WHALE_DESKTOP_USER_DATA;
  if (platform === 'win32') return join(env.APPDATA || join(homedir(), 'AppData', 'Roaming'), DESKTOP_APP_NAME);
  if (platform === 'darwin') return join(homedir(), 'Library', 'Application Support', DESKTOP_APP_NAME);
  return join(env.XDG_CONFIG_HOME || join(homedir(), '.config'), DESKTOP_APP_NAME);
}

export function desktopSupported(platform = process.platform) { return platform === 'win32'; }

const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const errMsg = (e) => String(e && e.message ? e.message : e);

function defaultAlive(pid) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) return false;
  try { process.kill(n, 0); return true; } catch (e) { return e && e.code === 'EPERM'; }
}

function makeKill(platform, spawnFn, spawnSyncFn) {
  return (pid, { sync = false } = {}) => {
    const n = Number(pid);
    if (!Number.isInteger(n) || n <= 0) return;
    if (platform === 'win32') {
      try {
        if (sync) spawnSyncFn('taskkill', ['/PID', String(n), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
        else spawnFn('taskkill', ['/PID', String(n), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
      } catch { /* ignore */ }
    } else {
      try { process.kill(n, 'SIGTERM'); } catch { /* ignore */ }
    }
  };
}

/**
 * @param {object} options
 * @param {string} options.root 插件根目录（含 desktop/）
 * @param {NodeJS.ProcessEnv} [options.env]
 * @param {NodeJS.Platform} [options.platform]
 * @param {Function} [options.spawnFn] 可注入（测试用）
 * @param {Function} [options.spawnSyncFn]
 * @param {Function} [options.existsFn]
 * @param {Function} [options.readFileFn]
 * @param {Function} [options.aliveFn]
 * @param {Function} [options.killFn] (pid, {sync}) => void
 * @param {Function} [options.sleepFn]
 * @param {number} [options.readyTimeoutMs]
 * @param {number} [options.installTimeoutMs]
 */
export function createDesktopManager(options = {}) {
  const root = options.root;
  if (!root) throw new Error('createDesktopManager: root is required');
  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  const spawnFn = options.spawnFn ?? spawn;
  const spawnSyncFn = options.spawnSyncFn ?? spawnSync;
  const existsFn = options.existsFn ?? ((p) => existsSync(p));
  const readFileFn = options.readFileFn ?? ((p) => readFileSync(p, 'utf8'));
  const aliveFn = options.aliveFn ?? defaultAlive;
  const killFn = options.killFn ?? makeKill(platform, spawnFn, spawnSyncFn);
  const sleepFn = options.sleepFn ?? delay;
  const readyTimeoutMs = options.readyTimeoutMs ?? 15000;
  const installTimeoutMs = options.installTimeoutMs ?? 15 * 60 * 1000;

  const dDir = desktopDir(root);
  const electronPath = electronBinary(root, platform);
  const mainMjs = join(dDir, 'main.mjs');
  const userDataDir = defaultUserDataDir(env, platform);
  const instancePath = join(userDataDir, 'instance.json');

  let child = null;
  let adoptedPid = 0;
  let installing = null;
  let starting = false;
  let stopping = false;
  let lastError = '';
  let lastErrorCode = '';

  function readInstance() {
    try {
      const raw = readFileFn(instancePath);
      if (!raw) return null;
      const obj = JSON.parse(raw);
      if (!obj || typeof obj !== 'object') return null;
      const pid = Number(obj.pid);
      if (!Number.isInteger(pid) || pid <= 0) return null;
      return { pid, owner: typeof obj.owner === 'string' ? obj.owner : '', startedAt: obj.startedAt ?? null };
    } catch { return null; }
  }

  function scan() {
    if (child && child.pid && aliveFn(child.pid)) return { running: true, pid: child.pid, owner: DESKTOP_OWNER, managed: true };
    if (child && child.pid && !aliveFn(child.pid)) child = null;
    if (adoptedPid && aliveFn(adoptedPid)) return { running: true, pid: adoptedPid, owner: DESKTOP_OWNER, managed: true };
    const inst = readInstance();
    if (inst && aliveFn(inst.pid)) {
      if (inst.owner === DESKTOP_OWNER) { adoptedPid = inst.pid; return { running: true, pid: inst.pid, owner: DESKTOP_OWNER, managed: true }; }
      return { running: true, pid: inst.pid, owner: inst.owner || 'external', managed: false };
    }
    return { running: false, pid: 0, owner: '', managed: false };
  }

  function status() {
    const s = scan();
    return {
      supported: desktopSupported(platform),
      installed: existsFn(electronPath),
      running: s.running,
      pid: s.pid || 0,
      owner: s.owner,
      starting: Boolean(starting),
      installing: Boolean(installing),
      error: lastError,
      code: lastErrorCode,
      desktopDir: dDir,
      userDataDir,
    };
  }

  function install() {
    if (installing) return installing;
    lastError = '';
    lastErrorCode = '';
    const npm = env.WHALE_NPM || 'npm';
    const args = ['install', '--no-fund', '--no-audit', '--loglevel=error'];
    const installEnv = { ...env, ELECTRON_MIRROR: env.WHALE_ELECTRON_MIRROR || env.ELECTRON_MIRROR || DEFAULT_ELECTRON_MIRROR };
    delete installEnv.ELECTRON_RUN_AS_NODE;
    installing = new Promise((resolve) => {
      let done = false;
      const finish = (err) => {
        if (done) return;
        done = true;
        if (err) { lastError = err; lastErrorCode = 'install_failed'; }
        installing = null;
        resolve();
      };
      let proc;
      try {
        proc = spawnFn(npm, args, { cwd: dDir, env: installEnv, shell: platform === 'win32', stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
      } catch (e) {
        finish(`无法运行 npm（需要系统 PATH 中有 Node.js/npm）：${errMsg(e)}`);
        return;
      }
      let errTail = '';
      try { proc.stderr && proc.stderr.on && proc.stderr.on('data', (d) => { errTail = (errTail + String(d)).slice(-1500); }); } catch { /* ignore */ }
      const timer = setTimeout(() => { try { proc.kill && proc.kill(); } catch { /* ignore */ } finish('安装桌面组件超时（15 分钟）；可改用 desktop/start.cmd 手动安装 Electron'); }, installTimeoutMs);
      let settled = false;
      const settle = (err) => { if (settled) return; settled = true; clearTimeout(timer); finish(err); };
      proc.on && proc.on('error', (e) => settle(`无法运行 npm（需要系统 PATH 中有 Node.js/npm）：${errMsg(e)}`));
      proc.on && proc.on('exit', (code) => {
        if (code === 0 && existsFn(electronPath)) settle(null);
        else if (code === 0) settle('npm install 完成但未找到 Electron 可执行文件');
        else settle(`Electron 安装失败（npm exit ${code}）：${(errTail.trim().slice(-300) || '无输出')}`);
      });
    });
    return installing;
  }

  async function startCore({ bridgeUrl = '' } = {}) {
    lastError = '';
    lastErrorCode = '';
    if (!desktopSupported(platform)) {
      lastError = '桌面悬浮窗仅支持 Windows';
      lastErrorCode = 'unsupported_platform';
      return status();
    }
    if (scan().running) return status();
    if (starting) {
      const deadline = Date.now() + readyTimeoutMs + installTimeoutMs;
      while (starting && Date.now() < deadline) await sleepFn(120);
      return status();
    }
    starting = true;
    try {
      if (!existsFn(electronPath)) {
        await install();
        if (!existsFn(electronPath)) {
          if (!lastError) { lastError = '桌面组件未安装（Electron 不可用）'; lastErrorCode = 'not_installed'; }
          return status();
        }
      }
      if (!existsFn(mainMjs)) {
        lastError = '桌面组件入口 main.mjs 缺失；请重新安装插件';
        lastErrorCode = 'missing_main';
        return status();
      }
      const args = [mainMjs];
      const bridge = String(bridgeUrl || '').replace(/\/+$/, '');
      if (bridge) args.push('--bridge', bridge);
      // 子进程不能继承 ELECTRON_RUN_AS_NODE（否则 electron.exe 会当 Node 跑、没有窗口）。
      const spawnEnv = { ...env, WHALE_DESKTOP_OWNER: DESKTOP_OWNER };
      delete spawnEnv.ELECTRON_RUN_AS_NODE;
      let proc;
      try {
        proc = spawnFn(electronPath, args, { cwd: dDir, env: spawnEnv, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: false });
      } catch (e) {
        lastError = `无法启动桌面悬浮窗：${errMsg(e)}`;
        lastErrorCode = 'spawn_failed';
        return status();
      }
      child = proc;
      let errTail = '';
      try { proc.stderr && proc.stderr.on && proc.stderr.on('data', (d) => { errTail = (errTail + String(d)).slice(-1200); }); } catch { /* ignore */ }
      proc.on && proc.on('error', (e) => {
        if (child === proc) child = null;
        lastError = `桌面悬浮窗启动失败：${errMsg(e)}`;
        lastErrorCode = 'spawn_failed';
      });
      proc.on && proc.on('exit', (code) => {
        if (child === proc) child = null;
        if (!stopping && code !== 0 && code !== null && code !== undefined && !lastError) {
          lastError = `桌面悬浮窗已退出（code ${code}）${errTail.trim() ? '：' + errTail.trim().slice(-200) : ''}`;
          lastErrorCode = 'desktop_exited';
        }
      });
      const deadline = Date.now() + readyTimeoutMs;
      while (Date.now() < deadline) {
        const inst = readInstance();
        if (inst && aliveFn(inst.pid)) {
          if (inst.owner === DESKTOP_OWNER) adoptedPid = inst.pid;
          return status();
        }
        if (proc && proc.pid && !aliveFn(proc.pid)) break;
        await sleepFn(150);
      }
      if (!lastError) { lastError = '桌面悬浮窗未在预期时间内就绪'; lastErrorCode = 'not_ready'; }
      try { killFn(proc && proc.pid, { sync: false }); } catch { /* ignore */ }
      if (child === proc) child = null;
      return status();
    } finally {
      starting = false;
    }
  }

  /** 对外入口：start 完成后 starting 必为 false（返回的状态快照与 finally 一致）。 */
  async function start(opts = {}) {
    try {
      const st = await startCore(opts);
      return { ...st, starting: false };
    } finally {
      starting = false;
    }
  }

  async function stop() {
    lastError = '';
    lastErrorCode = '';
    stopping = true;
    try {
      const s = scan();
      const pid = s.running ? s.pid : 0;
      if (child) child = null;
      adoptedPid = 0;
      if (pid) killFn(pid, { sync: false });
      const deadline = Date.now() + 4000;
      while (Date.now() < deadline) {
        const inst = readInstance();
        const alive = (pid ? aliveFn(pid) : false) || (inst ? aliveFn(inst.pid) : false);
        if (!alive) break;
        await sleepFn(120);
      }
      if (pid && aliveFn(pid)) { lastError = '桌面悬浮窗未能停止'; lastErrorCode = 'stop_failed'; }
      return status();
    } finally {
      stopping = false;
    }
  }

  /** 插件停用/宿主退出时的同步清理：只结束本插件拉起/接管的桌宠（外部手动启动的不动）。 */
  function dispose() {
    try {
      const s = scan();
      if (s.running && s.managed && s.pid) killFn(s.pid, { sync: true });
      if (child) { try { child.kill && child.kill(); } catch { /* ignore */ } child = null; }
      adoptedPid = 0;
    } catch { /* ignore */ }
  }

  return { start, stop, dispose, status, install, scan, electronPath, userDataDir, instancePath, desktopDir: dDir, mainMjs };
}
