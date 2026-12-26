// electron-install.test.mjs —— Electron 直连下载安装器：纯函数（E1）+ 本地 HTTP 假 ZIP 端到端解压/换源/失败（E2–E4）；不访问外网
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  ELECTRON_FALLBACK_VERSION,
  readElectronVersion,
  electronZipUrl,
  mirrorCandidates,
  electronTargets,
  installElectron,
} from '../desktop/install-electron.mjs';

function makeZip(dir) {
  // Windows 10+ 自带 bsdtar（tar.exe）可用 -a 按扩展名生成 ZIP
  const src = mkdtempSync(join(tmpdir(), 'whale-zip-src-'));
  const files = {
    'electron.exe': 'MZ fake electron',
    'resources/default_app.asar': 'asar',
    'locales/en-US.pak': 'pak',
    'version': '45.8.2',
  };
  for (const [rel, content] of Object.entries(files)) {
    const fp = join(src, ...rel.split('/'));
    mkdirSync(dirname(fp), { recursive: true });
    writeFileSync(fp, content);
  }
  const zip = join(dir, 'app.zip');
  const r = spawnSync('tar', ['-a', '-cf', zip, '-C', src, '.'], { windowsHide: true });
  assert.equal(r.status, 0, 'tar 生成测试 ZIP 失败: ' + String(r.stderr || r.error || ''));
  rmSync(src, { recursive: true, force: true });
  return zip;
}

function makeDesktop() {
  const dir = mkdtempSync(join(tmpdir(), 'whale-desktop-'));
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'dsh-whale-live2d-desktop', devDependencies: { electron: '45.8.2' } }));
  return dir;
}

test('E1 纯函数：版本读取 / ZIP 地址 / 镜像顺序 / 目标路径', () => {
  const dir = makeDesktop();
  try {
    assert.equal(readElectronVersion(dir), '45.8.2');
    const d2 = mkdtempSync(join(tmpdir(), 'whale-desktop2-'));
    writeFileSync(join(d2, 'package.json'), JSON.stringify({ devDependencies: { electron: '^46.1.0' } }));
    assert.equal(readElectronVersion(d2), '46.1.0');
    rmSync(d2, { recursive: true, force: true });
    assert.equal(readElectronVersion('C:/no/such/dir'), ELECTRON_FALLBACK_VERSION);
  } finally { rmSync(dir, { recursive: true, force: true }); }
  assert.equal(electronZipUrl('https://npmmirror.com/mirrors/electron/', '45.8.2'), 'https://npmmirror.com/mirrors/electron/45.8.2/electron-v45.8.2-win32-x64.zip');
  assert.equal(electronZipUrl('https://github.com/electron/electron/releases/download', '45.8.2'), 'https://github.com/electron/electron/releases/download/v45.8.2/electron-v45.8.2-win32-x64.zip');
  assert.throws(() => electronZipUrl('https://x', '1.0.0', 'linux'), /仅支持 Windows/);
  const def = mirrorCandidates({});
  assert.equal(def.length, 3);
  assert.match(def[0], /npmmirror/);
  assert.match(def[2], /github\.com\/electron\/electron\/releases\/download/);
  assert.deepEqual(mirrorCandidates({ WHALE_ELECTRON_MIRROR: 'https://mirror.example/e' }), ['https://mirror.example/e']);
  const t = electronTargets('C:/P', 'win32');
  assert.equal(t.distDir, join('C:/P', 'node_modules', 'electron', 'dist'));
  assert.equal(t.binPath, join('C:/P', 'node_modules', 'electron', 'dist', 'electron.exe'));
});

test('E2 下载并解压：本地 HTTP 提供 ZIP → dist/electron.exe 就位、写入 path.txt、有进度；第二次跳过', async () => {
  const work = mkdtempSync(join(tmpdir(), 'whale-e2-'));
  const zip = makeZip(work);
  const desktop = makeDesktop();
  const bytes = readFileSync(zip);
  const server = createServer((req, res) => {
    if (req.url === '/1.2.3/electron-v1.2.3-win32-x64.zip') {
      res.writeHead(200, { 'content-type': 'application/zip', 'content-length': bytes.length });
      res.end(bytes);
    } else { res.writeHead(404); res.end('no'); }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  try {
    const events = [];
    const result = await installElectron({
      desktopDir: desktop,
      platform: 'win32',
      version: '1.2.3',
      mirror: [`http://127.0.0.1:${port}`],
      minBytes: 16,
      log: (m) => events.push(m),
      onProgress: (p) => events.push(p),
    });
    assert.equal(result.ok, true);
    assert.equal(result.version, '1.2.3');
    assert.equal(existsSync(result.binPath), true);
    assert.equal(existsSync(join(desktop, 'node_modules', 'electron', 'dist', 'resources', 'default_app.asar')), true);
    assert.equal(readFileSync(join(desktop, 'node_modules', 'electron', 'path.txt'), 'utf8'), 'electron.exe');
    assert.ok(events.some((e) => e && typeof e === 'object' && e.received > 0 && e.total === bytes.length), '应上报下载进度');
    const again = await installElectron({ desktopDir: desktop, platform: 'win32', version: '1.2.3', mirror: ['http://127.0.0.1:1'], minBytes: 16 });
    assert.equal(again.skipped, true, '已安装应跳过');
  } finally {
    server.close();
    rmSync(work, { recursive: true, force: true });
    rmSync(desktop, { recursive: true, force: true });
  }
});

test('E3 换源：第一个源 404，自动换下一个；E4 全部失败给出可操作错误', async () => {
  const work = mkdtempSync(join(tmpdir(), 'whale-e3-'));
  const zip = makeZip(work);
  const bytes = readFileSync(zip);
  const server = createServer((req, res) => {
    if (req.url.startsWith('/good/')) {
      res.writeHead(200, { 'content-type': 'application/zip', 'content-length': bytes.length });
      res.end(bytes);
    } else { res.writeHead(404); res.end('no'); }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const desktop = makeDesktop();
  try {
    const logs = [];
    const r = await installElectron({
      desktopDir: desktop, platform: 'win32', version: '1.2.3',
      mirror: [`http://127.0.0.1:${port}/bad`, `http://127.0.0.1:${port}/good`],
      minBytes: 16, log: (m) => logs.push(m),
    });
    assert.equal(r.ok, true);
    assert.equal(r.binPath, join(desktop, 'node_modules', 'electron', 'dist', 'electron.exe'));
    assert.ok(logs.some((m) => /该源失败/.test(m)), '应记录失败源并切换');
  } finally { server.close(); rmSync(work, { recursive: true, force: true }); rmSync(desktop, { recursive: true, force: true }); }
  const desktop2 = makeDesktop();
  try {
    await assert.rejects(
      () => installElectron({ desktopDir: desktop2, platform: 'win32', version: '1.2.3', mirror: ['http://127.0.0.1:1'], minBytes: 16, timeoutMs: 2000 }),
      /无法下载 Electron/,
    );
  } finally { rmSync(desktop2, { recursive: true, force: true }); }
});
