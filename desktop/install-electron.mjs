#!/usr/bin/env node
// install-electron.mjs —— 直接下载 Electron 官方 ZIP 并解压到用户缓存目录（默认 %LOCALAPPDATA%\dsh-whale-live2d\electron）。
// 为什么不在插件目录里：DSH 的插件操作由内置 Electron 运行时以 Node 模式执行 pnpm remove；Electron 的 fs 会把
// 任何 *.asar 文件当虚拟目录处理，对它做 lstat/stat/readdir 会锁住该文件直到进程结束——旧布局把 Electron 装在
// 插件目录内（desktop/node_modules/electron/dist/resources/default_app.asar），pnpm 删除时被锁 → 无限重试 → DSH 操作超时。
// 不依赖 npm / lockfile；默认走 npmmirror 镜像，GitHub Release 兜底；镜像可用 WHALE_ELECTRON_MIRROR 覆盖；
// 安装目录可用 WHALE_ELECTRON_DIR 覆盖。PATH 上需要 node（插件自动安装、start.cmd 用系统 node；DSH 宿主也可用自带运行时）。
// 用法：node install-electron.mjs [--target <dir>] [--run <main.mjs> [args...]]
//   （插件自动安装、desktop/start.cmd、npm --prefix desktop start 均调用本文件）
import { createWriteStream, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir, tmpdir } from 'node:os';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export const ELECTRON_FALLBACK_VERSION = '45.8.2';
const HERE = dirname(fileURLToPath(import.meta.url));
const APP_DIR_NAME = 'dsh-whale-live2d';

export function electronExeName(platform = process.platform) {
  if (platform === 'win32') return 'electron.exe';
  if (platform === 'darwin') return 'Electron.app/Contents/MacOS/Electron';
  return 'electron';
}

/** Electron 安装根目录（用户缓存，不在插件目录内）。WHALE_ELECTRON_DIR 可覆盖。 */
export function electronHome(env = process.env, platform = process.platform) {
  const custom = String(env.WHALE_ELECTRON_DIR || '').trim();
  if (custom) return custom;
  if (platform === 'win32') return join(env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), APP_DIR_NAME, 'electron');
  if (platform === 'darwin') return join(homedir(), 'Library', 'Caches', APP_DIR_NAME, 'electron');
  return join(env.XDG_CACHE_HOME || join(homedir(), '.cache'), APP_DIR_NAME, 'electron');
}

/** 从 desktop/package.json 的 electronVersion（旧版为 devDependencies.electron）读出版本号；读不到用兜底版本。 */
export function readElectronVersion(desktopDir = HERE) {
  try {
    const pkg = JSON.parse(readFileSync(join(desktopDir, 'package.json'), 'utf8'));
    const spec = String((pkg && pkg.electronVersion) || (pkg && pkg.devDependencies ? pkg.devDependencies.electron : '') || '');
    const m = spec.match(/\d+\.\d+\.\d+/);
    if (m) return m[0];
  } catch { /* ignore */ }
  return ELECTRON_FALLBACK_VERSION;
}

/** 把镜像基址 + 版本拼成 ZIP 下载地址；GitHub Release 用 v<版本> 目录，npmmirror 镜像用 <版本> 目录。 */
export function electronZipUrl(mirrorBase, version, platform = process.platform) {
  if (platform !== 'win32') throw new Error('桌面悬浮窗仅支持 Windows（Electron ZIP 仅提供 win32-x64）');
  const base = String(mirrorBase).replace(/\/+$/, '');
  const file = `electron-v${version}-win32-x64.zip`;
  if (/github\.com\/electron\/electron\/releases\/download$/i.test(base)) return `${base}/v${version}/${file}`;
  return `${base}/${version}/${file}`;
}

/** 下载源顺序：WHALE_ELECTRON_MIRROR > ELECTRON_MIRROR > npmmirror 两个入口 > GitHub Release。 */
export function mirrorCandidates(env = process.env) {
  const custom = String(env.WHALE_ELECTRON_MIRROR || env.ELECTRON_MIRROR || '').trim();
  if (custom) return [custom];
  return [
    'https://npmmirror.com/mirrors/electron',
    'https://registry.npmmirror.com/-/binary/electron',
    'https://github.com/electron/electron/releases/download',
  ];
}

/** 旧布局（Electron 装在 desktop/node_modules/electron 下）；0.2.2 起仅用于读取/清理旧安装。 */
export function electronTargets(desktopDir = HERE, platform = process.platform) {
  const distDir = join(desktopDir, 'node_modules', 'electron', 'dist');
  return { distDir, binPath: join(distDir, ...electronExeName(platform).split('/')), pathFile: join(desktopDir, 'node_modules', 'electron', 'path.txt') };
}

/** 以 targetDir 为 Electron 包目录（含 dist/ 与 path.txt）的路径。 */
export function electronTargetsAt(targetDir, platform = process.platform) {
  const distDir = join(targetDir, 'dist');
  return { distDir, binPath: join(distDir, ...electronExeName(platform).split('/')), pathFile: join(targetDir, 'path.txt') };
}

/**
 * 下载并解压 Electron；已存在则跳过。
 * 目标目录：targetDir > desktopDir/node_modules/electron（旧布局，仅测试/兼容）> electronHome(env, platform)。
 * @returns {Promise<{ok:true, skipped?:boolean, version:string, binPath:string, targetDir:string, bytes?:number}>}
 */
export async function installElectron({ desktopDir = null, targetDir = null, env = process.env, platform = process.platform, mirror, version, log = () => {}, onProgress = null, timeoutMs = 15 * 60 * 1000, minBytes = 10 * 1024 * 1024 } = {}) {
  if (platform !== 'win32') throw new Error('桌面悬浮窗仅支持 Windows');
  const target = targetDir || (desktopDir ? join(desktopDir, 'node_modules', 'electron') : electronHome(env, platform));
  const { distDir, binPath, pathFile } = electronTargetsAt(target, platform);
  const ver = version || readElectronVersion(desktopDir || HERE);
  if (existsSync(binPath)) return { ok: true, skipped: true, version: ver, binPath, targetDir: target };
  const mirrors = Array.isArray(mirror) ? mirror : mirror ? [mirror] : mirrorCandidates(env);
  const zipPath = join(tmpdir(), `dsh-whale-electron-v${ver}-win32-x64-${process.pid}.zip`);
  let lastErr = '';
  let received = 0;
  for (const base of mirrors) {
    const url = electronZipUrl(base, ver, platform);
    try {
      log(`下载 Electron ${ver}: ${url}`);
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), timeoutMs);
      try {
        const res = await fetch(url, { signal: ctl.signal, redirect: 'follow', headers: { 'user-agent': 'dsh-whale-live2d-installer' } });
        if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
        const total = Number(res.headers.get('content-length') || 0);
        received = 0;
        const out = createWriteStream(zipPath);
        const body = Readable.fromWeb(res.body);
        body.on('data', (chunk) => {
          received += chunk.length;
          if (onProgress) { try { onProgress({ received, total }); } catch { /* ignore */ } }
        });
        await pipeline(body, out);
        if (received < minBytes) throw new Error(`下载内容过小（${received} B）`);
      } finally { clearTimeout(timer); }
      rmSync(distDir, { recursive: true, force: true });
      mkdirSync(distDir, { recursive: true });
      log(`解压 Electron 到 ${distDir} …`);
      let ok = false;
      try {
        const r = spawnSync(env.WHALE_TAR || 'tar', ['-xf', zipPath, '-C', distDir], { windowsHide: true, timeout: 180000 });
        ok = r.status === 0;
      } catch { ok = false; }
      if (!ok) {
        // 兜底：PowerShell Expand-Archive（较慢，但 Windows 一定可用）
        try {
          const ps = spawnSync('powershell.exe', ['-NoProfile', '-Command', `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${distDir.replace(/'/g, "''")}' -Force`], { windowsHide: true, timeout: 600000 });
          ok = ps.status === 0;
        } catch { ok = false; }
      }
      if (!ok || !existsSync(binPath)) throw new Error('解压 Electron 失败（完成后未找到 electron.exe）');
      try { mkdirSync(dirname(pathFile), { recursive: true }); writeFileSync(pathFile, electronExeName(platform).split('/').pop(), 'utf8'); } catch { /* ignore */ }
      try { rmSync(zipPath, { force: true }); } catch { /* ignore */ }
      log(`Electron ${ver} 就绪：${binPath}`);
      return { ok: true, version: ver, binPath, targetDir: target, bytes: received };
    } catch (e) {
      lastErr = `${url} → ${e && e.message ? e.message : e}`;
      log(`该源失败，换下一个：${lastErr}`);
      try { rmSync(zipPath, { force: true }); } catch { /* ignore */ }
    }
  }
  throw new Error(`无法下载 Electron：${lastErr || '没有可用镜像'}；可用环境变量 WHALE_ELECTRON_MIRROR 指定镜像，或手动运行 desktop/start.cmd 重试`);
}

// 直接运行：node install-electron.mjs [--target <dir>] [--run <main.mjs> [args...]]
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  let target = null;
  let runArgs = null;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--target') { target = args[++i]; continue; }
    if (args[i] === '--run') { runArgs = args.slice(i + 1); break; }
    if (!args[i].startsWith('--')) break;
  }
  const t0 = Date.now();
  let lastPaint = 0;
  installElectron({
    targetDir: target,
    log: (m) => console.log(m),
    onProgress: (p) => {
      const now = Date.now();
      if (now - lastPaint < 400) return;
      lastPaint = now;
      if (p.total) process.stdout.write(`\r下载中 ${Math.round((100 * p.received) / p.total)}% (${(p.received / 1048576).toFixed(1)}/${(p.total / 1048576).toFixed(1)} MB)  `);
    },
  })
    .then((r) => {
      process.stdout.write('\n');
      console.log(`完成（${((Date.now() - t0) / 1000).toFixed(1)}s）`);
      if (runArgs && runArgs.length) {
        const runEnv = { ...process.env };
        delete runEnv.ELECTRON_RUN_AS_NODE;
        const child = spawnSync(r.binPath, runArgs, { stdio: 'inherit', env: runEnv, windowsHide: false });
        process.exit(typeof child.status === 'number' ? child.status : 1);
      }
      process.exit(0);
    })
    .catch((e) => { process.stdout.write('\n'); console.error(String(e && e.message ? e.message : e)); process.exit(1); });
}
