import test from 'node:test';
import assert from 'node:assert/strict';
import { createWhaleLive2d, startBridge } from '../src/index.mjs';
import { OPACITY_SPEC, SIZE_SPEC, MOTION_DURATION_SPEC } from '../src/controller.mjs';

test('外观与吸附默认值和规格', () => {
  const api = createWhaleLive2d();
  const s = api.getState();
  assert.equal(s.opacity, 1);
  assert.equal(s.size, 360);
  assert.equal(s.dock, false);
  assert.equal(OPACITY_SPEC.min, 0.2);
  assert.equal(OPACITY_SPEC.max, 1);
  assert.equal(SIZE_SPEC.min, 180);
  assert.equal(SIZE_SPEC.max, 640);
  assert.equal(MOTION_DURATION_SPEC.min, 100);
  assert.equal(MOTION_DURATION_SPEC.max, 10000);
  assert.deepEqual(s.desktop, { running: false, connected: false });
});

test('透明度、大小、窗口吸附严格校验，非法参数不改变状态', () => {
  let now = 0;
  const api = createWhaleLive2d({ now: () => now });
  api.playMotion('wave', { durationMs: 500 });
  const rev = api.getState().revision;
  for (const bad of [0.19, 0, -1, 1.01, '0.5', null, undefined, NaN, Infinity]) {
    assert.throws(() => api.setOpacity(bad), { code: 'bad_opacity' }, String(bad));
  }
  for (const bad of [179, 641, 0, '360', null, undefined, NaN, Infinity]) {
    assert.throws(() => api.setSize(bad), { code: 'bad_size' }, String(bad));
  }
  for (const bad of ['true', 1, 0, null, undefined, {}]) {
    assert.throws(() => api.setDock(bad), { code: 'bad_dock' }, String(bad));
  }
  const s = api.getState();
  assert.equal(s.opacity, 1);
  assert.equal(s.size, 360);
  assert.equal(s.dock, false);
  assert.equal(s.revision, rev); // 失败调用不广播
  assert.equal(s.motion.durationMs, 500);

  assert.equal(api.setOpacity(0.6666).opacity, 0.667);
  assert.equal(api.setOpacity(0.2).opacity, 0.2);
  assert.equal(api.setSize(333.4).size, 333);
  assert.equal(api.setSize(180).size, 180);
  assert.equal(api.setSize(640).size, 640);
  assert.equal(api.setDock(true).dock, true);
  // invoke 别名
  assert.equal(api.invoke('setOpacity', { opacity: 0.75 }).opacity, 0.75);
  assert.equal(api.invoke('setSize', { width: 410 }).size, 410);
  assert.equal(api.invoke('setDock', { enabled: false }).dock, false);
  assert.throws(() => api.invoke('setDock', {}), { code: 'bad_dock' });
});

test('恢复默认透明度和大小不影响吸附、表情和动作；reset 重置全部', () => {
  const api = createWhaleLive2d({ now: () => 0 });
  api.setExpression('happy');
  api.playMotion('jump', { durationMs: 1200 });
  api.setOpacity(0.4);
  api.setSize(520);
  api.setDock(true);
  const r = api.resetAppearance();
  assert.equal(r.opacity, 1);
  assert.equal(r.size, 360);
  assert.equal(r.dock, true);
  assert.equal(r.expression, 'happy');
  assert.equal(r.motion.name, 'jump');
  const all = api.reset();
  assert.equal(all.opacity, 1);
  assert.equal(all.size, 360);
  assert.equal(all.dock, false);
  assert.equal(all.expression, 'neutral');
  assert.equal(all.motion, null);
  // 显式 reset 后，桌宠稍后启动上报的旧持久化外观不得覆盖默认值
  const s = api.helloDesktop({ opacity: 0.5, size: 520, dock: true });
  assert.deepEqual([s.opacity, s.size, s.dock], [1, 360, false]);
});

test('启动握手只采纳 AI 未明确设置过的字段，桌宠回传可校正实际状态', () => {
  let now = 0;
  const api = createWhaleLive2d({ now: () => now });
  // 全新控制器：采纳桌宠持久化的实际状态
  let s = api.helloDesktop({ opacity: 0.8, size: 450, dock: false });
  assert.deepEqual([s.opacity, s.size, s.dock], [0.8, 450, false]);
  // AI 在桌宠未启动时设置透明度与吸附，大小未动
  api.setOpacity(0.55);
  api.setDock(true);
  // 桌宠随后启动上报旧的实际状态：保留 AI 设置，未动的大小采纳桌宠值
  s = api.helloDesktop({ opacity: 0.8, size: 300, dock: false });
  assert.deepEqual([s.opacity, s.size, s.dock], [0.55, 300, true]);
  // 桌宠实际执行后的回传（例如吸附被拒绝）覆盖控制器
  s = api.syncDesktop({ dock: false });
  assert.equal(s.dock, false);
  assert.equal(s.opacity, 0.55);
  // 非法回传字段被忽略
  s = api.syncDesktop({ opacity: 9, size: 'x', dock: 1 });
  assert.deepEqual([s.opacity, s.size, s.dock], [0.55, 300, false]);
});

test('桌宠在途旧回传不会覆盖更新的 AI 指令（按字段版本号拒绝）', () => {
  const api = createWhaleLive2d({ now: () => 0 });
  api.setOpacity(0.8); // opacity 版本 2
  const rev = api.getState().appearanceRev;
  assert.equal(rev.opacity, 2);
  // AI 刚下发的旧版本回传（0.2）被忽略，当前值保持不变
  let s = api.syncDesktop({ opacity: 0.2, size: 420, dock: false }, {
    opacity: rev.opacity - 1, size: rev.size, dock: rev.dock,
  });
  assert.equal(s.opacity, 0.8);
  assert.equal(s.size, 420); // 同版本字段仍正常接受（握手/用户菜单）
  // 当前版本回传被接受，并产生新的版本号供主进程继续确认
  const cur = api.getState().appearanceRev;
  s = api.syncDesktop({ opacity: 0.3 }, { opacity: cur.opacity, size: cur.size, dock: cur.dock });
  assert.equal(s.opacity, 0.3);
  assert.equal(s.appearanceRev.opacity, cur.opacity + 1);
  // 刚接受的 0.3 再次回传（更新后的版本）不会继续自增
  s = api.syncDesktop({ opacity: 0.3 }, { opacity: s.appearanceRev.opacity });
  assert.equal(s.appearanceRev.opacity, cur.opacity + 1);
  // 同一毫秒内连续两条 AI 指令：旧指令的回传也必须被拒绝
  const before = api.setSize(380).appearanceRev.size;
  api.setSize(410);
  s = api.syncDesktop({ size: 380 }, { size: before });
  assert.equal(s.size, 410);
  assert.equal(s.appearanceRev.size, before + 1);
});

test('控制桥 /api/desktop-state 同步与 desktop 连接状态回执', async (t) => {
  const api = createWhaleLive2d({ now: () => 0 });
  api.desktop = { status: () => ({ running: true }) };
  const b = await startBridge(api, { port: 0 });
  t.after(() => b.close());
  const post = async (body) => {
    const res = await fetch(new URL('/api/desktop-state', b.url), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  let r = await post({ mode: 'hello', opacity: 0.9, size: 420, dock: false });
  assert.equal(r.status, 200);
  assert.deepEqual([r.body.result.opacity, r.body.result.size, r.body.result.dock], [0.9, 420, false]);
  api.setOpacity(0.6);
  r = await post({ mode: 'hello', opacity: 0.9, size: 420, dock: true });
  assert.deepEqual([r.body.result.opacity, r.body.result.size, r.body.result.dock], [0.6, 420, true]);
  r = await post({ mode: 'update', dock: false, size: 280 });
  assert.deepEqual([r.body.result.opacity, r.body.result.size, r.body.result.dock], [0.6, 280, false]);
  // 控制器版本随响应返回；AI 新指令之后，携带旧版本号的在途回传会被拒绝
  assert.equal(r.body.result.appearanceRev.size, 3);
  api.setSize(500);
  r = await post({ mode: 'update', size: 280, revs: { opacity: 3, size: 3, dock: 1 } });
  assert.equal(r.body.result.size, 500);
  assert.equal(r.body.result.appearanceRev.size, 4);
  r = await post({ mode: 'update', size: 280, revs: { opacity: 3, size: 4, dock: 1 } });
  assert.equal(r.body.result.size, 280);
  assert.equal(r.body.result.appearanceRev.size, 5);
  r = await post({ mode: 'bad' });
  assert.equal(r.status, 400);
  assert.equal(r.body.error.code, 'bad_mode');
  const badJson = await fetch(new URL('/api/desktop-state', b.url), { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{' });
  assert.equal(badJson.status, 400);
  // Origin: null（file:// 页面）不能直接 POST 同步状态
  const nullOrigin = await fetch(new URL('/api/desktop-state', b.url), { method: 'POST', headers: { 'content-type': 'application/json', origin: 'null' }, body: JSON.stringify({ mode: 'update', opacity: 0.2 }) });
  assert.equal(nullOrigin.status, 403);
  // 桌面 SSE 连接（?client=desktop）影响 desktop.connected
  const sse = await fetch(new URL('/api/events?client=desktop', b.url));
  const reader = sse.body.getReader();
  await reader.read();
  await new Promise((r) => setTimeout(r, 30));
  let st = api.getState();
  assert.deepEqual(st.desktop, { running: true, connected: true });
  const viaInvoke = api.invoke('setOpacity', { opacity: 0.7 });
  assert.deepEqual(viaInvoke.desktop, { running: true, connected: true });
  await reader.cancel();
  await new Promise((r) => setTimeout(r, 60));
  st = api.getState();
  assert.equal(st.desktop.connected, false);
});