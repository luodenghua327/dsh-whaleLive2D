// panel-guard.test.mjs —— DSH 界面挂件/管理路由的信任栅栏（G1–G9）
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseTrustedHosts,
  isLoopbackHostname,
  isLoopbackAddress,
  evaluatePanelRequest,
} from '../src/panel-guard.mjs';

const base = { method: 'GET', host: '127.0.0.1:63782', remoteAddress: '127.0.0.1' };

test('G1 无 Origin 的本地回环 GET/POST 放行', () => {
  assert.deepEqual(evaluatePanelRequest({ ...base }), { ok: true, isLoopback: true });
  assert.deepEqual(evaluatePanelRequest({ ...base, method: 'POST' }), { ok: true, isLoopback: true });
  assert.deepEqual(evaluatePanelRequest({ ...base, method: 'OPTIONS' }), { ok: true, isLoopback: true });
});

test('G2 Host 非回环且未受信 → forbidden_host（含空 Host / userinfo / 非法端口）', () => {
  assert.deepEqual(evaluatePanelRequest({ ...base, host: 'evil.example:63782' }), { ok: false, status: 403, code: 'forbidden_host' });
  assert.deepEqual(evaluatePanelRequest({ ...base, host: '' }), { ok: false, status: 403, code: 'forbidden_host' });
  assert.deepEqual(evaluatePanelRequest({ ...base, host: 'user@127.0.0.1:63782' }), { ok: false, status: 403, code: 'forbidden_host' });
  assert.deepEqual(evaluatePanelRequest({ ...base, host: '127.0.0.1:notaport' }), { ok: false, status: 403, code: 'forbidden_host' });
});

test('G3 受信主机：GET 放行且 isLoopback=false；POST 拒绝 forbidden_write', () => {
  const t = { method: 'GET', host: 'dsh.lan:63782', remoteAddress: '192.168.1.20', trustedHosts: 'dsh.lan,other.lan:8000' };
  assert.deepEqual(evaluatePanelRequest(t), { ok: true, isLoopback: false });
  assert.deepEqual(evaluatePanelRequest({ ...t, method: 'POST' }), { ok: false, status: 403, code: 'forbidden_write' });
  // 未在受信列表里的主机仍拒绝
  assert.deepEqual(evaluatePanelRequest({ ...t, host: 'dsh.lan.evil:63782' }), { ok: false, status: 403, code: 'forbidden_host' });
});

test('G4 回环 Host 但远端地址非回环 → forbidden_remote（防局域网伪造 Host 头）', () => {
  assert.deepEqual(evaluatePanelRequest({ ...base, remoteAddress: '192.168.1.20' }), { ok: false, status: 403, code: 'forbidden_remote' });
  assert.deepEqual(evaluatePanelRequest({ ...base, remoteAddress: '::ffff:192.168.1.20' }), { ok: false, status: 403, code: 'forbidden_remote' });
  assert.deepEqual(evaluatePanelRequest({ ...base, remoteAddress: '::ffff:127.0.0.1' }), { ok: true, isLoopback: true });
  assert.deepEqual(evaluatePanelRequest({ ...base, remoteAddress: '::1' }), { ok: true, isLoopback: true });
});

test('G5 Sec-Fetch-Site: cross-site 一律拒绝；same-origin / none 放行', () => {
  assert.deepEqual(evaluatePanelRequest({ ...base, secFetchSite: 'cross-site' }), { ok: false, status: 403, code: 'forbidden_cross_site' });
  assert.deepEqual(evaluatePanelRequest({ ...base, method: 'POST', secFetchSite: 'cross-site' }), { ok: false, status: 403, code: 'forbidden_cross_site' });
  assert.equal(evaluatePanelRequest({ ...base, secFetchSite: 'same-origin' }).ok, true);
  assert.equal(evaluatePanelRequest({ ...base, secFetchSite: 'none' }).ok, true);
});

test('G6 跨站 Origin → forbidden_origin；同源 Origin 放行；非 http(s) Origin 拒绝', () => {
  assert.deepEqual(evaluatePanelRequest({ ...base, origin: 'https://evil.example' }), { ok: false, status: 403, code: 'forbidden_origin' });
  assert.deepEqual(evaluatePanelRequest({ ...base, origin: 'http://127.0.0.1:63999' }), { ok: false, status: 403, code: 'forbidden_origin' });
  assert.deepEqual(evaluatePanelRequest({ ...base, origin: 'null' }), { ok: true, isLoopback: true });
  assert.equal(evaluatePanelRequest({ ...base, origin: 'http://127.0.0.1:63782' }).ok, true);
  assert.equal(evaluatePanelRequest({ ...base, method: 'POST', origin: 'http://127.0.0.1:63782' }).ok, true);
  assert.deepEqual(evaluatePanelRequest({ ...base, origin: 'file:///C:/x.html' }), { ok: false, status: 403, code: 'forbidden_origin' });
});

test('G7 Origin: null 仅允许 GET/HEAD/OPTIONS；POST 拒绝 forbidden_origin', () => {
  assert.equal(evaluatePanelRequest({ ...base, origin: 'null' }).ok, true);
  assert.deepEqual(evaluatePanelRequest({ ...base, method: 'POST', origin: 'null' }), { ok: false, status: 403, code: 'forbidden_origin' });
  assert.equal(evaluatePanelRequest({ ...base, method: 'OPTIONS', origin: 'null' }).ok, true);
});

test('G8 Host 回环变体 localhost / [::1] / 127.x 均放行', () => {
  for (const host of ['localhost:63782', '127.0.0.1', '127.0.0.2:63782', '[::1]:63782']) {
    assert.equal(evaluatePanelRequest({ ...base, host, remoteAddress: '127.0.0.1' }).ok, true, host);
  }
});

test('G9 辅助函数', () => {
  assert.deepEqual(parseTrustedHosts(' A.lan , b.lan:8080 ,, '), ['a.lan', 'b.lan:8080']);
  assert.deepEqual(parseTrustedHosts(['x.lan', ' y.lan ']), ['x.lan', 'y.lan']);
  assert.deepEqual(parseTrustedHosts(''), []);
  assert.equal(isLoopbackHostname('localhost'), true);
  assert.equal(isLoopbackHostname('[::1]'), true);
  assert.equal(isLoopbackHostname('127.0.0.1'), true);
  assert.equal(isLoopbackHostname('127.0.0.1.evil'), false);
  assert.equal(isLoopbackHostname('192.168.1.2'), false);
  assert.equal(isLoopbackHostname(null), false);
  assert.equal(isLoopbackAddress('127.0.0.1'), true);
  assert.equal(isLoopbackAddress('::ffff:127.0.0.1'), true);
  assert.equal(isLoopbackAddress('::1'), true);
  assert.equal(isLoopbackAddress('192.168.1.2'), false);
  assert.equal(isLoopbackAddress(undefined), false);
});
