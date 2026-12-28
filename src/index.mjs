// dsh-whale-live2d —— 非官方社区同人 DeepSeek 鲸鱼娘 Q版 Live2D 风格角色插件（MIT 开源）
// 兼容形态：
//   - 原版 dsh / cordis：file:// ESM 命名导出（export const inject / export function apply），
//     不导出 default —— dsh/cordis 加载器对带 default 的模块会忽略命名 export const inject。
//   - pilosa / 旧 lfai 宿主 / mock ctx：apply(ctx, config) 仍可用；ctx.pilosa.tools、ctx.lfai.tools 或 ctx.tools 均走可选守卫读取。
// 零 npm 依赖。provide 先行；读取未 inject 的服务走 try/catch + ctx.reflect.get 兜底。
//
// 提供服务 "whaleLive2d"：AI 可直接调用的控制 API。
// DSH 界面：仿 dsh-whale-widget 注入右下角浮动挂件（/dsh-whale-live2d/client.js），可启动/停止桌宠、打开演示页。
// 零配置：控制桥默认开在 127.0.0.1:8765；Windows 上启用后自动启动桌面悬浮窗（首次自动 npm 安装 Electron）。
// 可覆盖：config.bridgePort（false/null 关闭；0 随机端口）、config.autoStartDesktop=false、env WHALE_DESKTOP_DISABLE=1。
//       MCP 由 mcp/server.mjs 独立进程运行，作为兜底通道。

import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join, normalize, extname, sep } from 'node:path';
import { WhaleController, METHODS, PARAM_SPEC, TRANSFORM_SPEC, OPACITY_SPEC, SIZE_SPEC, MOTION_DURATION_SPEC, APPEARANCE_SPEC } from './controller.mjs';
import { ARGS_DESCRIPTION, METHOD_DESCRIPTION, TOOL_DESCRIPTION, interactionSection, renderForModel } from './ai-prompt.mjs';
import { feature, FEATURE_SPECS, validateSpecs } from './feature.mjs';
import { createDesktopManager, desktopSupported } from './desktop-manager.mjs';
import { desktopUpdates } from './desktop-order.mjs';
import { createAssistantBubbles } from './assistant-bubbles.mjs';
import { evaluatePanelRequest, parseTrustedHosts } from './panel-guard.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const PLUGIN_ROOT = join(HERE, '..');
export const SERVICE_NAME = 'whaleLive2d';
export const TOOL_NAME = 'dsh-whale-live2d__invoke';
export const DEFAULT_BRIDGE_PORT = 8765;
export const PANEL_PREFIX = '/dsh-whale-live2d';
export const PANEL_CLIENT_URL = PANEL_PREFIX + '/client.js';
const PANEL_CLIENT_FILE = join(PLUGIN_ROOT, 'client', 'client.js');
const PANEL_ICON_FILE = join(PLUGIN_ROOT, 'assets', 'icon.png');
export const SKILL_NAME = 'dsh-whale-live2d-enhance';
const SKILL_DIR = join(PLUGIN_ROOT, 'skills', SKILL_NAME);
const SKILL_FILE = join(SKILL_DIR, 'SKILL.md');
const SKILL_SOURCE = 'bundled';
const SKILL_PROVIDER = 'dsh-whale-live2d';

/** 解析带 YAML 头（name / description）的 SKILL.md，返回 { name, description, content }（content 去掉 frontmatter）。 */
export function parseSkillMarkdown(text) {
  const raw = String(text ?? '').replace(/^\uFEFF/, '');
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(raw);
  const meta = {};
  if (m) {
    for (const line of m[1].split(/\r?\n/)) {
      const i = line.indexOf(':');
      if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim();
    }
  }
  return { name: meta.name || SKILL_NAME, description: meta.description || '', content: m ? raw.slice(m[0].length) : raw };
}
// 仿 dsh-whale-widget：桌面端 index 由安装包静态直出（dsh-app://app/），tapIndex 不生效，唯一注入通道是
// webserver/index-inject 的结构化行；且必须是内联 script 行（script-src 行加载失败会 reject 整个 boot）。
// 内联脚本自己建 <script src> 并吞掉 onerror —— 路由在就加载，路由不在就静默失败，绝不阻断宿主启动。
const PANEL_ROW_TEXT = '(function(){try{var d=document.body||document.head||document.documentElement;if(!d)return;var s=document.createElement("script");s.src="' + PANEL_CLIENT_URL + '";s.onerror=function(){};d.appendChild(s)}catch(e){}})()';
const PANEL_INDEX_TAG = '<script defer src="' + PANEL_CLIENT_URL + '"></script>';

/** 控制桥端口解析：未配置默认 8765；显式 false/null 关闭；数字（0=随机端口，>0=指定端口）生效；env.DSH_WHALE_BRIDGE_PORT 可覆盖默认。 */
export function resolveBridgePort(config = {}, env = process.env) {
  let raw = config.bridgePort;
  if (raw === undefined) raw = env.DSH_WHALE_BRIDGE_PORT;
  if (raw === undefined || raw === '') return DEFAULT_BRIDGE_PORT;
  if (raw === false || raw === null) return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.trunc(n) : DEFAULT_BRIDGE_PORT;
}

/** 是否自动启动桌面悬浮窗：默认开（仅 Windows 生效）；config.autoStartDesktop=false 或 WHALE_DESKTOP_DISABLE=1 关闭。 */
export function resolveAutoStartDesktop(config = {}, env = process.env) {
  if (config.autoStartDesktop === false) return false;
  if (env.WHALE_DESKTOP_DISABLE === '1') return false;
  return true;
}


export function loadModel() {
  return JSON.parse(readFileSync(join(PLUGIN_ROOT, 'runtime', 'model.json'), 'utf8'));
}

export function createWhaleLive2d(options = {}) {
  const model = options.model ?? loadModel();
  const controller = new WhaleController(model, options);
  const updateDesktop = desktopUpdates(controller);
  const enabled = options.enabled !== false;
  // 状态回执统一带分级标记（可选档）：凡是含 view/expression 的状态对象都补 feature。
  const mark = (r) => (r && typeof r === 'object' && !Array.isArray(r) && 'view' in r && 'expression' in r && !('feature' in r))
    ? { ...r, feature: feature('WHALE-LIVE2D', enabled, {}) }
    : r;
  const APPEARANCE_METHODS = new Set(['getState', 'setOpacity', 'setSize', 'setDock', 'resetAppearance', 'reset']);
  // 桌宠是否在运行 / 是否通过控制桥连接（SSE ?client=desktop）。未运行或断开时，外观设置仍会记录并在重连后生效。
  const desktopStatus = () => {
    let running = false;
    try { running = Boolean(api.desktop?.status?.().running); } catch { /* ignore */ }
    let connected = false;
    try { connected = typeof api.bridgeDesktopConnected === 'function' ? Boolean(api.bridgeDesktopConnected()) : false; } catch { /* ignore */ }
    return { running, connected };
  };
  const withDesktop = (method, result) => (APPEARANCE_METHODS.has(method) && result && typeof result === 'object' && !Array.isArray(result))
    ? { ...result, desktop: desktopStatus() } : result;
  const api = {
    model,
    controller,
    methods: METHODS,
    paramSpec: PARAM_SPEC,
    transformSpec: TRANSFORM_SPEC,
    opacitySpec: OPACITY_SPEC,
    sizeSpec: SIZE_SPEC,
    motionDurationSpec: MOTION_DURATION_SPEC,
    appearanceSpec: APPEARANCE_SPEC,
    invoke: (method, args) => withDesktop(method, mark(controller.invoke(method, args))),
    // 状态回执带统一分级标记（可选档）：字段固定 id/tier/optional/defaultEnabled/enabled。
    // toolRegistered 是诊断字段：真 dsh/cordis 里是否已成功登记 dsh-whale-live2d__invoke。
    getState: () => ({ ...controller.getState(), feature: feature('WHALE-LIVE2D', enabled, {}), toolRegistered: Boolean(api.toolRegistered), skillRegistered: Boolean(api.skillRegistered), desktop: desktopStatus() }),
    getFeature: () => feature('WHALE-LIVE2D', enabled, { bridgeEnabled: Boolean(api.bridge) }),
    listExpressions: () => controller.listExpressions(),
    listViews: () => controller.listViews(),
    listMotions: () => controller.listMotions(),
    listMouths: () => controller.listMouths(),
    listParams: () => controller.invoke('listParams'),
    setExpression: (name) => mark(controller.setExpression(name)),
    setView: (name) => mark(controller.setView(name)),
    setMouth: (m) => mark(controller.setMouth(m)),
    setParams: (p) => mark(controller.setParams(p)),
    lookAt: (x, y) => mark(controller.lookAt(x, y)),
    setTransform: (t) => mark(controller.setTransform(t)),
    nudgeTransform: (d) => mark(controller.nudgeTransform(d)),
    resetTransform: () => mark(controller.resetTransform()),
    setOpacity: (opacity) => mark(withDesktop('setOpacity', controller.setOpacity(opacity))),
    setSize: (size) => mark(withDesktop('setSize', controller.setSize(size))),
    setDock: (enabled) => mark(withDesktop('setDock', controller.setDock(enabled))),
    resetAppearance: () => mark(withDesktop('resetAppearance', controller.resetAppearance())),
    /** 桌宠主进程启动握手与状态回传（控制桥 /api/desktop-state 使用，不属于 AI 方法表）。 */
    helloDesktop: (state) => mark(controller.helloDesktop(state)),
    syncDesktop: (state, revs) => mark(updateDesktop(state, revs)),
    blink: () => mark(controller.blink()),
    setAutoBlink: (on) => mark(controller.setAutoBlink(on)),
    setIdle: (on) => mark(controller.setIdle(on)),
    playMotion: (n, options) => mark(controller.playMotion(n, options)),
    listSequences: () => controller.listSequences(),
    playSequence: (clip) => mark(controller.playSequence(clip)),
    pauseSequence: () => mark(controller.pauseSequence()),
    resumeSequence: () => mark(controller.resumeSequence()),
    seekSequence: (ms) => mark(controller.seekSequence(ms)),
    stopSequence: () => mark(controller.stopSequence()),
    setTalking: (on) => mark(controller.setTalking(on)),
    reset: () => mark(controller.reset()),
    /** 订阅状态变化（演示页桥接用）。 */
    onChange: (fn) => controller.onChange(fn),
  };
  return api;
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.css': 'text/css; charset=utf-8' };

/**
 * 本机回环 HTTP 桥 + 静态文件服务（仅 127.0.0.1）。
 *  GET  /api/state          → 当前状态
 *  GET  /api/events         → SSE 状态推送
 *  POST /api/invoke {method,args} → 调用控制方法
 *  GET  /demo/ ...          → 演示页、运行时与素材
 */
export function startBridge(api, { port = 0, host = '127.0.0.1', fallback = 0 } = {}) {
  const clients = new Set();
  const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);
  const isLoopbackHost = (header) => {
    try { return LOOPBACK.has(new URL(`http://${header}`).hostname); } catch { return false; }
  };
  const sameOrigin = (origin, header) => {
    try { const o = new URL(origin); return (o.protocol === 'http:' || o.protocol === 'https:') && o.host === header; } catch { return false; }
  };
  // 远端必须是回环地址：即使 bridgeHost 被改成非回环，局域网客户端伪造 `Host: 127.0.0.1` 也无法访问。
  const isLoopbackAddress = (addr) => typeof addr === 'string' && (addr === '::1' || addr === '127.0.0.1' || addr.startsWith('127.') || addr.startsWith('::ffff:127.'));
  const deny = (res, code) => {
    res.writeHead(403, { 'content-type': MIME['.json'], 'cache-control': 'no-store' });
    res.end(JSON.stringify({ ok: false, error: { code } }));
  };
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const hostHeader = req.headers.host || '';
    const origin = req.headers.origin;
    const isPost = req.method === 'POST';
    // 安全栅栏（桥只给本机用；默认关闭，开启后仍拒绝浏览器跨站访问）：
    // 1) Host 必须是回环地址——防 DNS rebinding（恶意域名解析到 127.0.0.1 后以其域名访问）；
    // 2) 带 Origin 的跨站请求一律拒绝；同源（/demo/ 页面）放行；
    // 3) Origin: null 只允许 GET（desktop/pet.html 以 file:// 打开，用 EventSource 读状态），
    //    POST /api/invoke 拒绝 null（防沙箱 iframe、本机任意网页调用控制接口）；
    // 4) 不带 Origin 的请求（MCP、curl、Node 测试）照常——它们不是浏览器跨站场景。
    if (!isLoopbackHost(hostHeader)) return deny(res, 'forbidden_host');
    if (!isLoopbackAddress(req.socket?.remoteAddress)) return deny(res, 'forbidden_remote');
    const same = origin !== undefined && sameOrigin(origin, hostHeader);
    if (origin !== undefined && origin !== 'null' && !same) return deny(res, 'forbidden_origin');
    if (origin === 'null' && isPost) return deny(res, 'forbidden_origin');
    res.setHeader('Access-Control-Allow-Origin', origin !== undefined && origin !== 'null' ? origin : '*');
    res.setHeader('Access-Control-Allow-Headers', 'content-type');
    if (origin !== undefined) res.setHeader('Vary', 'Origin');
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
    if (url.pathname === '/api/state') {
      res.writeHead(200, { 'content-type': MIME['.json'] });
      res.end(JSON.stringify(api.getState()));
      return;
    }
    if (url.pathname === '/api/events') {
      const kind = url.searchParams.get('client') === 'desktop' ? 'desktop' : 'other';
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
      res.write(`data: ${JSON.stringify(api.getState())}\n\n`);
      const client = { res, kind };
      clients.add(client);
      req.on('close', () => clients.delete(client));
      return;
    }
    if (url.pathname === '/api/desktop-state' && req.method === 'POST') {
      let body = '';
      let tooLarge = false;
      for await (const chunk of req) {
        if (tooLarge) continue;
        body += chunk;
        if (body.length > 16 * 1024) { tooLarge = true; body = ''; }
      }
      if (tooLarge) {
        res.writeHead(413, { 'content-type': MIME['.json'] });
        res.end(JSON.stringify({ ok: false, error: { code: 'payload_too_large' } }));
        return;
      }
      try {
        const state = JSON.parse(body || '{}');
        const mode = state?.mode;
        const result = mode === 'hello' ? api.helloDesktop(state) : mode === 'update' ? api.syncDesktop(state, state?.revs) : null;
        if (!result) {
          res.writeHead(400, { 'content-type': MIME['.json'] });
          res.end(JSON.stringify({ ok: false, error: { code: 'bad_mode' } }));
          return;
        }
        res.writeHead(200, { 'content-type': MIME['.json'] });
        res.end(JSON.stringify({ ok: true, result: { instanceId: result.instanceId, opacity: result.opacity, size: result.size, dock: result.dock, appearanceRev: result.appearanceRev, desktop: result.desktop } }));
      } catch (e) {
        res.writeHead(400, { 'content-type': MIME['.json'] });
        res.end(JSON.stringify({ ok: false, error: { code: e.code ?? 'error', message: e.message } }));
      }
      return;
    }
    if (url.pathname === '/api/invoke' && req.method === 'POST') {
      let body = '';
      let tooLarge = false;
      for await (const chunk of req) {
        if (tooLarge) continue;
        body += chunk;
        if (body.length > 64 * 1024) { tooLarge = true; body = ''; }
      }
      if (tooLarge) {
        res.writeHead(413, { 'content-type': MIME['.json'] });
        res.end(JSON.stringify({ ok: false, error: { code: 'payload_too_large' } }));
        return;
      }
      try {
        const { method, args } = JSON.parse(body || '{}');
        const result = api.invoke(method, args);
        res.writeHead(200, { 'content-type': MIME['.json'] });
        res.end(JSON.stringify({ ok: true, result }));
      } catch (e) {
        res.writeHead(400, { 'content-type': MIME['.json'] });
        res.end(JSON.stringify({ ok: false, error: { code: e.code ?? 'error', message: e.message, available: e.available } }));
      }
      return;
    }
    // 静态文件：只允许插件目录内
    let p = decodeURIComponent(url.pathname);
    if (p === '/' || p === '/demo' || p === '/demo/') p = '/demo/index.html';
    const file = normalize(join(PLUGIN_ROOT, p));
    if (file !== PLUGIN_ROOT && !file.startsWith(PLUGIN_ROOT + sep)) { res.writeHead(403); res.end(); return; }
    try {
      const data = readFileSync(file);
      res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
      res.end(data);
    } catch {
      res.writeHead(404); res.end('not found');
    }
  });
  // 控制桥桌面连接状态：Electron 桌宠以 /api/events?client=desktop 订阅 SSE 即视为已连接。
  api.bridgeDesktopConnected = () => [...clients].some((c) => c.kind === 'desktop');
  const off = api.onChange((state) => {
    const msg = `data: ${JSON.stringify(state)}\n\n`;
    for (const c of clients) { try { c.res.write(msg); } catch { /* ignore */ } }
  });
  // 端口回退：端口被占用（EADDRINUSE）时顺延尝试下一个端口（最多 +fallback），
  // 避免热更新时旧实例的控制桥还没释放就把新实例的桥卡死；port=0 由系统分配，不回退。
  const listenOnce = (p) => new Promise((resolve, reject) => {
    const onError = (e) => { server.removeListener('listening', onListening); reject(e); };
    const onListening = () => {
      server.removeListener('error', onError);
      const addr = server.address();
      resolve({
        server,
        port: addr.port,
        host,
        url: `http://${host}:${addr.port}/`,
        close: () => {
          try { off(); } catch { /* ignore */ }
          for (const c of clients) { try { c.res.end(); } catch { /* ignore */ } }
          try { server.closeAllConnections?.(); } catch { /* ignore */ }
          try { server.close(); } catch { /* ignore */ }
          if (!api.bridge || api.bridge.server === server) api.bridgeDesktopConnected = undefined;
        },
      });
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(p, host);
  });
  const attempt = async () => {
    const first = port === 0 ? 0 : port;
    const last = port === 0 ? 0 : fallback;
    for (let i = 0; i <= last; i++) {
      try {
        return await listenOnce(first + i);
      } catch (e) {
        if (e && e.code === 'EADDRINUSE' && i < last) continue;
        throw e;
      }
    }
    throw new Error('bridge listen failed');
  };
  return attempt();
}

/**
 * 读取可选服务：dsh/cordis fiber ctx 读取未 inject 的服务会抛错，故先用 try/catch，
 * 再经 ctx.reflect.get(name, true)（cordis 提供的无 inject 读取入口）兜底。
 * 旧 mock / plain ctx 直接返回 ctx[name]。
 */
function readOptionalService(ctx, name) {
  if (!ctx || (typeof ctx !== 'object' && typeof ctx !== 'function')) return undefined;
  try {
    const v = ctx[name];
    if (v !== undefined && v !== null) return v;
  } catch { /* dsh/cordis：cannot get property without inject */ }
  try {
    const reflect = ctx.reflect;
    if (reflect && typeof reflect.get === 'function') {
      const v = reflect.get(name, true);
      if (v !== undefined && v !== null) return v;
    }
  } catch { /* ignore */ }
  return undefined;
}

/** 构造工具定义：同时满足 dsh ToolDefinition（parameters + output.schema/render）与旧 pilosa/lfai 指令登记（risk）。 */
export function buildToolDefinition(api) {
  return {
    name: TOOL_NAME,
    risk: 'low',
    description: TOOL_DESCRIPTION,
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        method: { type: 'string', enum: [...METHODS], description: METHOD_DESCRIPTION },
        args: { type: 'object', additionalProperties: true, description: ARGS_DESCRIPTION },
      },
      required: ['method'],
    },
    output: {
      // 任意 JSON 值（标注式空约束 schema），与 controller.invoke 的返回值一致。
      schema: { description: '鲸鱼娘控制方法返回值（JSON）' },
      render: renderForModel,
    },
    execute: async ({ method, args } = {}) => api.invoke(method, args),
  };
}

/** DSH 界面挂件与管理路由（仿 dsh-whale-widget）：注入 client.js、提供 /dsh-whale-live2d/ 下的状态与桌宠启停接口。 */
function registerPanel(webServer, api, desktop, pluginCtx) {
  const env = process.env;
  const trustedHosts = parseTrustedHosts(env.DSH_WHALE_TRUSTED_HOSTS);
  const disposers = [];
  const sendJson = (res, status, body) => {
    try {
      res.writeHead(status, { 'content-type': MIME['.json'], 'cache-control': 'no-store' });
      res.end(JSON.stringify(body));
    } catch { /* ignore */ }
  };
  let version = '';
  const pkgVersion = () => {
    if (!version) {
      try { version = JSON.parse(readFileSync(join(PLUGIN_ROOT, 'package.json'), 'utf8')).version ?? ''; } catch { version = ''; }
    }
    return version;
  };
  const readClientJs = () => {
    try { return readFileSync(PANEL_CLIENT_FILE, 'utf8'); } catch { return '/* dsh-whale-live2d: client.js missing */'; }
  };
  let iconBytes = null;
  const readIcon = () => {
    if (!iconBytes) {
      try { iconBytes = readFileSync(PANEL_ICON_FILE); } catch { iconBytes = null; }
    }
    return iconBytes;
  };
  const currentBridge = () => (api.bridge && api.bridge.url ? { url: api.bridge.url, port: api.bridge.port, host: api.bridge.host || '127.0.0.1' } : null);
  const statusBody = () => ({
    ok: true,
    version: pkgVersion(),
    platform: process.platform,
    bridge: currentBridge(),
    bridgeError: api.bridgeError || null,
    desktop: desktop.status(),
  });
  // 三层校验：① 本插件自己的轻量校验（panel-guard）；② 宿主 connection.requestRejection（含浏览器鉴权 401），
  // 返回 falsy 放行、数字为拒绝状态码，抛异常按拒绝处理（fail-closed）；③ 宿主栅栏不可用则只靠 ①。
  const guarded = (handler) => async (req, res) => {
    try {
      const verdict = evaluatePanelRequest({
        method: req.method,
        host: req.headers.host || '',
        origin: req.headers.origin,
        secFetchSite: req.headers['sec-fetch-site'],
        remoteAddress: req.socket && req.socket.remoteAddress,
        trustedHosts,
      });
      if (!verdict.ok) return sendJson(res, verdict.status, { ok: false, error: { code: verdict.code } });
      const conn = readOptionalService(pluginCtx, 'connection');
      if (conn && typeof conn.requestRejection === 'function') {
        let code;
        try {
          code = conn.requestRejection(req);
          if (code && typeof code.then === 'function') code = await code;
        } catch { code = 403; }
        if (code !== undefined && code !== null && code !== false) {
          const st = typeof code === 'number' ? code : 403;
          return sendJson(res, st, { ok: false, error: { code: st === 401 ? 'unauthorized' : 'forbidden' } });
        }
      }
      return await handler(req, res);
    } catch (e) {
      if (!res.headersSent) return sendJson(res, 500, { ok: false, error: { code: 'internal', message: String(e && e.message ? e.message : e) } });
      try { res.end(); } catch { /* ignore */ }
    }
  };
  const add = (path, handler) => {
    try {
      const off = webServer.register({ kind: 'exact', path, handler: guarded(handler) });
      if (typeof off === 'function') disposers.push(off);
    } catch (e) { api.panelError = String(e && e.message ? e.message : e); }
  };
  // 挂件脚本与图标
  add(PANEL_CLIENT_URL, (req, res) => {
    res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8', 'cache-control': 'no-store' });
    res.end(readClientJs());
  });
  add(PANEL_PREFIX + '/icon.png', (req, res) => {
    const bytes = readIcon();
    if (!bytes) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); res.end('not found'); return; }
    res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store' });
    res.end(bytes);
  });
  // 状态：桌宠 / 控制桥 / 版本
  add(PANEL_PREFIX + '/api/status', (req, res) => sendJson(res, 200, statusBody()));
  // 桌宠启停：start 最多等 400ms 就返回（首次装 Electron 可能数分钟，挂件轮询 installing/starting）；stop 等进程退出后返回。
  add(PANEL_PREFIX + '/api/desktop', async (req, res) => {
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: { code: 'method_not_allowed' } });
    let raw = '';
    let tooLarge = false;
    for await (const chunk of req) {
      if (tooLarge) continue;
      raw += chunk;
      if (raw.length > 4096) { tooLarge = true; raw = ''; }
    }
    if (tooLarge) return sendJson(res, 413, { ok: false, error: { code: 'payload_too_large' } });
    let body = {};
    try { body = raw ? JSON.parse(raw) : {}; } catch { return sendJson(res, 400, { ok: false, error: { code: 'bad_json' } }); }
    const action = body && body.action;
    if (action === 'start') {
      const bridgeUrl = api.bridge && api.bridge.url ? String(api.bridge.url).replace(/\/+$/, '') : '';
      const pending = desktop.start({ bridgeUrl }).catch((e) => { api.desktopError = String(e && e.message ? e.message : e); });
      await Promise.race([pending, new Promise((r) => setTimeout(r, 400))]);
      return sendJson(res, 200, { ok: true, desktop: desktop.status() });
    }
    if (action === 'stop') {
      await desktop.stop();
      return sendJson(res, 200, { ok: true, desktop: desktop.status() });
    }
    return sendJson(res, 400, { ok: false, error: { code: 'bad_action' } });
  });
  // Web 形态再插一次 <script defer>（桌面端靠 index-inject 行；两条并存时由 PANEL_CLIENT_URL 去重 + 客户端守卫防重复初始化）。
  if (typeof webServer.tapIndex === 'function') {
    try {
      const off = webServer.tapIndex((html) => {
        if (typeof html !== 'string' || html.includes(PANEL_CLIENT_URL)) return html;
        return html.includes('</body>') ? html.replace('</body>', PANEL_INDEX_TAG + '</body>') : html + PANEL_INDEX_TAG;
      });
      if (typeof off === 'function') disposers.push(off);
    } catch (e) { api.panelError = String(e && e.message ? e.message : e); }
  }
  if (pluginCtx && typeof pluginCtx.effect === 'function') {
    try {
      pluginCtx.effect(() => () => { for (const d of disposers) { try { d(); } catch { /* ignore */ } } });
    } catch { /* ignore */ }
  }
}

/** dsh 插件入口。config = { enabled?, bridgePort?, bridgeHost?, autoStartDesktop? }；全部可选（零配置即可用）。 */
export function apply(ctx, config = {}) {
  if (config.enabled === false) return undefined;
  const env = process.env;
  const api = createWhaleLive2d({ enabled: true });
  const bubbles = createAssistantBubbles(ctx);
  const desktop = createDesktopManager({ root: PLUGIN_ROOT, onBubbleChannel: bubbles.connect });
  // 旧布局（0.2.0/0.2.1 把 Electron 装在插件目录内）自动清理：外部 Electron 已就绪时用系统命令删掉旧 desktop/node_modules，
  // 避免下次 pnpm remove 被 *.asar 文件锁卡死。
  try { desktop.cleanupLegacy?.(); } catch { /* ignore */ }
  api.desktop = desktop;

  // ① 注入行最先注册（此时还没有任何服务）：桌面端注入表在宿主启动时一次性收集，晚于收集就永远进不了界面。
  if (ctx && typeof ctx.on === 'function') {
    try {
      const offRow = ctx.on('webserver/index-inject', (table) => {
        try {
          if (!Array.isArray(table)) return;
          for (const row of table) {
            if (!row) continue;
            if (row.src === PANEL_CLIENT_URL) return;
            if (typeof row.text === 'string' && row.text.includes(PANEL_CLIENT_URL)) return;
          }
          table.push({ kind: 'script', placement: 'body', text: PANEL_ROW_TEXT });
        } catch { /* ignore */ }
      });
      if (typeof offRow === 'function') {
        try { ctx.effect(() => () => { try { offRow(); } catch { /* ignore */ } }); } catch { api.rowDisposer = offRow; }
      }
    } catch { /* ignore */ }
  }

  // cordis fiber ctx：provide 先行（provide 后才能读 ctx.whaleLive2d）；无 provide 的旧 mock 走赋值。
  if (ctx && typeof ctx === 'object') {
    if (typeof ctx.provide === 'function') {
      try { ctx.provide(SERVICE_NAME, api); } catch { /* fallthrough */ }
    }
    try { ctx[SERVICE_NAME] = api; } catch { /* fiber ctx：provide 后只读，赋值被拒属正常 */ }
  }
  // 登记 AI 可调用指令：可选读取 ctx.pilosa.tools / ctx.lfai.tools / ctx.tools，均不存在时静默跳过（不阻止挂载）。
  // DSH 可以单独重载 tools。即使它已就绪，也让工具和指引跟随同一个子 fiber。
  let currentRegistration;
  const registerTool = (tools, owner = ctx) => {
    if (currentRegistration || typeof tools?.register !== 'function') return;
    try {
      const definition = buildToolDefinition(api);
      const off = tools.register(definition);
      api.toolRegistered = true;
      delete api.toolRegisterError;
      delete api.promptRegisterError;
      // DSH 的 tools 依赖 systemPrompt。旧宿主只注册工具，提示段失败也不影响控制。
      let offPrompt;
      try {
        const prompt = readOptionalService(owner, 'systemPrompt');
        if (typeof prompt?.section === 'function' && typeof tools.get === 'function') {
          offPrompt = prompt.section(interactionSection(tools, definition));
        }
      } catch (e) {
        api.promptRegisterError = String(e?.message ?? e);
      }
      const unregister = () => {
        if (currentRegistration !== unregister) return;
        currentRegistration = undefined;
        api.toolRegistered = false;
        try { if (typeof offPrompt === 'function') offPrompt(); }
        finally { if (typeof off === 'function') off(); }
      };
      currentRegistration = unregister;
      api.unregisterTool = unregister;
      return unregister;
    } catch (e) {
      api.toolRegisterError = String(e?.message ?? e);
    }
  };
  // 兼容宿主顺序：pilosa 客户端（ctx.pilosa.tools）→ 旧 lfai 宿主（ctx.lfai.tools）→ 纯 ctx.tools。
  const host = readOptionalService(ctx, 'pilosa') ?? readOptionalService(ctx, 'lfai');
  const hostTools = host && typeof host === 'object' ? host.tools : undefined;
  if (hostTools && typeof hostTools.register === 'function') {
    registerTool(hostTools);
  } else if (typeof ctx?.inject === 'function') {
    try {
      const fiber = ctx.inject(['tools'], (subCtx) => {
        const unregister = registerTool(readOptionalService(subCtx, 'tools'), subCtx);
        if (unregister && typeof subCtx.effect === 'function') subCtx.effect(() => unregister);
      });
      if (fiber && typeof fiber.then === 'function') fiber.then(() => {}, () => {});
    } catch {
      registerTool(readOptionalService(ctx, 'tools'));
    }
  } else {
    registerTool(readOptionalService(ctx, 'tools'));
  }
  // 内置技能：把随包的 skills/dsh-whale-live2d-enhance/SKILL.md 注册进会话技能目录（插件级 embedded skill）。
  // 依赖 DSH 的 skills 服务（可选；不存在时静默跳过）。runtime 层优先级高于用户目录的同名技能，项目内同名仍优先；
  // 插件停用/重载时随 fiber 自动注销（另在下面的 effect 里按 api.unregisterSkill 收尾）。
  let skillRegistration;
  const registerSkill = (skills) => {
    if (skillRegistration || typeof skills?.register !== 'function') return;
    try {
      const { name, description, content } = parseSkillMarkdown(readFileSync(SKILL_FILE, 'utf8'));
      if (!description) throw new Error('SKILL.md 缺少 description');
      const off = skills.register({
        name,
        description,
        content,
        source: SKILL_SOURCE,
        provider: SKILL_PROVIDER,
        path: SKILL_FILE,
        resourceBase: { kind: 'directory', path: SKILL_DIR },
      });
      const unregister = () => {
        if (skillRegistration !== unregister) return;
        skillRegistration = undefined;
        api.skillRegistered = false;
        if (typeof off === 'function') off();
      };
      skillRegistration = unregister;
      api.skillRegistered = true;
      delete api.skillRegisterError;
      api.unregisterSkill = unregister;
      return unregister;
    } catch (e) {
      api.skillRegisterError = String(e?.message ?? e);
    }
  };
  {
    const skills = readOptionalService(ctx, 'skills');
    if (skills && typeof skills.register === 'function') {
      registerSkill(skills);
    } else if (typeof ctx?.inject === 'function') {
      try {
        const fiber = ctx.inject(['skills'], (subCtx) => {
          const unregister = registerSkill(readOptionalService(subCtx, 'skills'));
          if (unregister && typeof subCtx.effect === 'function') subCtx.effect(() => unregister);
        });
        if (fiber && typeof fiber.then === 'function') fiber.then(() => {}, () => {});
      } catch {
        registerSkill(readOptionalService(ctx, 'skills'));
      }
    }
  }
  // 本机控制桥：默认开 127.0.0.1:8765（零配置；挂件演示页与桌宠同步都靠它）；显式 false/null 关闭；数字指定端口（0=随机）。
  const bridgePort = resolveBridgePort(config, env);
  const bridgeHost = config.bridgeHost ?? '127.0.0.1';
  let disposed = false;
  if (bridgePort !== null) {
    api.bridgeReady = startBridge(api, { port: bridgePort, host: bridgeHost, fallback: bridgePort === 0 ? 0 : 9 });
    api.bridgeReady.then((b) => {
      api.bridge = b;
      api.closeBridge = () => { try { b.close(); } catch { /* ignore */ } };
      if (disposed) { try { api.closeBridge(); } catch { /* ignore */ } }
    }, (e) => { api.bridgeError = String(e?.message ?? e); });
  }
  // DSH 界面挂件与管理路由（仿 dsh-whale-widget）：等 webServer 就绪后注册。
  if (ctx && typeof ctx.inject === 'function') {
    try {
      const fiber = ctx.inject(['webServer'], (sub) => {
        try { registerPanel(sub.webServer, api, desktop, ctx); } catch (e) { api.panelError = String(e?.message ?? e); }
      });
      if (fiber && typeof fiber.then === 'function') fiber.then?.(() => {}, () => {});
    } catch (e) { api.panelError = String(e?.message ?? e); }
  }
  // Windows 上启用后自动启动桌面悬浮窗（首次自动安装 Electron）；可 config.autoStartDesktop=false 或 WHALE_DESKTOP_DISABLE=1 关闭。
  if (resolveAutoStartDesktop(config, env) && desktopSupported()) {
    const kick = () => {
      const bridgeUrl = api.bridge && api.bridge.url ? String(api.bridge.url).replace(/\/+$/, '') : '';
      desktop.start({ bridgeUrl }).catch((e) => { api.desktopError = String(e?.message ?? e); });
    };
    if (api.bridgeReady) api.bridgeReady.then(kick, kick); else kick();
  }
  // 真 cordis：把控制桥关闭、工具注销与桌宠清理挂到插件 fiber 生命周期，禁用/重载时自动收尾，
  // 避免旧实例的控制桥继续占着端口（热更新后新实例绑不上 8765）或留下孤儿桌宠。
  if (ctx && typeof ctx.effect === 'function') {
    try { ctx.effect(() => () => { disposed = true; try { api.closeBridge?.(); } catch { /* ignore */ } }); } catch { /* ignore */ }
    try { ctx.effect(() => () => { try { api.unregisterTool?.(); } catch { /* ignore */ } }); } catch { /* ignore */ }
    try { ctx.effect(() => () => { try { api.unregisterSkill?.(); } catch { /* ignore */ } }); } catch { /* ignore */ }
    try { ctx.effect(() => () => { try { bubbles.dispose(); } finally { desktop.dispose(); } }); } catch { /* ignore */ }
  }
  return api;
}

// cordis 注入声明：本插件不依赖任何必需服务（pilosa / lfai / tools 均按可选守卫读取），
// 空声明让 dsh/cordis 加载器正常识别 module namespace 的 apply。
export const inject = [];

// 分级标记登记表（供测试/文档对账，见 docs/feature-tiers.md）。
export { FEATURE_SPECS, feature, validateSpecs };
// 注：不导出 default——dsh/cordis 加载器对 file:// 模块取 module namespace 才能识别 export const inject。
