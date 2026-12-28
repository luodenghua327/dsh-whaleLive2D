// 离线待机与补画页面真实首帧验证：在隔离 Electron 渲染进程中打开生成的单文件 HTML，
// 等待页面就绪并从 #newFrame 画布读取像素，确认不是空白/报错占位页。不连接、不重启任何用户实例。
// 用法：node test/e2e-idle.mjs [--out <证据目录>]
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const outDir = args.includes('--out') ? resolve(args[args.indexOf('--out') + 1]) : '';
if (outDir) mkdirSync(outDir, { recursive: true });
const electronExe = process.env.WHALE_TEST_ELECTRON ||
  join(process.env.LOCALAPPDATA || '', 'dsh-whale-live2d', 'electron', 'dist', 'electron.exe');
if (!existsSync(electronExe)) throw new Error('找不到本机 Electron：' + electronExe);

const temp = mkdtempSync(join(tmpdir(), 'whale-idle-e2e-'));
const htmlPath = join(ROOT, 'demo', '待机与补画.html');
const userDataPath = join(temp, 'userdata');
const resultPath = join(temp, 'result.json');
const shotPath = join(temp, 'offline-idle-firstframe.png');
const mainPath = join(temp, 'main.cjs');
writeFileSync(mainPath, `
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const htmlPath = process.env.WHALE_IDLE_HTML;
const resultPath = process.env.WHALE_IDLE_RESULT;
const shotPath = process.env.WHALE_IDLE_SHOT;
app.setPath('userData', process.env.WHALE_IDLE_USER_DATA);
app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false, width: 1280, height: 900,
    webPreferences: { backgroundThrottling: false, contextIsolation: true, nodeIntegration: false },
  });
  const errors = [];
  win.webContents.on('console-message', (_e, level, message) => { if (level >= 2) errors.push(String(message)); });
  win.webContents.on('did-fail-load', (_e, code, desc) => errors.push('did-fail-load ' + code + ' ' + desc));
  let loadError = null;
  try { await win.loadFile(htmlPath); } catch (e) { loadError = String(e && e.message || e); }
  const started = Date.now();
  let state = null;
  while (Date.now() - started < 10000) {
    try {
      state = await win.webContents.executeJavaScript(\`(() => {
        const ready = document.body?.dataset?.ready === 'true';
        const loadText = document.getElementById('load')?.textContent || '';
        const engine = document.getElementById('engine')?.textContent || '';
        const c = document.getElementById('newFrame');
        let nonTransparent = 0, total = 0;
        if (c && c.width && c.height) {
          total = c.width * c.height;
          const data = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
          for (let i = 3; i < data.length; i += 4) if (data[i] > 0) nonTransparent++;
        }
        const old = document.getElementById('oldFrame');
        return { ready, loadText, engine, nonTransparent, total, oldWidth: old?.width || 0, oldHeight: old?.height || 0 };
      })()\`);
    } catch (e) { errors.push('eval ' + String(e && e.message || e)); }
    if (state && (state.ready || state.loadText.startsWith('预览加载失败'))) break;
    await new Promise((r) => setTimeout(r, 80));
  }
  let screenshot = false;
  try {
    await new Promise((r) => setTimeout(r, 120));
    const img = await win.webContents.capturePage();
    fs.writeFileSync(shotPath, img.toPNG());
    screenshot = true;
  } catch (e) { errors.push('capture ' + String(e && e.message || e)); }
  const result = { ok: !!(state && state.ready && state.nonTransparent > 1000 && state.engine), loadError, errors, screenshot, ...state, elapsedMs: Date.now() - started };
  fs.writeFileSync(resultPath, JSON.stringify(result, null, 2) + '\\n');
  app.exit(result.ok ? 0 : 1);
}).catch((e) => {
  try { fs.writeFileSync(resultPath, JSON.stringify({ ok: false, fatal: String(e && e.stack || e) }, null, 2) + '\\n'); } catch {}
  app.exit(1);
});
`);

const dirs = {};
mkdirSync(userDataPath, { recursive: true });
for (const name of ['appdata', 'localappdata', 'temp']) {
  dirs[name] = join(temp, name);
  mkdirSync(dirs[name], { recursive: true });
}
const env = {
  ...process.env,
  APPDATA: dirs.appdata, LOCALAPPDATA: dirs.localappdata,
  TMP: dirs.temp, TEMP: dirs.temp, WHALE_DESKTOP_DISABLE: '1',
  WHALE_IDLE_HTML: htmlPath, WHALE_IDLE_RESULT: resultPath, WHALE_IDLE_SHOT: shotPath, WHALE_IDLE_USER_DATA: userDataPath,
};
delete env.ELECTRON_RUN_AS_NODE;

const child = spawn(electronExe, [mainPath], {
  env, cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
});
let stdout = '', stderr = '';
child.stdout.on('data', (d) => { stdout = (stdout + d).slice(-4000); });
child.stderr.on('data', (d) => { stderr = (stderr + d).slice(-4000); });
const exit = await new Promise((resolveExit) => child.once('exit', (code, signal) => resolveExit({ code, signal })));
let result = null;
try { result = JSON.parse(readFileSync(resultPath, 'utf8')); } catch {}
if (outDir) {
  if (result) writeFileSync(join(outDir, 'idle-offline-report.json'), JSON.stringify(result, null, 2) + '\n');
  if (existsSync(shotPath)) writeFileSync(join(outDir, '05-idle-offline-firstframe.png'), readFileSync(shotPath));
}
assert.equal(result?.ok, true, `离线待机页面首帧验证失败: exit=${JSON.stringify(exit)} result=${JSON.stringify(result)} stderr=${stderr} stdout=${stdout}`);
assert.equal(result.loadText.startsWith('预览加载失败'), false);
assert.ok(result.nonTransparent > 1000, `首帧非透明像素过少: ${result.nonTransparent}`);
assert.ok(result.engine, '未显示渲染引擎标签');
console.log(`PASS 离线待机页面真实首帧：ready=${result.ready} engine=${result.engine} 非透明像素=${result.nonTransparent}/${result.total} 截图=${result.screenshot}`);
console.log(`PASS ALL 离线待机首帧检查通过`);
try { spawnSync(process.execPath, ['-e', `require('node:fs').rmSync(${JSON.stringify(temp)},{recursive:true,force:true})`], { stdio: 'ignore', windowsHide: true }); } catch {}

