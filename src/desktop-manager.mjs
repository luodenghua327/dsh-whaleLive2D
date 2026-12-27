// desktop-manager.mjs —— Windows 桌面悬浮窗（Electron 可选组件）的启动/停止/自动安装管理（零依赖）。
// 供 DSH 界面挂件与插件自动启动使用：插件启用后默认自动启动桌宠；首次若未装 Electron 会直连下载到
// 用户缓存目录（%LOCALAPPDATA%\\dsh-whale-live2d\\electron；约 150 MB ZIP / 360 MB 解压；WHALE_ELECTRON_MIRROR 换源、WHALE_ELECTRON_DIR 换目录）。
// 不放进插件目录：Electron 的 fs 会把 *.asar 当虚拟目录并锁住文件，导致 DSH 的 pnpm remove 卡死/超时。
// 不读写 profile 配置；状态经 /dsh-whale-live2d/api/status 暴露给挂件。
import { existsSync, readFileSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { electronHome, installElectron } from '../desktop/install-electron.mjs';

export const DESKTOP_APP_NAME = 'dsh-whale-live2d-desktop';
export const DESKTOP_OWNER = 'dsh-whale-live2d-plugin';
export const DEFAULT_ELECTRON_MIRROR = 'https://npmmirror.com/mirrors/electron/';

export function desktopDir(root) { return join(root, 'desktop'); }

/** Electron 可执行文件路径：默认在用户缓存目录（%LOCALAPPDATA%\\dsh-whale-live2d\\electron\\dist，不在插件目录内）。 */
export function electronBinary(root, platform = process.platform, env = process.env) {
  void root;
  const dist = join(electronHome(env, platform), 'dist');
  if (platform === 'win32') return join(dist, 'electron.exe');
  if (platform === 'darwin') return join(dist, 'Electron.app', 'Contents', 'MacOS', 'Electron');
  return join(dist, 'electron');
}

/** 旧布局路径（0.2.0/0.2.1 把 Electron 装在插件目录内）；0.2.2 起仅用于回退读取与清理。 */
export function legacyElectronBinary(root, platform = process.platform) {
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
  // 安装方式：默认直连镜像下载 Electron ZIP 并解压到用户缓存目录（不依赖 npm/lockfile）；测试可注入 installFn。
  const homeDir = electronHome(env, platform);
  const installFn = options.installFn ?? ((opts) => installElectron({ targetDir: homeDir, env, ...opts }));
  const externalExe = electronBinary(root, platform, env);
  const legacyExe = legacyElectronBinary(root, platform);
  const legacyDir = join(dDir, 'node_modules');
  // 优先外部（用户缓存）安装；旧布局仅在外部未装时回退（升级过渡）。
  const currentElectron = () => (existsFn(externalExe) ? externalExe : existsFn(legacyExe) ? legacyExe : externalExe);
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
  let installProgress = null;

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
      installed: existsFn(currentElectron()),
      running: s.running,
      pid: s.pid || 0,
      owner: s.owner,
      starting: Boolean(starting),
      installing: Boolean(installing),
      installProgress: installProgress ? { received: installProgress.received, total: installProgress.total } : null,
      error: lastError,
      code: lastErrorCode,
      desktopDir: dDir,
      electronHome: homeDir,
      userDataDir,
    };
  }

  function install() {
    if (installing) return installing;
    lastError = '';
    lastErrorCode = '';
    installProgress = null;
    installing = new Promise((resolve) => {
      let done = false;
      let timer = null;
      const finish = (err) => {
        if (done) return;
        done = true;
        if (timer) clearTimeout(timer);
        if (err) { lastError = err; lastErrorCode = 'install_failed'; }
        installing = null;
        installProgress = null;
        resolve();
      };
      timer = setTimeout(() => finish('安装桌面组件超时（15 分钟）；可改用 desktop/start.cmd 重试'), installTimeoutMs);
      Promise.resolve()
        .then(() => installFn({ timeoutMs: installTimeoutMs, onProgress: (p) => { installProgress = p; } }))
        .then(
          () => { if (existsFn(currentElectron())) finish(null); else finish('Electron 安装完成但未找到可执行文件'); },
          (e) => finish(`Electron 安装失败：${errMsg(e)}`),
        );
    });
    return installing;
  }

  /** 清理旧布局（插件目录内的 desktop/node_modules）：用系统命令删除，避免 Electron 的 fs 对 *.asar 的锁定；
   *  仅在外部 Electron 已就绪时执行（旧目录可能正被使用），且只做一次。 */
  let legacyCleaned = false;
  function cleanupLegacy() {
    if (legacyCleaned) return false;
    try {
      if (!existsFn(externalExe) || !existsFn(legacyDir)) return false;
      legacyCleaned = true;
      if (platform === 'win32') spawnSyncFn('cmd', ['/c', 'rmdir', '/s', '/q', legacyDir], { stdio: 'ignore', windowsHide: true });
      else spawnSyncFn('rm', ['-rf', legacyDir], { stdio: 'ignore' });
      return true;
    } catch { return false; }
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
      if (!existsFn(currentElectron())) {
        await install();
        if (!existsFn(currentElectron())) {
          if (!lastError) { lastError = '桌面组件未安装（Electron 不可用）'; lastErrorCode = 'not_installed'; }
          return status();
        }
      }
      cleanupLegacy();
      const exe = currentElectron();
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
        proc = spawnFn(exe, args, { cwd: dDir, env: spawnEnv, stdio: ['ignore', 'ignore', 'pipe', 'ipc'], windowsHide: false });
      } catch (e) {
        lastError = `无法启动桌面悬浮窗：${errMsg(e)}`;
        lastErrorCode = 'spawn_failed';
        return status();
      }
      child = proc;
      // 只向亲自拉起且已明确开启气泡的子进程发送。接管的旧进程没有这条通道。
      const deliver = packet => {
        if (child !== proc || !proc.connected) return;
        try { proc.send({ type: 'whale:bubble', ...packet }, () => {}); } catch { /* 正在退出 */ }
      };
      proc.on?.('message', msg => {
        if (child === proc && msg?.type === 'whale:bubble-enabled') {
          options.onBubbleChannel?.(msg.enabled === true ? deliver : undefined);
        }
      });
      proc.on?.('disconnect', () => { if (child === proc) options.onBubbleChannel?.(); });
      let errTail = '';
      try { proc.stderr && proc.stderr.on && proc.stderr.on('data', (d) => { errTail = (errTail + String(d)).slice(-1200); }); } catch { /* ignore */ }
      proc.on && proc.on('error', (e) => {
        if (child === proc) { options.onBubbleChannel?.(); child = null; }
        lastError = `桌面悬浮窗启动失败：${errMsg(e)}`;
        lastErrorCode = 'spawn_failed';
      });
      proc.on && proc.on('exit', (code) => {
        if (child === proc) { options.onBubbleChannel?.(); child = null; }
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
    options.onBubbleChannel?.();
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
    options.onBubbleChannel?.();
    try {
      const s = scan();
      if (s.running && s.managed && s.pid) killFn(s.pid, { sync: true });
      if (child) { try { child.kill && child.kill(); } catch { /* ignore */ } child = null; }
      adoptedPid = 0;
    } catch { /* ignore */ }
  }

  return { start, stop, dispose, status, install, scan, cleanupLegacy, get electronPath() { return currentElectron(); }, electronHome: homeDir, userDataDir, instancePath, desktopDir: dDir, mainMjs };
}
