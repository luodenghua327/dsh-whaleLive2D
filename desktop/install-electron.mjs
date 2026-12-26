#!/usr/bin/env node
// install-electron.mjs —— 直接下载 Electron 官方 ZIP 并解压到 desktop/node_modules/electron/dist。
// 不依赖 npm / lockfile（npm 12 会因 lockfile 里的跨源 resolved 地址拒绝安装）；默认走 npmmirror 镜像，GitHub Release 兜底；
// 镜像可用环境变量 WHALE_ELECTRON_MIRROR 覆盖（npmmirror 目录风格或 GitHub release 目录风格均可），PATH 上需要 node（DSH 宿主自带）。
// 用法：node install-electron.mjs（插件自动安装、desktop/start.cmd、npm --prefix desktop start 均调用本文件）。
import { createWriteStream, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export const ELECTRON_FALLBACK_VERSION = '45.8.2';
const HERE = dirname(fileURLToPath(import.meta.url));

/** 从 desktop/package.json 的 devDependencies.electron 读出版本号；读不到用兜底版本。 */
export function readElectronVersion(desktopDir = HERE) {
  try {
    const pkg = JSON.parse(readFileSync(join(desktopDir, 'package.json'), 'utf8'));
    const spec = String(pkg && pkg.devDependencies ? pkg.devDependencies.electron : '');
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

export function electronTargets(desktopDir = HERE, platform = process.platform) {
  const distDir = join(desktopDir, 'node_modules', 'electron', 'dist');
  const bin = platform === 'win32' ? 'electron.exe' : platform === 'darwin' ? 'Electron.app/Contents/MacOS/Electron' : 'electron';
  return { distDir, binPath: join(distDir, ...bin.split('/')), pathFile: join(desktopDir, 'node_modules', 'electron', 'path.txt') };
}

/**
 * 下载并解压 Electron 到 desktop/node_modules/electron/dist；已存在则跳过。
 * @returns {Promise<{ok:true, skipped?:boolean, version:string, binPath:string, bytes?:number}>}
 */
export async function installElectron({ desktopDir = HERE, env = process.env, platform = process.platform, mirror, version, log = () => {}, onProgress = null, timeoutMs = 15 * 60 * 1000, minBytes = 10 * 1024 * 1024 } = {}) {
  if (platform !== 'win32') throw new Error('桌面悬浮窗仅支持 Windows');
  const { distDir, binPath, pathFile } = electronTargets(desktopDir, platform);
  const ver = version || readElectronVersion(desktopDir);
  if (existsSync(binPath)) return { ok: true, skipped: true, version: ver, binPath };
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
      try { mkdirSync(dirname(pathFile), { recursive: true }); writeFileSync(pathFile, 'electron.exe', 'utf8'); } catch { /* ignore */ }
      try { rmSync(zipPath, { force: true }); } catch { /* ignore */ }
      log(`Electron ${ver} 就绪：${binPath}`);
      return { ok: true, version: ver, binPath, bytes: received };
    } catch (e) {
      lastErr = `${url} → ${e && e.message ? e.message : e}`;
      log(`该源失败，换下一个：${lastErr}`);
      try { rmSync(zipPath, { force: true }); } catch { /* ignore */ }
    }
  }
  throw new Error(`无法下载 Electron：${lastErr || '没有可用镜像'}；可用环境变量 WHALE_ELECTRON_MIRROR 指定镜像，或手动运行 desktop/start.cmd 重试`);
}

// 直接运行：node install-electron.mjs
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const t0 = Date.now();
  let lastPaint = 0;
  installElectron({
    log: (m) => console.log(m),
    onProgress: (p) => {
      const now = Date.now();
      if (now - lastPaint < 400) return;
      lastPaint = now;
      if (p.total) process.stdout.write(`\r下载中 ${Math.round((100 * p.received) / p.total)}% (${(p.received / 1048576).toFixed(1)}/${(p.total / 1048576).toFixed(1)} MB)  `);
    },
  })
    .then(() => { process.stdout.write('\n'); console.log(`完成（${((Date.now() - t0) / 1000).toFixed(1)}s）`); process.exit(0); })
    .catch((e) => { process.stdout.write('\n'); console.error(String(e && e.message ? e.message : e)); process.exit(1); });
}
