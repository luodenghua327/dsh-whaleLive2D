// Windows Electron 端到端验证：DSH 工具定义（模拟宿主）→ 控制 API → 控制桥 SSE → 真实桌宠窗口，
// 以及 MCP → 控制桥、断线重连、桌宠未启动预设置、吸附中调大小/透明度。
// 默认在临时目录隔离运行，不连接、不重启用户已经打开的桌宠；需要本机已安装 Electron（WHALE_TEST_ELECTRON 可覆盖）。
// 用法：node test/e2e-appearance.mjs [--out <证据目录>] [--keep] [--quiet-windows]
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { createServer as createHttpServer, request as httpRequest } from 'node:http';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const outDirArg = args.includes('--out') ? args[args.indexOf('--out') + 1] : '';
const keepTemp = args.includes('--keep') || process.env.WHALE_E2E_KEEP === '1';
const quietWindows = args.includes('--quiet-windows');
const outDir = outDirArg ? resolve(outDirArg) : '';
if (outDir) mkdirSync(outDir, { recursive: true });

const originalLocalAppData = process.env.LOCALAPPDATA || '';
const electronExe = process.env.WHALE_TEST_ELECTRON ||
  join(originalLocalAppData, 'dsh-whale-live2d', 'electron', 'dist', 'electron.exe');
if (!existsSync(electronExe)) throw new Error('找不到本机 Electron：' + electronExe);

// 隔离 HOME/APPDATA/TEMP 与 npm 缓存，避免读写用户真实 profile 或安装目录。
const temp = mkdtempSync(join(tmpdir(), 'whale-e2e-'));
const dirs = {};
for (const name of ['home', 'appdata', 'localappdata', 'temp', 'dsh', 'pilosa', 'lfai', 'cache', 'electron']) {
  dirs[name] = join(temp, name);
  mkdirSync(dirs[name], { recursive: true });
}
const baseEnv = {
  ...process.env,
  USERPROFILE: dirs.home, HOME: dirs.home, APPDATA: dirs.appdata, LOCALAPPDATA: dirs.localappdata,
  TMP: dirs.temp, TEMP: dirs.temp, DSH_HOME: dirs.dsh, PILOSA_HOME: dirs.pilosa, LFAI_HOME: dirs.lfai,
  WHALE_ELECTRON_DIR: join(dirs.electron, 'dist'), WHALE_DESKTOP_DISABLE: '1', npm_config_cache: dirs.cache,
};
delete baseEnv.ELECTRON_RUN_AS_NODE;

const report = { startedAt: new Date().toISOString(), quietWindows, checks: [], errors: [], screenshots: [] };
let checkCount = 0;
function pass(name, detail = '') {
  checkCount += 1;
  report.checks.push({ name, detail, ok: true });
  console.log(`PASS ${String(checkCount).padStart(3, '0')} ${name}${detail ? ' — ' + detail : ''}`);
}
async function evalUntil(cdp, expression, predicate, label, timeout = 8000) {
  const start = Date.now();
  let last;
  while (Date.now() - start < timeout) {
    try { last = await cdp.eval(expression); } catch (e) { last = String(e.message || e); }
    if (predicate(last)) return last;
    await delay(45);
  }
  throw new Error(`等待超时: ${label}; 最后值=${JSON.stringify(last)}`);
}

function freePort() {
  return new Promise((resolvePort, reject) => {
    const s = createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolvePort(port)); });
  });
}

// 本机 HTTP 代理：只用于隔离 E2E 注入握手失败/延迟与主动断开 SSE（不接触用户实例）。
// backendPort 可指向同一端口上重启后的新控制桥；hello 失败开关用于验证握手失败不会放行陈旧 SSE 默认值。
// 在控制桥处理完 hello 或 update 之后暂留响应，测试用户操作与 AI 命令交错的顺序。
function createBridgeProxy(backendPort, { failHello = false, delayHelloMs = 0 } = {}) {
  const state = { failHello, delayHelloMs, sseClients: new Set() };
  let hold = null;
  const server = createHttpServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const pathname = url.pathname;
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', async () => {
      const body = Buffer.concat(chunks);
      let mode = null;
      if (pathname === '/api/desktop-state' && req.method === 'POST') {
        try { mode = JSON.parse(body.toString('utf8')).mode; } catch {}
        if (mode === 'hello' && state.failHello) {
          res.writeHead(503, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: { code: 'test_handshake_unavailable' } }));
          return;
        }
        if (mode === 'hello' && state.delayHelloMs > 0) await delay(state.delayHelloMs);
      }
      let gate = hold && mode && mode === hold.mode ? hold : null;
      if (gate) gate.mode = null;
      if (gate?.before) {
        // 桌宠已经将菜单选择发出，但控制桥尚未收到。此时另一边可能又执行了一条命令。
        gate.ready();
        await gate.released;
        gate = null;
      }
      const headers = { ...req.headers, host: `127.0.0.1:${backendPort}` };
      delete headers.origin;
      const up = httpRequest({ host: '127.0.0.1', port: backendPort, path: req.url, method: req.method, headers }, (upRes) => {
        if (pathname === '/api/events') {
          state.sseClients.add(res);
          res.on('close', () => state.sseClients.delete(res));
          res.writeHead(upRes.statusCode || 200, upRes.headers);
          upRes.pipe(res);
          res.on('close', () => { try { upRes.destroy(); } catch {} });
          return;
        }
        if (gate) {
          const parts = [];
          upRes.on('data', (c) => parts.push(c));
          upRes.on('end', () => {
            gate.ready();
            gate.released.then(() => {
              try {
                res.writeHead(upRes.statusCode || 502, upRes.headers);
                res.end(Buffer.concat(parts));
              } catch {}
            });
          });
          return;
        }
        res.writeHead(upRes.statusCode || 502, upRes.headers);
        upRes.pipe(res);
      });
      up.on('error', () => { try { res.writeHead(502); res.end('bad gateway'); } catch {} });
      up.end(body);
    });
  });
  return new Promise((resolveProxy, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolveProxy({
        url: `http://127.0.0.1:${port}`,
        state,
        armUpdateHold(mode = 'update', { before = false } = {}) {
          assert.equal(hold, null);
          hold = { mode, before };
          hold.held = new Promise(resolve => { hold.ready = resolve; });
          hold.released = new Promise(resolve => { hold.release = resolve; });
        },
        waitUpdateHeld() { return hold.held; },
        releaseUpdate() { hold?.release(); hold = null; },
        dropSse() { for (const res of [...state.sseClients]) { try { res.destroy(); } catch {} } state.sseClients.clear(); },
        close() { hold?.release(); for (const res of [...state.sseClients]) { try { res.destroy(); } catch {} } return new Promise((r) => server.close(() => r())); },
      });
    });
  });
}

class CDP {
  constructor(url) { this.url = url; this.id = 0; this.pending = new Map(); }
  connect() {
    return new Promise((resolveConnect, reject) => {
      this.ws = new WebSocket(this.url);
      this.ws.addEventListener('open', () => resolveConnect());
      this.ws.addEventListener('error', (e) => reject(new Error('CDP 连接失败: ' + (e.message || e.type))));
      this.ws.addEventListener('message', (ev) => {
        let msg;
        try { msg = JSON.parse(ev.data); } catch { return; }
        if (!msg.id) return;
        const p = this.pending.get(msg.id);
        if (!p) return;
        this.pending.delete(msg.id);
        clearTimeout(p.timer);
        if (msg.error) p.reject(new Error('CDP ' + JSON.stringify(msg.error)));
        else p.resolve(msg.result);
      });
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolveSend, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error('CDP 超时: ' + method)); }, 10000);
      this.pending.set(id, { resolve: resolveSend, reject, timer });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) {
      throw new Error('页面求值失败: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    }
    return r.result?.value;
  }
  close() { try { this.ws?.close(); } catch {} }
}

async function createActor(port) {
  const plugin = await import('../src/index.mjs');
  let definition = null;
  const sections = [];
  const mockCtx = {
    provide() {},
    tools: {
      register(def) { definition = def; return () => {}; },
      get(name) { return name === definition?.name ? definition : undefined; },
    },
    systemPrompt: { section(section) { sections.push(section); return () => {}; } },
  };
  const api = plugin.apply(mockCtx, { bridgePort: port, autoStartDesktop: false });
  const bridge = await api.bridgeReady;
  await Promise.resolve();
  assert.equal(api.toolRegistered, true);
  assert.equal(definition.name, plugin.TOOL_NAME);
  const tool = (method, argsValue) => definition.execute({ method, args: argsValue }, {});
  const render = (method, result) => JSON.parse(definition.output.render({ method }, result)[0].text);
  return { api, bridge, bridgeUrl: bridge.url, definition, sections, tool, render };
}

async function httpJson(url, options) {
  const res = await fetch(url, { signal: AbortSignal.timeout(4000), ...options });
  let body = null;
  try { body = await res.json(); } catch {}
  return { status: res.status, body };
}

function mcpClient(bridgeUrl) {
  const child = spawn(process.execPath, [join(ROOT, 'mcp/server.mjs'), '--bridge', bridgeUrl], {
    env: baseEnv, cwd: ROOT, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
  });
  let buffer = '';
  const pending = new Map();
  let seq = 0;
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    buffer += chunk;
    let at;
    while ((at = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, at).trim();
      buffer = buffer.slice(at + 1);
      if (!line) continue;
      let msg;
      try { msg = JSON.parse(line); } catch { continue; }
      const p = pending.get(msg.id);
      if (p) { pending.delete(msg.id); p(msg); }
    }
  });
  let stderr = '';
  child.stderr.on('data', (d) => { stderr += d; });
  return {
    rpc(method, params) {
      const id = ++seq;
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
      return new Promise((resolveRpc, reject) => {
        const timer = setTimeout(() => { pending.delete(id); reject(new Error(`MCP 超时 ${method} ${stderr}`)); }, 8000);
        pending.set(id, (msg) => { clearTimeout(timer); resolveRpc(msg); });
      });
    },
    notify(method) { child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method }) + '\n'); },
    async call(name, argsValue = {}) {
      const res = await this.rpc('tools/call', { name, arguments: argsValue });
      if (!res.result) throw new Error('MCP 错误: ' + JSON.stringify(res.error));
      return res.result;
    },
    close() { try { child.stdin.end(); } catch {} try { child.kill(); } catch {} },
  };
}

async function launchPet({ root = ROOT, bridgeUrl, userData, state = null, tag, extraEnv = {} }) {
  mkdirSync(userData, { recursive: true });
  if (state) writeFileSync(join(userData, 'desktop-state.json'), JSON.stringify(state, null, 2));
  const cdpPort = await freePort();
  const env = { ...baseEnv, WHALE_DESKTOP_USER_DATA: userData, WHALE_BRIDGE_URL: bridgeUrl, ...extraEnv };
  let entry = join(root, 'desktop', 'main.mjs');
  if (quietWindows) {
    // 只在测试临时目录生成入口。降低原生窗口可见度并避免抢焦点，保留真实画布、菜单、布局和控制桥。
    const adapter = join(userData, 'test-entry.mjs');
    writeFileSync(adapter, `
      import { app, BaseWindow } from 'electron';
      const opacity = BaseWindow.prototype.setOpacity;
      BaseWindow.prototype.setOpacity = function(alpha) { return opacity.call(this, alpha * .008); };
      app.on('browser-window-created', (_, win) => {
        win.setOpacity(1);
        win.show = () => win.showInactive();
      });
      await import(${JSON.stringify(pathToFileURL(entry).href)});
    `);
    entry = adapter;
  }
  const child = spawn(electronExe, [
    `--remote-debugging-port=${cdpPort}`, '--remote-allow-origins=*',
    entry, '--bridge', bridgeUrl,
  ], { env, cwd: root, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let stdout = '', stderr = '';
  child.stdout.on('data', (d) => { stdout = (stdout + d).slice(-8000); });
  child.stderr.on('data', (d) => { stderr = (stderr + d).slice(-8000); });
  const exited = new Promise((resolveExit) => child.once('exit', (code, signal) => resolveExit({ code, signal })));
  let target = null;
  const start = Date.now();
  while (Date.now() - start < 12000) {
    if (child.exitCode !== null) throw new Error(`Electron 提前退出 code=${child.exitCode}\n${stderr}\n${stdout}`);
    try {
      const list = await (await fetch(`http://127.0.0.1:${cdpPort}/json/list`, { signal: AbortSignal.timeout(800) })).json();
      target = list.find((t) => t.type === 'page' && String(t.url).includes('pet.html'));
      if (target?.webSocketDebuggerUrl) break;
    } catch {}
    await delay(80);
  }
  if (!target?.webSocketDebuggerUrl) {
    try { spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {}
    throw new Error(`没有找到桌宠页面目标\n${stderr}\n${stdout}`);
  }
  const cdp = new CDP(target.webSocketDebuggerUrl);
  await cdp.connect();
  await cdp.send('Page.enable').catch(() => {});
  await evalUntil(cdp, 'window.whaleDesktopReady === true', (v) => v === true, `${tag} page ready`, 12000);
  await evalUntil(cdp, 'window.whaleDesktopBridge?.connected === true', (v) => v === true, `${tag} bridge connected`, 8000);
  const pet = {
    tag, child, cdp, userData, electronPort: cdpPort,
    logs: () => ({ stdout, stderr }),
    async state() { return cdp.eval('window.whale.controller.getState()'); },
    async ui() {
      return cdp.eval(`(() => {
        const canvas = document.querySelector('canvas');
        return {
          opacity: canvas ? canvas.style.opacity : null,
          innerWidth: window.innerWidth, innerHeight: window.innerHeight,
          outerWidth: window.outerWidth, outerHeight: window.outerHeight,
          screenX: window.screenX, screenY: window.screenY,
          connected: !!window.whaleDesktopBridge?.connected,
        };
      })()`);
    },
    async screenshot(name) {
      if (!outDir) return;
      try {
        const shot = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
        const file = join(outDir, name + '.png');
        writeFileSync(file, Buffer.from(shot.data, 'base64'));
        report.screenshots.push(name + '.png');
      } catch (e) { report.errors.push(`screenshot ${name}: ${e.message}`); }
    },
    async close() {
      try { await cdp.eval('setTimeout(() => window.close(), 20); true'); } catch {}
      cdp.close();
      const result = await Promise.race([exited, delay(2500).then(() => null)]);
      if (result === null) {
        try { spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {}
        await Promise.race([exited, delay(1500)]);
      }
    },
  };
  return pet;
}

// 生成只含桌面运行所需文件的临时副本，并把前台句柄限定为自建 WinForms 测试窗体。
// 系统仍真实执行取框、DWM 边界识别、SetWindowPos 与 Electron 窗口布局，但不会观察或移动用户的其他窗口。
function makeDockFixtureRoot(name = 'dock-plugin') {
  const copyRoot = join(temp, name);
  mkdirSync(copyRoot, { recursive: true });
  for (const name of ['desktop', 'runtime', 'src', 'assets']) {
    cpSync(join(ROOT, name), join(copyRoot, name), { recursive: true });
  }
  mkdirSync(join(copyRoot, 'demo'), { recursive: true });
  cpSync(join(ROOT, 'demo', 'page-drag.mjs'), join(copyRoot, 'demo', 'page-drag.mjs'));
  const csPath = join(copyRoot, 'desktop', 'WindowFocus.cs');
  let cs = readFileSync(csPath, 'utf8');
  const oldDecl = '[DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();';
  assert.ok(cs.includes(oldDecl), 'WindowFocus.cs 前台声明未找到');
  cs = cs.replace(oldDecl, 'static IntPtr GetForegroundWindow() { return DockTarget.Handle; }');
  cs += `
internal static class DockTarget {
    static readonly System.Threading.ManualResetEventSlim ready = new System.Threading.ManualResetEventSlim(false);
    static IntPtr handle;
    static DockTarget() {
        var t = new System.Threading.Thread(() => {
            var form = new DockFixtureForm();
            form.StartPosition = System.Windows.Forms.FormStartPosition.Manual;
            form.Bounds = new System.Drawing.Rectangle(120, 520, 900, 140);
            form.Text = "whale-dock-fixture";
            form.ShowInTaskbar = false;
            form.Opacity = ${quietWindows ? '0.005' : '0.02'};
            handle = form.Handle;
            ready.Set();
            System.Windows.Forms.Application.Run(form);
        });
        t.IsBackground = true;
        t.SetApartmentState(System.Threading.ApartmentState.STA);
        t.Start();
    }
    internal static IntPtr Handle { get { ready.Wait(); return handle; } }
}
internal sealed class DockFixtureForm : System.Windows.Forms.Form {
    protected override bool ShowWithoutActivation { get { return true; } }
    protected override System.Windows.Forms.CreateParams CreateParams {
        get { var cp = base.CreateParams; cp.ExStyle &= ~0x80; return cp; }
    }
}
`;
  writeFileSync(csPath, cs);
  const watchPath = join(copyRoot, 'desktop', 'windows-focus.mjs');
  const source = fileURLToPath(new URL('../desktop/WindowFocus.cs', import.meta.url));
  let watch = readFileSync(watchPath, 'utf8');
  // 同目录 WindowFocus.cs 已在副本中；确保编译器引用 WinForms。
  watch = watch.replace("'/noconfig',", "'/noconfig', '/r:System.dll','/r:System.Drawing.dll','/r:System.Windows.Forms.dll',");
  assert.ok(watch.includes('/r:System.Windows.Forms.dll'), 'windows-focus.mjs 编译参数未替换');
  writeFileSync(watchPath, watch);
  return { copyRoot, source };
}

const pets = [];
const actors = [];
const proxies = [];
const mcps = [];
let mainMcp = null;

try {
  // ---------- 1. 桌宠先启动：启动握手采纳持久化外观，DSH 原生工具 → 桥 → 真实桌宠 ----------
  const port1 = await freePort();
  const actor = await createActor(port1);
  actors.push(actor);
  const promptText = actor.sections[0]?.text({ scope: {}, toolSet: {} }) || '';
  assert.ok(promptText.includes('setDock') && promptText.includes('setOpacity') && promptText.includes('setSize'));
  assert.ok(promptText.includes('2000') && promptText.includes('800') && promptText.includes('1500'));
  assert.ok(promptText.includes('别机械重复') && promptText.includes('省去动作旁白'));
  pass('DSH 注册工具与互动提示词', `section=${actor.sections.length} 段，${promptText.length} 字`);

  const user1 = join(temp, 'user-pet-1');
  const persisted1 = { opacity: 0.75, width: 420, alwaysOnTop: false, bubbles: false, layeredInertia: false,
    dockRatio: 0.25, dockCut: 900, keepDockOnPull: false, hideOnMaximize: false, x: 60, y: 60 };
  const pet1 = await launchPet({ root: ROOT, bridgeUrl: actor.bridgeUrl, userData: user1, state: persisted1, tag: 'pet1' });
  pets.push(pet1);
  await evalUntil(pet1.cdp, 'document.querySelector("canvas")?.style.opacity', (v) => v === '0.75', '初次渲染持久化透明度');
  let ui = await pet1.ui();
  assert.ok(Math.abs(ui.innerWidth - 420) <= 1, `width=${ui.innerWidth}`);
  let st = actor.api.getState();
  assert.equal(st.opacity, 0.75);
  assert.equal(st.size, 420);
  assert.equal(st.dock, false);
  const conn = await evalUntil(pet1.cdp, 'window.whaleDesktopBridge?.connected', (v) => v === true, 'desktop SSE');
  assert.equal(conn, true);
  // 控制桥连接状态（apply 的 desktop manager 未启动该进程，running 为 false，但 SSE connected 为 true）。
  assert.equal(actor.api.getState().desktop.connected, true);
  await pet1.screenshot('01-persisted-opacity-size');
  pass('桌宠启动握手采纳本机持久化外观', `opacity=${ui.opacity} width=${ui.innerWidth} bridge=${conn}`);

  // 原生工具：透明度
  const rOpacity = await actor.tool('setOpacity', { opacity: 0.5 });
  assert.equal(rOpacity.opacity, 0.5);
  assert.deepEqual(actor.render('setOpacity', rOpacity), {
    opacity: 0.5, size: 420, dock: false, desktop: rOpacity.desktop,
  });
  await evalUntil(pet1.cdp, 'document.querySelector("canvas")?.style.opacity', (v) => v === '0.5', '透明度作用到画布');
  pass('DSH 工具 setOpacity 0.5 作用到桌宠画布', 'CSS opacity=0.5，回执仅含外观字段');

  // 原生工具：精细大小（非右键菜单 280/360/450 档位）
  let rSize = await actor.tool('setSize', { size: 333 });
  assert.equal(rSize.size, 333);
  await evalUntil(pet1.cdp, 'window.innerWidth', (v) => Math.abs(v - 333) <= 1, '宽度 333');
  rSize = await actor.api.invoke('setSize', { width: 411 });
  assert.equal(rSize.size, 411);
  await evalUntil(pet1.cdp, 'window.innerWidth', (v) => Math.abs(v - 411) <= 1, '宽度 411');
  pass('DSH 工具 setSize 支持 1px 精细调节', '333 → 411 均真实改窗');

  // 严格校验：非法参数不改变桌宠与控制器状态
  for (const [name, method, argsValue, code] of [
    ['透明度越界', 'setOpacity', { opacity: 0.1 }, 'bad_opacity'],
    ['透明度类型错误', 'setOpacity', { opacity: '0.5' }, 'bad_opacity'],
    ['大小越界', 'setSize', { size: 641 }, 'bad_size'],
    ['吸附类型错误', 'setDock', { enabled: 'true' }, 'bad_dock'],
    ['动作时长越界', 'playMotion', { name: 'wave', duration: 99 }, 'bad_duration'],
  ]) {
    await assert.rejects(() => actor.tool(method, argsValue), (e) => e.code === code, name);
  }
  const bad = await httpJson(new URL('/api/invoke', actor.bridgeUrl), {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ method: 'setSize', args: { size: 999 } }),
  });
  assert.equal(bad.status, 400);
  assert.equal(bad.body.error.code, 'bad_size');
  ui = await pet1.ui();
  assert.equal(ui.opacity, '0.5');
  assert.ok(Math.abs(ui.innerWidth - 411) <= 1, `width=${ui.innerWidth}`);
  const before = actor.api.getState();
  assert.equal(before.opacity, 0.5);
  assert.equal(before.size, 411);
  assert.equal(before.dock, false);
  pass('非法参数被拒绝且不改变桌宠', 'bad_opacity / bad_size / bad_dock / bad_duration；桥 400 bad_size');

  // 查询状态
  const got = await actor.tool('getState');
  assert.equal(got.opacity, 0.5);
  assert.equal(got.size, 411);
  assert.equal(got.dock, false);
  assert.equal(got.desktop.connected, true);
  assert.ok(Array.isArray(actor.definition.parameters.properties.method.enum));
  assert.ok(actor.definition.parameters.properties.method.enum.includes('setOpacity'));
  assert.ok(actor.definition.parameters.properties.method.enum.includes('resetAppearance'));
  pass('getState 返回透明度/大小/吸附与桌宠连接状态', `desktop=${JSON.stringify(got.desktop)}`);

  // ---------- 2. 单动作毫秒时长：默认值、指定时长、替换、结束回待机 ----------
  const rWave = await actor.tool('playMotion', { name: 'wave', duration: 1200 });
  assert.equal(rWave.motion.durationMs, 1200);
  await evalUntil(pet1.cdp, `(() => { const m = window.whale.controller.getState().motion; return m && { name: m.name, durationMs: m.durationMs, elapsed: m.elapsed }; })()`,
    (m) => m && m.name === 'wave' && m.durationMs === 1200, '桌宠收到 wave 1200ms');
  await delay(350);
  const mid = await pet1.state();
  assert.equal(mid.motion.name, 'wave');
  assert.ok(mid.motion.elapsed > 0.15 && mid.motion.elapsed < 1.0, `elapsed=${mid.motion.elapsed}`);
  await evalUntil(pet1.cdp, 'window.whale.controller.getState().motion', (m) => m === null, 'wave 结束回待机', 2500);
  pass('单个动作自定义时长 1200ms', `中段 elapsed=${mid.motion.elapsed.toFixed(3)}s，结束 motion=null`);

  // 连续调用互相独立 + 新 id 替换旧动作（原生调用后由 MCP 中断替换）
  mainMcp = mcpClient(actor.bridgeUrl);
  mcps.push(mainMcp);
  const init = await mainMcp.rpc('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'whale-e2e', version: '0' } });
  assert.equal(init.result.protocolVersion, '2025-03-26');
  mainMcp.notify('notifications/initialized');
  const toolNames = (await mainMcp.rpc('tools/list')).result.tools.map((t) => t.name);
  assert.equal(toolNames.length, 14);
  for (const required of ['whale_set_opacity', 'whale_set_size', 'whale_set_dock', 'whale_reset_appearance', 'whale_play_motion', 'whale_play_sequence']) {
    assert.ok(toolNames.includes(required), required);
  }
  const list = (await mainMcp.call('whale_list')).structuredContent;
  assert.equal(list.appearance.opacity.default, 1);
  assert.equal(list.appearance.size.max, 640);
  assert.equal(list.appearance.motionDuration.max, 10000);

  const rLong = await actor.tool('playMotion', { name: 'wave', duration: 3000 });
  const longId = rLong.motion.id;
  await evalUntil(pet1.cdp, 'window.whale.controller.getState().motion && window.whale.controller.getState().motion.id', (id) => id === longId, 'wave3000 同步');
  await delay(150);
  const mNod = await mainMcp.call('whale_play_motion', { name: 'nod', duration: 800 });
  assert.equal(mNod.structuredContent.motion.durationMs, 800);
  assert.ok(mNod.structuredContent.motion.id > longId);
  await evalUntil(pet1.cdp, `(() => { const m = window.whale.controller.getState().motion; return m && { id: m.id, name: m.name, durationMs: m.durationMs }; })()`,
    (m) => m && m.name === 'nod' && m.durationMs === 800 && m.id === mNod.structuredContent.motion.id, 'nod 800ms 替换 wave');
  await evalUntil(pet1.cdp, 'window.whale.controller.getState().motion', (m) => m === null, 'nod 800ms 结束', 1600);
  pass('MCP 替换中断旧动作并独立计时', 'wave 3000ms 被 nod 800ms 替换，结束后待机');

  // 不指定时长沿用默认值（wave 2000ms）
  const rDefault = await mainMcp.call('whale_play_motion', { name: 'wave' });
  assert.equal(rDefault.structuredContent.motion.durationMs, 2000);
  await evalUntil(pet1.cdp, `(() => { const m = window.whale.controller.getState().motion; return m && { name: m.name, durationMs: m.durationMs }; })()`,
    (m) => m && m.name === 'wave' && m.durationMs === 2000, '默认 wave 2000ms');
  await actor.tool('playMotion', { name: 'idle' });
  await evalUntil(pet1.cdp, 'window.whale.controller.getState().motion', (m) => m === null, 'idle 停止');
  pass('不指定时长沿用默认值', 'wave 默认 2000ms；idle 可中断');

  // ---------- 3. MCP 外观工具与预设总时长 ----------
  let mcpOp = await mainMcp.call('whale_set_opacity', { opacity: 0.65 });
  assert.equal(mcpOp.structuredContent.opacity, 0.65);
  await evalUntil(pet1.cdp, 'document.querySelector("canvas")?.style.opacity', (v) => v === '0.65', 'MCP opacity 0.65');
  let mcpSz = await mainMcp.call('whale_set_size', { size: 390 });
  assert.equal(mcpSz.structuredContent.size, 390);
  await evalUntil(pet1.cdp, 'window.innerWidth', (v) => Math.abs(v - 390) <= 1, 'MCP size 390');
  const mcpDock = await mainMcp.call('whale_set_dock', { enabled: false });
  assert.equal(mcpDock.structuredContent.dock, false);
  const mcpState = (await mainMcp.call('whale_get_state')).structuredContent;
  assert.equal(mcpState.opacity, 0.65);
  assert.equal(mcpState.size, 390);
  assert.equal(mcpState.desktop.connected, true);
  pass('MCP 外观工具经控制桥真实生效', 'opacity=0.65 size=390 dock=false connected=true');

  const rSeq = await actor.tool('playSequence', { preset: 'hop', loop: false, duration: 1500 });
  assert.ok(rSeq.sequence);
  const speed = rSeq.sequence.clip.speed;
  assert.ok(Math.abs(rSeq.sequence.duration / speed - 1500) < 1e-3, `speed=${speed}`);
  await evalUntil(pet1.cdp, `(() => { const s = window.whale.controller.getState().sequence; return s && { speed: s.clip.speed, playing: s.playing }; })()`,
    (s) => s && Math.abs(s.speed - speed) < 1e-6, '桌宠收到 hop 序列');
  await delay(300);
  const seqMid = await pet1.state();
  assert.ok(seqMid.sequence.position > 50, `position=${seqMid.sequence.position}`);
  await evalUntil(pet1.cdp, 'window.whale.controller.getState().sequence', (s) => !s || s.position >= s.duration - 1, 'hop 1.5s 播完', 2600);
  await actor.tool('stopSequence');
  await evalUntil(pet1.cdp, 'window.whale.controller.getState().sequence', (s) => s === null, 'stopSequence 退出序列');
  await assert.rejects(() => actor.tool('playSequence', { preset: 'hop', duration: 1500, speed: 1.2 }), (e) => e.code === 'bad_duration');
  await assert.rejects(() => actor.tool('playSequence', { preset: 'hop', duration: 100 }), (e) => e.code === 'bad_duration');
  pass('姿态预设支持指定总播放时长', `hop 1500ms → speed=${speed.toFixed(3)}，冲突/超范围报 bad_duration`);

  // ---------- 4. 透明度 + 整体旋转（旋转缓冲扩窗）+ 恢复默认外观 ----------
  await actor.tool('setOpacity', { opacity: 0.5 });
  await evalUntil(pet1.cdp, 'document.querySelector("canvas")?.style.opacity', (v) => v === '0.5', '旋转前半透明');
  const preRotate = await pet1.ui();
  const rRot = await actor.tool('setTransform', { rotation: 90 });
  assert.equal(rRot.transform.rotation, 90);
  await evalUntil(pet1.cdp, '({ w: window.innerWidth, h: window.innerHeight })',
    (v) => v && (v.w !== preRotate.innerWidth || v.h !== preRotate.innerHeight), '旋转后窗口几何变化', 5000);
  const rotated = await pet1.ui();
  assert.equal(rotated.opacity, '0.5');
  const rotState = await pet1.state();
  assert.equal(rotState.transform.rotation, 90);
  // 非预设的 1px 步进大小：实际窗口受 Windows 分数缩放取整影响，允许 ±1 DIP 误差。
  await delay(450); // 等旋转缓冲交接完成（尺寸变化也会经过缓冲）
  const stillAlive = await pet1.cdp.eval('window.whaleDesktopReady === true && document.querySelector("canvas")?.style.opacity');
  assert.equal(stillAlive, '0.5');
  await pet1.screenshot('02-rotated-opacity-05');
  await actor.tool('resetTransform');
  await evalUntil(pet1.cdp, 'window.innerWidth', (v) => Math.abs(v - 390) <= 1, '复位后宽度 390', 5000);
  pass('半透明与整体旋转缓冲兼容', `旋转窗口 ${rotated.innerWidth}×${rotated.innerHeight}，保持 opacity=0.5`);

  const rResetAppearance = await actor.tool('resetAppearance');
  assert.equal(rResetAppearance.opacity, 1);
  assert.equal(rResetAppearance.size, 360);
  await evalUntil(pet1.cdp, 'document.querySelector("canvas")?.style.opacity', (v) => v === '1', '恢复默认透明度');
  await evalUntil(pet1.cdp, 'window.innerWidth', (v) => Math.abs(v - 360) <= 1, '恢复默认宽度 360');
  pass('resetAppearance 恢复默认透明度与大小', 'opacity=1 width=360');
  await delay(250); // 等这一步的透明帧缓冲交接收尾，再进行下一轮连续操作

  // ---------- 5. 控制桥断开与重连：桌宠状态保留，新控制器握手采纳实际外观 ----------
  // 连续反向指令（同一时刻下达、回执尚未到达）：最后一条必须生效，不能被旧的已确认值比较吞掉。
  const rapidSizeA = actor.tool('setSize', { size: 500 });
  const rapidSizeB = actor.tool('setSize', { size: 380 });
  await Promise.all([rapidSizeA, rapidSizeB]);
  const rapidOpA = actor.tool('setOpacity', { opacity: 0.35 });
  const rapidOpB = actor.tool('setOpacity', { opacity: 0.6 });
  await Promise.all([rapidOpA, rapidOpB]);
  await evalUntil(pet1.cdp, 'window.innerWidth', (v) => Math.abs(v - 380) <= 1, '连续反向大小指令最终 380', 5000);
  await evalUntil(pet1.cdp, 'document.querySelector("canvas")?.style.opacity', (v) => v === '0.6', '连续反向透明度指令最终 0.6');
  await delay(180);
  ui = await pet1.ui();
  assert.ok(Math.abs(ui.innerWidth - 380) <= 1, `连续 Reverse 后实际宽度 ${ui.innerWidth}`);
  assert.equal(ui.opacity, '0.6');
  const rapidState = actor.api.getState();
  assert.equal(rapidState.size, 380);
  assert.equal(rapidState.opacity, 0.6);
  pass('连续反向外观指令：延迟/交错回执下最后一条生效', '500→380、0.35→0.6 最终实际 width=380 opacity=0.6');

  await evalUntil(pet1.cdp, 'window.innerWidth', (v) => Math.abs(v - 380) <= 1, '断开前宽度 380');
  assert.equal(await pet1.cdp.eval('document.querySelector("canvas")?.style.opacity'), '0.6');
  actor.bridge.close();
  await evalUntil(pet1.cdp, 'window.whaleDesktopBridge?.connected', (v) => v === false, '桥断开', 6000);
  const afterDown = await pet1.ui();
  assert.equal(afterDown.opacity, '0.6');
  assert.ok(Math.abs(afterDown.innerWidth - 380) <= 1, `afterDown=${afterDown.innerWidth}`);
  await delay(200);
  const afterDownState = await pet1.state();
  assert.equal(afterDownState.expression, 'neutral');
  const actor2 = await createActor(port1);
  actors.push(actor2);
  await evalUntil(pet1.cdp, 'window.whaleDesktopBridge?.connected', (v) => v === true, '桥重连 SSE', 8000);
  const startReconnect = Date.now();
  while (Date.now() - startReconnect < 8000) {
    const s = actor2.api.getState();
    if (s.desktop.connected && s.opacity === 0.6 && s.size === 380) break;
    await delay(60);
  }
  const reconnected = actor2.api.getState();
  assert.equal(reconnected.desktop.connected, true);
  assert.equal(reconnected.opacity, 0.6);
  assert.equal(reconnected.size, 380);
  assert.equal(reconnected.dock, false);
  const afterUp = await pet1.ui();
  assert.equal(afterUp.opacity, '0.6');
  assert.ok(Math.abs(afterUp.innerWidth - 380) <= 1, 'afterUp=' + afterUp.innerWidth);
  const afterReconnectTool = await actor2.tool('setOpacity', { opacity: 0.8 });
  assert.equal(afterReconnectTool.opacity, 0.8);
  await evalUntil(pet1.cdp, 'document.querySelector("canvas")?.style.opacity', (v) => v === '0.8', '重连后新指令生效');
  pass('控制桥断开后重连：桌宠保留状态并被新控制器握手采纳', '断开期间 opacity=0.6 width=380 不变；重连后控制正常');

  mainMcp.close();
  mcps.splice(mcps.indexOf(mainMcp), 1);
  mainMcp = null;
  await pet1.close();
  pets.splice(pets.indexOf(pet1), 1);
  actor2.bridge.close();

  // ---------- 6. 桌宠未启动：AI 先设置外观并查询到 running/connected=false，启动后握手下发 ----------
  const port3 = await freePort();
  const actor3 = await createActor(port3);
  actors.push(actor3);
  const offlineRes = await actor3.tool('setOpacity', { opacity: 0.55 });
  assert.equal(offlineRes.opacity, 0.55);
  assert.deepEqual(offlineRes.desktop, { running: false, connected: false });
  assert.equal((await actor3.tool('setSize', { size: 410 })).size, 410);
  assert.equal((await actor3.tool('setDock', { enabled: false })).dock, false);
  const offlineState = await actor3.tool('getState');
  assert.equal(offlineState.opacity, 0.55);
  assert.equal(offlineState.size, 410);
  assert.deepEqual(offlineState.desktop, { running: false, connected: false });
  pass('桌宠未启动时记录指令并回执 running/connected=false', 'opacity=0.55 size=410 dock=false');

  const user3 = join(temp, 'user-pet-3');
  const persisted3 = { opacity: 0.9, width: 500, alwaysOnTop: false, bubbles: false, x: 80, y: 80 };
  const pet3 = await launchPet({ root: ROOT, bridgeUrl: actor3.bridgeUrl, userData: user3, state: persisted3, tag: 'pet3' });
  pets.push(pet3);
  await evalUntil(pet3.cdp, 'document.querySelector("canvas")?.style.opacity', (v) => v === '0.55', '启动后应用 AI 预设透明度');
  await evalUntil(pet3.cdp, 'window.innerWidth', (v) => Math.abs(v - 410) <= 1, '启动后应用 AI 预设宽度');
  const applied = actor3.api.getState();
  assert.equal(applied.opacity, 0.55);
  assert.equal(applied.size, 410);
  assert.equal(applied.desktop.connected, true);
  await delay(200);
  const saved3 = JSON.parse(readFileSync(join(user3, 'desktop-state.json'), 'utf8'));
  assert.equal(saved3.opacity, 0.55);
  assert.equal(saved3.width, 410);
  await pet3.screenshot('03-ai-preset-before-launch');
  pass('桌宠后启动时握手采用 AI 设置而非旧持久化文件', '旧 0.9/500 → 实际 0.55/410');

  // ---------- 7. 吸附开关与吸附中调大小/透明度（临时副本 + 自建合成前台窗口） ----------
  const { copyRoot } = makeDockFixtureRoot();
  const port4 = await freePort();
  const actor4 = await createActor(port4);
  actors.push(actor4);
  const user4 = join(temp, 'user-pet-4');
  const persisted4 = { opacity: 0.8, width: 360, alwaysOnTop: false, bubbles: false, dockRatio: 0.25, dockCut: 900,
    keepDockOnPull: false, hideOnMaximize: false, x: 120, y: 120 };
  const pet4 = await launchPet({ root: copyRoot, bridgeUrl: actor4.bridgeUrl, userData: user4, state: persisted4, tag: 'pet4' });
  pets.push(pet4);
  await evalUntil(pet4.cdp, 'document.querySelector("canvas")?.style.opacity', (v) => v === '0.8', 'dock 前透明度');
  const ordinary = await pet4.ui();
  const rDockOn = await actor4.tool('setDock', { enabled: true });
  assert.equal(rDockOn.dock, true);
  // 等待窗口真正吸附（普通位置 x/y 与吸附位置不同）
  await evalUntil(pet4.cdp, '({ x: window.screenX, y: window.screenY, w: window.innerWidth, h: window.innerHeight })',
    (v) => v && (Math.abs(v.y - ordinary.screenY) > 4 || Math.abs(v.x - ordinary.screenX) > 4), '进入窗口吸附', 6000);
  const docked = await pet4.ui();
  const dockState = actor4.api.getState();
  assert.equal(dockState.dock, true);
  assert.equal(dockState.desktop.connected, true);
  pass('AI setDock(true) 真实开启窗口吸附', `普通 (${ordinary.screenX},${ordinary.screenY}) → 吸附 (${docked.screenX},${docked.screenY})`);

  const rDockSize = await actor4.tool('setSize', { size: 320 });
  assert.equal(rDockSize.size, 320);
  assert.equal(rDockSize.dock, true);
  await evalUntil(pet4.cdp, 'window.innerWidth', (v) => Math.abs(v - 320) <= 1, '吸附中宽度 320', 5000);
  await delay(180);
  const dockedResized = await pet4.ui();
  // 320 宽时普通居所应为 (140,156)；吸附中必须仍明显偏离普通位置。
  assert.ok(Math.abs(dockedResized.screenY - 156) > 5, `吸附保持: y=${dockedResized.screenY}`);
  const dockSaved = JSON.parse(readFileSync(join(user4, 'desktop-state.json'), 'utf8'));
  assert.equal(dockSaved.dockRatio, 0.25);
  assert.equal(dockSaved.dockCut, 900);
  assert.equal(dockSaved.width, 320);
  const rDockOpacity = await actor4.tool('setOpacity', { opacity: 0.6 });
  assert.equal(rDockOpacity.opacity, 0.6);
  await evalUntil(pet4.cdp, 'document.querySelector("canvas")?.style.opacity', (v) => v === '0.6', '吸附中透明度 0.6');
  await pet4.screenshot('04-docked-opacity-size');
  pass('吸附中可调显示大小与透明度并保留比例/露出高度', 'width 320，dockRatio=0.25，dockCut=900，opacity=0.6');

  const rDockOff = await actor4.tool('setDock', { enabled: false });
  assert.equal(rDockOff.dock, false);
  const expectedHeight = Math.round(320 * 1280 / 720);
  await evalUntil(pet4.cdp, '({ w: window.innerWidth, h: window.innerHeight, y: window.screenY, x: window.screenX })',
    (v) => v && Math.abs(v.w - 320) <= 1 && Math.abs(v.h - expectedHeight) <= 2
      && Math.abs(v.x - 140) <= 3 && Math.abs(v.y - 156) <= 3, '退出吸附回普通桌宠', 5000);
  const afterLeave = await pet4.ui();
  assert.equal(afterLeave.opacity, '0.6');
  assert.ok(Math.abs(afterLeave.innerWidth - 320) <= 1, 'afterLeave=' + afterLeave.innerWidth);
  const leftState = actor4.api.getState();
  assert.equal(leftState.dock, false);
  pass('AI setDock(false) 退出吸附恢复普通桌宠并保留外观', `回到 (${afterLeave.screenX},${afterLeave.screenY}) ${afterLeave.innerWidth}×${afterLeave.innerHeight}`);

  await pet4.close();
  pets.splice(pets.indexOf(pet4), 1);

  // ---------- 8. 握手失败/延迟与陈旧 SSE 隔离 + 普通断线不重复动作 + 桥重启动作编号冲突 ----------
  const port5 = await freePort();
  const actor5 = await createActor(port5);
  actors.push(actor5);
  const proxy5 = await createBridgeProxy(port5, { failHello: true });
  proxies.push(proxy5);
  const user5 = join(temp, 'user-pet-5');
  const persisted5 = { opacity: 0.72, width: 430, alwaysOnTop: false, bubbles: false, x: 120, y: 120 };
  const pet5 = await launchPet({ root: ROOT, bridgeUrl: proxy5.url, userData: user5, state: persisted5, tag: 'pet5' });
  pets.push(pet5);
  await evalUntil(pet5.cdp, 'window.whaleDesktopBridge?.connected', (v) => v === true, 'pet5 SSE connected', 8000);
  // 等待 hello 失败 + 一次定时重试；期间 SSE 初始状态是全新控制器默认 1/360/false，绝不能覆盖本机 0.72/430。
  await delay(2300);
  let ui5 = await pet5.ui();
  assert.equal(ui5.opacity, '0.72');
  assert.ok(Math.abs(ui5.innerWidth - 430) <= 1, `握手失败期间宽度=${ui5.innerWidth}`);
  let st5 = actor5.api.getState();
  assert.equal(st5.opacity, 1);
  assert.equal(st5.size, 360);
  assert.equal(st5.dock, false);
  pass('握手失败保持闸门关闭：控制器全新默认外观不覆盖本机持久化', '控制器 1/360/false，桌宠仍 0.72/430');

  // 握手失败期间 AI 明确设置大小 455；解除失败后重试握手应采纳 AI 的 455，同时未触碰的本地透明度 0.72 保留。
  await actor5.tool('setSize', { size: 455 });
  proxy5.state.failHello = false;
  await evalUntil(pet5.cdp, '({ w: window.innerWidth, o: document.querySelector("canvas")?.style.opacity })',
    (v) => v && Math.abs(v.w - 455) <= 1 && v.o === '0.72', '失败恢复后握手采纳 AI 大小并保留本地透明度', 8000);
  let st5b = actor5.api.getState();
  const deadline5 = Date.now() + 6000;
  while (Date.now() < deadline5 && !(st5b.desktop.connected && st5b.opacity === 0.72 && st5b.size === 455)) {
    await delay(80);
    st5b = actor5.api.getState();
  }
  assert.equal(st5b.desktop.connected, true);
  assert.equal(st5b.opacity, 0.72);
  assert.equal(st5b.size, 455);
  pass('握手失败后定时重试恢复：采纳 AI 指令并保留未触碰本地外观', 'opacity=0.72 size=455 connected=true');

  // 新桌宠 + 延迟 hello：SSE 初始默认值先到、握手响应后到；期间 AI 新指令与持久化外观合并后不被陈旧 pending 覆盖。
  const port6 = await freePort();
  const actor6 = await createActor(port6);
  actors.push(actor6);
  const proxy6 = await createBridgeProxy(port6, { delayHelloMs: 900 });
  proxies.push(proxy6);
  const user6 = join(temp, 'user-pet-6');
  const persisted6 = { opacity: 0.65, width: 410, alwaysOnTop: false, bubbles: false, x: 100, y: 100 };
  const pet6 = await launchPet({ root: ROOT, bridgeUrl: proxy6.url, userData: user6, state: persisted6, tag: 'pet6' });
  pets.push(pet6);
  await evalUntil(pet6.cdp, 'window.whaleDesktopBridge?.connected', (v) => v === true, 'pet6 SSE connected', 8000);
  await delay(120);
  await actor6.tool('setOpacity', { opacity: 0.58 });
  await evalUntil(pet6.cdp, '({ w: window.innerWidth, o: document.querySelector("canvas")?.style.opacity })',
    (v) => v && Math.abs(v.w - 410) <= 1 && v.o === '0.58', '延迟握手后最终 0.58/410', 9000);
  await delay(250);
  const ui6 = await pet6.ui();
  assert.ok(Math.abs(ui6.innerWidth - 410) <= 1, `延迟握手后宽度=${ui6.innerWidth}`);
  assert.equal(ui6.opacity, '0.58');
  const st6 = actor6.api.getState();
  assert.equal(st6.opacity, 0.58);
  assert.equal(st6.size, 410);
  assert.equal(st6.desktop.connected, true);
  pass('握手延迟期间 AI 新指令与持久化外观合并不被旧 SSE 默认值覆盖', '最终 opacity=0.58 size=410');
  await pet6.close();
  pets.splice(pets.indexOf(pet6), 1);
  await proxy6.close();
  proxies.splice(proxies.indexOf(proxy6), 1);
  actor6.bridge.close();

  // 同一控制器实例：主动断开 SSE 让桌宠重连，长动作 wave 不应被重置/重复播放（elapsed 连续增加）。
  const oldInstanceId = actor5.api.getState().instanceId;
  const rWave5 = await actor5.tool('playMotion', { name: 'wave', duration: 8000 });
  const oldMotionId = rWave5.motion.id;
  assert.equal(oldMotionId, 1);
  await evalUntil(pet5.cdp, '(() => { const m = window.whale.controller.getState().motion; return m && { name: m.name, id: m.id, durationMs: m.durationMs, elapsed: m.elapsed }; })()',
    (m) => m && m.name === 'wave' && m.durationMs === 8000 && m.id === oldMotionId, 'pet5 播放 wave 8000ms');
  await delay(350);
  const beforeReconnect = await pet5.state();
  assert.ok(beforeReconnect.motion && beforeReconnect.motion.elapsed > 0.3, `重连前 elapsed=${beforeReconnect.motion?.elapsed}`);
  proxy5.dropSse();
  await evalUntil(pet5.cdp, 'window.whaleDesktopBridge?.connected', (v) => v === false, 'pet5 SSE 断开', 4000).catch(() => {});
  await evalUntil(pet5.cdp, 'window.whaleDesktopBridge?.connected', (v) => v === true, 'pet5 SSE 自动重连', 12000);
  await delay(250);
  const afterReconnect = await pet5.state();
  assert.ok(afterReconnect.motion, '普通断线重连后动作仍在播放');
  assert.equal(afterReconnect.motion.name, 'wave');
  assert.equal(afterReconnect.motion.id, oldMotionId);
  assert.ok(afterReconnect.motion.elapsed > beforeReconnect.motion.elapsed + 0.05,
    `普通断线重连不应重置动作进度：前 ${beforeReconnect.motion.elapsed.toFixed(2)}s → 后 ${afterReconnect.motion.elapsed.toFixed(2)}s`);
  pass('普通断线重连不重复播放当前动作', `同一实例 wave id=${oldMotionId}，elapsed 连续 ${beforeReconnect.motion.elapsed.toFixed(2)}→${afterReconnect.motion.elapsed.toFixed(2)}s`);

  // 控制桥重启：新控制器实例的动作编号重新从 1 开始；即使与旧实例 wave 的 id 同为 1，也必须是新动作 nod。
  actor5.bridge.close();
  await evalUntil(pet5.cdp, 'window.whaleDesktopBridge?.connected', (v) => v === false, '桥重启前 SSE 断开', 5000).catch(() => {});
  const actor8 = await createActor(port5);
  actors.push(actor8);
  const rNod8 = await actor8.tool('playMotion', { name: 'nod', duration: 8000 });
  assert.equal(rNod8.motion.id, oldMotionId, '新控制器动作编号应与旧实例冲突（同为 1）');
  assert.notEqual(actor8.api.getState().instanceId, oldInstanceId);
  await evalUntil(pet5.cdp, 'window.whaleDesktopBridge?.connected', (v) => v === true, '新控制桥 SSE 重连', 12000);
  await evalUntil(pet5.cdp, '(() => { const m = window.whale.controller.getState().motion; return m && { name: m.name, id: m.id, durationMs: m.durationMs }; })()',
    (m) => m && m.name === 'nod' && m.id > oldMotionId && m.durationMs === 8000, '重连后识别新控制器同编号动作 nod', 5000);
  pass('控制桥重启：按控制器实例区分动作编号，复用 id=1 仍播放新动作', `旧 wave 远程 id=1 → 新实例 nod 远程 id=1（桌宠本地新动作 id=2）`);

  await pet5.close();
  pets.splice(pets.indexOf(pet5), 1);

  // ---------- 9. 握手最终 update 已由桥处理但响应延迟：期间 AI/本地操作必须保留并按版本/操作先后合并 ----------
  // 场景 1：AI setSize 360 -> 448；SSE 暂存后放行立即合并，无需等下一条表情/动作广播。
  {
    const port = await freePort();
    const actor = await createActor(port);
    actors.push(actor);
    const proxy = await createBridgeProxy(port);
    proxies.push(proxy);
    const user = join(temp, 'user-pet-race-size');
    const savedState = { opacity: 0.75, width: 360, alwaysOnTop: false, bubbles: false, x: 100, y: 100 };
    const pet = await launchPet({ root: ROOT, bridgeUrl: proxy.url, userData: user, state: savedState, tag: 'petRaceSize' });
    pets.push(pet);
    await evalUntil(pet.cdp, '({ w: window.innerWidth, o: document.querySelector("canvas")?.style.opacity })',
      (v) => v && Math.abs(v.w - 360) <= 1 && v.o === '0.75', 'race-size 初始状态', 8000);
    proxy.armUpdateHold();
    proxy.dropSse();
    await Promise.race([
      proxy.waitUpdateHeld(),
      delay(12000, null, { ref: false }).then(() => { throw new Error('等待最终 update 被控制桥处理超时（size）'); }),
    ]);
    const rAiSize = await actor.tool('setSize', { size: 448 });
    assert.equal(rAiSize.size, 448);
    await delay(80); // 在 30–140ms 窗口内放行旧 update 响应
    proxy.releaseUpdate();
    await evalUntil(pet.cdp, '({ w: window.innerWidth, o: document.querySelector("canvas")?.style.opacity })',
      (v) => v && Math.abs(v.w - 448) <= 1 && v.o === '0.75', '最终 update 后 AI 新尺寸 448 自动生效', 6000);
    await delay(260);
    const ui = await pet.ui();
    assert.ok(Math.abs(ui.innerWidth - 448) <= 1, `AI 竞态后实际宽度=${ui.innerWidth}`);
    assert.equal(ui.opacity, '0.75');
    const st = actor.api.getState();
    assert.equal(st.size, 448);
    assert.equal(st.opacity, 0.75);
    assert.equal(st.dock, false);
    const saved = JSON.parse(readFileSync(join(user, 'desktop-state.json'), 'utf8'));
    assert.equal(saved.width, 448);
    assert.equal(saved.opacity, 0.75);
    pass('握手最终 update 响应延迟期间 AI setSize 360→448 不丢失', '控制器/桌宠/持久化一致：size=448 opacity=0.75');
    await pet.close();
    pets.splice(pets.indexOf(pet), 1);
    await proxy.close();
    proxies.splice(proxies.indexOf(proxy), 1);
    actor.bridge.close();
  }

  // 场景 2：AI setDock false -> true；使用自建 WinForms 前台测试窗体验证真实吸附与控制器/持久化一致。
  {
    const { copyRoot } = makeDockFixtureRoot('dock-plugin-race');
    const port = await freePort();
    const actor = await createActor(port);
    actors.push(actor);
    const proxy = await createBridgeProxy(port);
    proxies.push(proxy);
    const user = join(temp, 'user-pet-race-dock');
    const savedState = { opacity: 0.75, width: 360, alwaysOnTop: false, bubbles: false, x: 120, y: 120 };
    const pet = await launchPet({ root: copyRoot, bridgeUrl: proxy.url, userData: user, state: savedState, tag: 'petRaceDock' });
    pets.push(pet);
    await evalUntil(pet.cdp, '({ w: window.innerWidth, o: document.querySelector("canvas")?.style.opacity })',
      (v) => v && Math.abs(v.w - 360) <= 1 && v.o === '0.75', 'race-dock 初始状态', 8000);
    const ordinary = await pet.ui();
    assert.equal(actor.api.getState().dock, false);
    proxy.armUpdateHold();
    proxy.dropSse();
    await Promise.race([
      proxy.waitUpdateHeld(),
      delay(12000, null, { ref: false }).then(() => { throw new Error('等待最终 update 被控制桥处理超时（dock）'); }),
    ]);
    const rAiDock = await actor.tool('setDock', { enabled: true });
    assert.equal(rAiDock.dock, true);
    await delay(80);
    proxy.releaseUpdate();
    await evalUntil(pet.cdp, '({ x: window.screenX, y: window.screenY })',
      (v) => v && (Math.abs(v.y - ordinary.screenY) > 4 || Math.abs(v.x - ordinary.screenX) > 4), '最终 update 后 AI setDock(true) 真实吸附', 7000);
    await delay(260);
    const st = actor.api.getState();
    assert.equal(st.dock, true);
    assert.equal(st.size, 360);
    assert.equal(st.opacity, 0.75);
    const ui = await pet.ui();
    assert.ok(Math.abs(ui.innerWidth - 360) <= 1, `AI 竞态吸附后宽度=${ui.innerWidth}`);
    assert.equal(ui.opacity, '0.75');
    assert.ok(Math.abs(ui.screenY - ordinary.screenY) > 4 || Math.abs(ui.screenX - ordinary.screenX) > 4,
      `桌宠应已真实吸附：普通(${ordinary.screenX},${ordinary.screenY}) → (${ui.screenX},${ui.screenY})`);
    const saved = JSON.parse(readFileSync(join(user, 'desktop-state.json'), 'utf8'));
    assert.equal(saved.width, 360);
    assert.equal(saved.opacity, 0.75);
    pass('握手最终 update 响应延迟期间 AI setDock false→true 不丢失', `控制器 dock=true，桌宠真实吸附 (${ui.screenX},${ui.screenY})`);
    await pet.close();
    pets.splice(pets.indexOf(pet), 1);
    await proxy.close();
    proxies.splice(proxies.indexOf(proxy), 1);
    actor.bridge.close();
  }

  // 场景 3：用户右键菜单透明度 75% -> 50%；旧 update 响应晚到不能覆盖本地菜单操作，随后队列回传控制桥。
  {
    const port = await freePort();
    const actor = await createActor(port);
    actors.push(actor);
    const proxy = await createBridgeProxy(port);
    proxies.push(proxy);
    const user = join(temp, 'user-pet-race-menu');
    const savedState = { opacity: 0.75, width: 360, alwaysOnTop: false, bubbles: false, x: 100, y: 100 };
    const pet = await launchPet({ root: ROOT, bridgeUrl: proxy.url, userData: user, state: savedState, tag: 'petRaceMenu', extraEnv: { WHALE_DESKTOP_TEST_MENU: '1' } });
    pets.push(pet);
    await evalUntil(pet.cdp, '({ w: window.innerWidth, o: document.querySelector("canvas")?.style.opacity })',
      (v) => v && Math.abs(v.w - 360) <= 1 && v.o === '0.75', 'race-menu 初始状态', 8000);
    proxy.armUpdateHold();
    proxy.dropSse();
    await Promise.race([
      proxy.waitUpdateHeld(),
      delay(12000, null, { ref: false }).then(() => { throw new Error('等待最终 update 被控制桥处理超时（menu）'); }),
    ]);
    const clicked = await pet.cdp.eval(`window.whaleDesktop.testMenuClick(['透明度', '50%'])`);
    assert.equal(clicked, true, '通过真实右键菜单模板触发 50% 透明度');
    await delay(80);
    proxy.releaseUpdate();
    await evalUntil(pet.cdp, '({ w: window.innerWidth, o: document.querySelector("canvas")?.style.opacity })',
      (v) => v && Math.abs(v.w - 360) <= 1 && v.o === '0.5', '最终 update 后本地菜单 50% 保持并自动同步', 7000);
    const deadline = Date.now() + 6000;
    let st = actor.api.getState();
    while (Date.now() < deadline && !(st.opacity === 0.5 && st.size === 360 && st.desktop.connected)) {
      await delay(70);
      st = actor.api.getState();
    }
    assert.equal(st.opacity, 0.5);
    assert.equal(st.size, 360);
    assert.equal(st.dock, false);
    assert.equal(st.desktop.connected, true);
    await delay(240);
    const ui = await pet.ui();
    assert.equal(ui.opacity, '0.5');
    assert.ok(Math.abs(ui.innerWidth - 360) <= 1, `菜单竞态后宽度=${ui.innerWidth}`);
    const saved = JSON.parse(readFileSync(join(user, 'desktop-state.json'), 'utf8'));
    assert.equal(saved.opacity, 0.5);
    assert.equal(saved.width, 360);
    pass('握手最终 update 响应延迟期间右键菜单透明度 75%→50% 不丢失', '控制器/桌宠/持久化一致：opacity=0.5 width=360');
    await pet.close();
    pets.splice(pets.indexOf(pet), 1);
    await proxy.close();
    proxies.splice(proxies.indexOf(proxy), 1);
    actor.bridge.close();
  }

  // 10. 同一握手中既有工具命令又有原生菜单操作。使用独立窗口，不借助后续表情广播完成同步。
  {
    const { copyRoot } = makeDockFixtureRoot('dock-plugin-overlap');
    const port = await freePort();
    const actor = await createActor(port);
    actors.push(actor);
    const proxy = await createBridgeProxy(port);
    proxies.push(proxy);
    const user = join(temp, 'user-pet-overlap');
    const pet = await launchPet({
      root: copyRoot, bridgeUrl: proxy.url, userData: user, tag: 'overlap',
      state: { opacity: 0.75, width: 360, alwaysOnTop: false, bubbles: false, x: 110, y: 92, dockCut: 900 },
      extraEnv: { WHALE_DESKTOP_TEST_MENU: '1' },
    });
    pets.push(pet);
    const js = expression => pet.cdp.eval(expression);
    const menu = async (...path) => {
      assert.equal(await js('window.whaleDesktop.testMenuClick(' + JSON.stringify(path) + ')'), true, path.join(' / '));
    };
    const tool = async (method, args) => {
      const before = await js('window.whale.controller.revision');
      await actor.tool(method, args);
      await evalUntil(pet.cdp, 'window.whale.controller.revision', v => v > before, '页面收到 ' + method, 1000);
    };
    async function checkFinal(size, opacity, dock = false) {
      const snapshot = async () => {
        const ui = await pet.ui();
        const cur = actor.api.getState();
        const phase = await js('window.whaleDesktopTransform?.layout?.dock || "none"');
        const saved = JSON.parse(readFileSync(join(user, 'desktop-state.json'), 'utf8'));
        return { bridge: [cur.size, cur.opacity, cur.dock], page: [ui.innerWidth, Number(ui.opacity), phase], saved: [saved.width, saved.opacity] };
      };
      const valid = s => s.bridge[0] === size && s.bridge[1] === opacity && s.bridge[2] === dock &&
        Math.abs(s.page[0] - size) <= 1 && s.page[1] === opacity && s.page[2] === (dock ? 'perch' : 'none') &&
        s.saved[0] === size && s.saved[1] === opacity;
      const end = Date.now() + 4600;
      while (Date.now() < end && !valid(await snapshot())) await delay(60);
      await delay(300);
      const final = await snapshot();
      assert.ok(valid(final), JSON.stringify({ expected: [size, opacity, dock], final }));
    }
    async function race(phase, action) {
      await js('window.handshakeSeen = []; window.stylesSeen = []; true');
      proxy.armUpdateHold(phase);
      proxy.dropSse();
      try {
        await Promise.race([proxy.waitUpdateHeld(), delay(10000, null, { ref: false }).then(() => { throw Error('等待重连 ' + phase); })]);
        await evalUntil(pet.cdp, 'window.handshakeSeen.includes("handshake-pending")', Boolean, '已暂停外观同步');
        await action();
        await delay(65);
      } finally { proxy.releaseUpdate(); }
      await evalUntil(pet.cdp, 'window.handshakeSeen.includes("handshake-live")', Boolean, '重连同步完成');
    }
    await checkFinal(360, 0.75);
    await js(`(() => {
      window.handshakeSeen = []; window.stylesSeen = [];
      window.whaleDesktop.onAction(a => { if (a.type === 'appearance') window.handshakeSeen.push(a.value.reason); });
      const canvas = document.querySelector('canvas');
      new MutationObserver(() => window.stylesSeen.push(canvas.style.opacity)).observe(canvas,
        { attributes: true, attributeFilter: ['style'] });
      return true;
    })()`);
    for (const phase of ['hello', 'update']) {
      await race(phase, async () => {
        await tool('setOpacity', { opacity: 0.62 });
        await tool('setSize', { size: 448 });
        await menu('透明度', '50%');
        await evalUntil(pet.cdp, 'document.querySelector("canvas").style.opacity', v => v === '0.5', '本地透明度先显示');
      });
      await checkFinal(448, 0.5);
      assert.equal(await js('window.stylesSeen.includes("0.62")'), false, '不应短暂回退到 62%');
      pass(phase + ' 延迟，AI 后点菜单', '50% 保持，独立宽度 448 生效');
      await race(phase, async () => {
        await menu('透明度', '80%');
        await menu('大小', '大（450 宽）');
        await tool('setSize', { size: 333 });
        await tool('setOpacity', { opacity: 0.64 });
      });
      await checkFinal(333, 0.64);
      pass(phase + ' 延迟，菜单后再发 AI 命令', '64% 和宽度 333 生效');
    }
    await race('update', async () => {
      await tool('resetAppearance');
      await menu('大小', '小（280 宽）');
      await tool('setDock', { enabled: false });
      await menu('吸附前台窗口');
    });
    await checkFinal(280, 1, true);
    pass('先重置外观和关闭吸附，再从菜单选小并开启吸附', '小号 280，全不透明，已在测试窗沿');
    await race('update', async () => {
      await menu('吸附前台窗口');
      await tool('setDock', { enabled: true });
      await tool('setSize', { size: 392 });
    });
    await checkFinal(392, 1, true);
    pass('从菜单退出吸附后，AI 重新开启吸附并调整大小', '仍然吸附，宽度 392');
    await tool('setDock', { enabled: false });
    await checkFinal(392, 1);
    proxy.armUpdateHold();
    try {
      await menu('透明度', '50%');
      await Promise.race([proxy.waitUpdateHeld(), delay(1500, null, { ref: false }).then(() => { throw Error('菜单未回传'); })]);
      await tool('setOpacity', { opacity: 0.66 });
      await delay(60);
    } finally { proxy.releaseUpdate(); }
    await checkFinal(392, 0.66);
    await tool('setOpacity', { opacity: 0.5 });
    await checkFinal(392, 0.5);
    pass('普通连接下菜单回执晚到，AI 调整后再选回相同值', '依次显示 66% 和 50%');
    await tool('setSize', { size: 360 });
    await checkFinal(360, 0.5);
    await race('update', async () => {
      await tool('setSize', { size: 404 });
      await menu('大小', '中（360 宽）');
      await menu('透明度', '80%');
      await tool('setOpacity', { opacity: 0.62 });
      await menu('透明度', '50%');
    });
    await checkFinal(360, 0.5);
    assert.equal(await js('window.stylesSeen.includes("0.62")'), false);
    pass('重选当前宽度，透明度改动后再选回原值', '手动保留 360 和 50%，未闪回 62%');
    for (const again of [false, true]) {
      proxy.armUpdateHold('update', { before: true });
      try {
        await menu('透明度', '80%');
        await Promise.race([proxy.waitUpdateHeld(), delay(1500, null, { ref: false }).then(() => { throw Error('未收到菜单请求'); })]);
        await tool('setOpacity', { opacity: 0.62 });
        if (again) await menu('透明度', '50%');
        await tool('setSize', { size: again ? 410 : 411 });
      } finally { proxy.releaseUpdate(); }
      await checkFinal(again ? 410 : 411, again ? 0.5 : 0.62);
      pass('菜单请求晚于 AI 到达控制桥' + (again ? '，期间再次点菜单' : ''), again ? '50% 和宽度 410' : '62% 和宽度 411');
    }
    await pet.close();
    pets.splice(pets.indexOf(pet), 1);
    await proxy.close();
    proxies.splice(proxies.indexOf(proxy), 1);
    actor.bridge.close();
  }

  report.checksCount = checkCount;
  report.ok = true;
  console.log(`PASS ALL ${checkCount} 项端到端检查通过`);
} catch (err) {
  report.ok = false;
  report.failure = String(err?.stack || err);
  report.checksCount = checkCount;
  report.petLogs = pets.map((p) => ({ tag: p.tag, ...p.logs() }));
  try { writeFileSync(join(outDir || process.cwd(), 'e2e-appearance-report.json'), JSON.stringify(report, null, 2) + '\n'); } catch {}
  throw err;
} finally {
  for (const m of mcps) m.close();
  for (const pet of pets) { try { await pet.close(); } catch {} }
  for (const actor of actors) { try { actor.bridge?.close?.(); } catch {} try { actor.api.closeBridge?.(); } catch {} try { actor.api.desktop?.dispose?.(); } catch {} }
  for (const proxy of proxies) { try { await proxy.close(); } catch {} }
  report.finishedAt = new Date().toISOString();
  if (outDir) writeFileSync(join(outDir, 'e2e-appearance-report.json'), JSON.stringify(report, null, 2) + '\n');
  if (!keepTemp) {
    // Electron/子进程退出后清理临时目录；被占用文件留到系统临时清理。
    for (let i = 0; i < 3; i++) {
      const r = spawnSync(process.execPath, ['-e', `require('node:fs').rmSync(${JSON.stringify(temp)},{recursive:true,force:true})`], { stdio: 'ignore', windowsHide: true });
      if (r.status === 0) break;
      await delay(250);
    }
  } else {
    console.log('保留临时目录：' + temp);
  }
}
