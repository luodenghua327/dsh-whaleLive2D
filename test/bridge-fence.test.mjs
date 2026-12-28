// F1–F9：控制桥安全栅栏（Host 回环、跨站 Origin 拒绝、Origin: null 只读、同源/无 Origin 放行）。
// 背景：控制桥只用于本机，默认关闭；开启后必须挡住“浏览器里的任意网页 / 沙箱 iframe”对
// POST /api/invoke 的调用，同时不破坏 demo 页（同源）、desktop/pet.html（file:// → Origin: null
// 的 GET /api/events）、MCP / curl（不带 Origin）以及 Node 测试。
import test from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { startBridge } from '../src/index.mjs';

const calls = [];
const api = {
  getState: () => ({ expression: 'neutral', view: 'front' }),
  invoke: (method, args) => { calls.push({ method, args }); return { method, args }; },
  onChange: () => () => {},
};

function raw(port, { method = 'GET', path = '/api/state', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = request({
      host: '127.0.0.1', port, method, path,
      headers: { host: `127.0.0.1:${port}`, ...headers },
    }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { text += c; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: text }));
    });
    req.on('error', reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

const invokeBody = JSON.stringify({ method: 'set_expression', args: { name: 'happy' } });

async function withBridge(fn) {
  const bridge = await startBridge(api, { port: 0 });
  try { return await fn(bridge.port); } finally { bridge.close(); }
}

test('F1 无 Origin 的 GET /api/state 照常放行（MCP/curl/测试）', () => withBridge(async (port) => {
  const r = await raw(port);
  assert.equal(r.status, 200);
  assert.equal(JSON.parse(r.body).expression, 'neutral');
}));

test('F2 无 Origin 的 POST /api/invoke 照常执行', () => withBridge(async (port) => {
  const before = calls.length;
  const r = await raw(port, { method: 'POST', path: '/api/invoke', headers: { 'content-type': 'application/json' }, body: invokeBody });
  assert.equal(r.status, 200);
  assert.equal(JSON.parse(r.body).ok, true);
  assert.equal(calls.length, before + 1);
}));

test('F3 同源 POST /api/invoke 放行并回显 Origin', () => withBridge(async (port) => {
  const origin = `http://127.0.0.1:${port}`;
  const r = await raw(port, { method: 'POST', path: '/api/invoke', headers: { 'content-type': 'application/json', origin }, body: invokeBody });
  assert.equal(r.status, 200);
  assert.equal(r.headers['access-control-allow-origin'], origin);
  assert.match(String(r.headers.vary || ''), /Origin/);
}));

test('F4 跨站 Origin 的 GET /api/state 被拒绝（403 forbidden_origin）', () => withBridge(async (port) => {
  const r = await raw(port, { headers: { origin: 'https://evil.example' } });
  assert.equal(r.status, 403);
  assert.equal(JSON.parse(r.body).error.code, 'forbidden_origin');
}));

test('F5 跨站 Origin 的 POST /api/invoke 被拒绝且不执行', () => withBridge(async (port) => {
  const before = calls.length;
  const r = await raw(port, { method: 'POST', path: '/api/invoke', headers: { 'content-type': 'application/json', origin: 'https://evil.example' }, body: invokeBody });
  assert.equal(r.status, 403);
  assert.equal(JSON.parse(r.body).error.code, 'forbidden_origin');
  assert.equal(calls.length, before);
}));

test('F6 Origin: null 的 GET /api/state 放行（桌面 file:// SSE 读状态）', () => withBridge(async (port) => {
  const r = await raw(port, { headers: { origin: 'null' } });
  assert.equal(r.status, 200);
  assert.equal(r.headers['access-control-allow-origin'], '*');
  assert.equal(JSON.parse(r.body).expression, 'neutral');
}));

test('F7 Origin: null 的 POST /api/invoke 被拒绝（沙箱 iframe / 本机任意网页）', () => withBridge(async (port) => {
  const before = calls.length;
  const r = await raw(port, { method: 'POST', path: '/api/invoke', headers: { 'content-type': 'application/json', origin: 'null' }, body: invokeBody });
  assert.equal(r.status, 403);
  assert.equal(JSON.parse(r.body).error.code, 'forbidden_origin');
  assert.equal(calls.length, before);
}));

test('F8 非回环 Host 被拒绝（防 DNS rebinding），localhost 放行', () => withBridge(async (port) => {
  const bad = await raw(port, { headers: { host: `evil.example:${port}` } });
  assert.equal(bad.status, 403);
  assert.equal(JSON.parse(bad.body).error.code, 'forbidden_host');
  const ok = await raw(port, { headers: { host: `localhost:${port}` } });
  assert.equal(ok.status, 200);
}));

test('F9 OPTIONS 预检：同源 204，跨站 403，非回环 Host 403', () => withBridge(async (port) => {
  const same = await raw(port, { method: 'OPTIONS', headers: { origin: `http://127.0.0.1:${port}`, 'access-control-request-method': 'POST' } });
  assert.equal(same.status, 204);
  assert.equal(same.headers['access-control-allow-origin'], `http://127.0.0.1:${port}`);
  const cross = await raw(port, { method: 'OPTIONS', headers: { origin: 'https://evil.example', 'access-control-request-method': 'POST' } });
  assert.equal(cross.status, 403);
  const badHost = await raw(port, { method: 'OPTIONS', headers: { host: `evil.example:${port}` } });
  assert.equal(badHost.status, 403);
}));

test('F10 POST /api/invoke 请求体超过 64 KiB 返回 413 payload_too_large 且不执行', () => withBridge(async (port) => {
  const before = calls.length;
  const huge = JSON.stringify({ method: 'set_expression', args: { name: 'happy', pad: 'x'.repeat(70 * 1024) } });
  const r = await raw(port, { method: 'POST', path: '/api/invoke', headers: { 'content-type': 'application/json' }, body: huge });
  assert.equal(r.status, 413);
  assert.equal(JSON.parse(r.body).error.code, 'payload_too_large');
  assert.equal(calls.length, before);
}));

// Windows 并行测试也会分配临时端口。先保留相邻端口，直到真正测试顺延时才释放。
async function reserveBridgePair(stub) {
  for (let attempt = 0; attempt < 10; attempt++) {
    const first = await startBridge(stub, { port: 0 });
    if (first.port === 65535) { first.close(); continue; }
    try {
      const next = await startBridge(stub, { port: first.port + 1 });
      return { first, next };
    } catch (err) {
      first.close();
      if (!['EACCES', 'EADDRINUSE'].includes(err.code)) throw err;
    }
  }
  throw new Error('未能为顺延测试预留一对相邻的回环端口');
}

test('F11 关闭后同端口可复用；端口被占用时顺延回退（热更新不卡桥）', async () => {
  const stub = { getState: () => ({}), invoke: () => ({}), onChange: () => () => {} };
  const { first, next } = await reserveBridgePair(stub);
  let b2 = null;
  let b3 = null;
  try {
    const p = first.port;
    first.close();
    // 等旧监听释放后同端口可重新绑定；并发跑测试时端口回收可能慢一点，重试 4 秒。
    for (let i = 0; i < 40 && !b2; i++) {
      await new Promise((r) => setTimeout(r, 100));
      try { b2 = await startBridge(stub, { port: p, host: '127.0.0.1' }); } catch { /* 等旧监听释放 */ }
    }
    assert.ok(b2, '关闭后同端口应可重新绑定');
    assert.equal(b2.port, p);
    // 端口 p 仍被 b2 占用：显式端口 + fallback 应顺延到后面空闲端口（旧实例桥未释放时新实例仍可用）。
    next.close();
    b3 = await startBridge(stub, { port: p, host: '127.0.0.1', fallback: 1 });
    assert.equal(b3.port, p + 1);
  } finally {
    // 断言失败也一定关闭监听，否则测试子进程不会退出、整套测试会挂住。
    if (next.server.listening) next.close();
    try { b2?.close(); } catch { /* ignore */ }
    try { b3?.close(); } catch { /* ignore */ }
    await new Promise((r) => setTimeout(r, 150));
  }
});
