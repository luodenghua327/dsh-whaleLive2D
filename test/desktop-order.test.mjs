import test from 'node:test';
import assert from 'node:assert/strict';
import { createWhaleLive2d, loadModel, startBridge } from '../src/index.mjs';
import { WhaleController } from '../src/controller.mjs';
import { desktopTick, desktopUpdates } from '../src/desktop-order.mjs';
import { createAppearanceTracker, beginAppearanceSession, ackAppearance, planAppearanceSync } from '../desktop/pet-sync.mjs';

const model = loadModel();
function setup() {
  const ctl = new WhaleController(model);
  let now = 10;
  const sync = desktopUpdates(ctl, () => now);
  return { ctl, sync, at: t => { now = t; } };
}

test('同一参数先由 AI 改再点菜单，旧显示版本上的用户选择仍被采纳', () => {
  const { ctl, sync, at } = setup();
  const rev = ctl.getState().appearanceRev;
  ctl.setOpacity(0.62);
  at(30);
  const next = sync({ opacity: 0.5, edits: { opacity: 20 } }, rev);
  assert.equal(next.opacity, 0.5);
  assert.equal(next.appearanceRev.opacity, 3);
  assert.equal(sync({ opacity: 0.3, edits: { opacity: 20 } }, next.appearanceRev).opacity, 0.5);
  assert.equal(sync({ opacity: 0.9, edits: { opacity: 19 } }, next.appearanceRev).opacity, 0.5);
});

test('菜单先改、AI 后改，即使回传沿用最新版本也不能倒退；不同参数互不覆盖', () => {
  const { ctl, sync, at } = setup();
  const old = ctl.getState().appearanceRev;
  at(20);
  const rev = ctl.setOpacity(0.62).appearanceRev;
  ctl.setSize(448);
  at(40);
  const next = sync({ opacity: 0.5, size: 450, dock: true, edits: { opacity: 15, size: 25, dock: 30 } }, rev);
  assert.deepEqual([next.opacity, next.size, next.dock], [0.62, 450, true]);
  const stale = sync({ opacity: 1, size: 360, dock: false }, old);
  assert.deepEqual([stale.opacity, stale.size, stale.dock], [0.62, 450, true]);
  assert.deepEqual(stale.appearanceRev, next.appearanceRev);
});

test('恢复默认只推进对应字段，吸附的手动操作独立；重置全部也按操作时间生效', () => {
  const { ctl, sync, at } = setup();
  const rev = ctl.getState().appearanceRev;
  at(20);
  ctl.resetAppearance();
  at(30);
  const packet = { opacity: 0.5, size: 450, dock: true, edits: { opacity: 15, size: 15, dock: 15 } };
  const next = sync(packet, rev);
  assert.deepEqual([next.opacity, next.size, next.dock], [1, 360, true]);
  at(40);
  ctl.reset();
  at(50);
  assert.equal(sync({ dock: true, edits: { dock: 35 } }, ctl.getState().appearanceRev).dock, false);
});

test('无效编辑、未来的时间、错误版本和旧控制器回执不污染下一次合并', () => {
  const { ctl, sync, at } = setup();
  const rev = ctl.setSize(300).appearanceRev;
  at(50);
  for (const when of [0, -1, 1.5, '43', NaN, Infinity, 100]) {
    assert.equal(sync({ size: 450, edits: { size: when } }, rev).size, 300);
  }
  for (const wrong of [{}, { size: 9 }, { size: -1 }, { size: null }]) {
    assert.equal(sync({ size: 450, edits: { size: 45 } }, wrong).size, 300);
  }
  assert.equal(sync({ size: -42, edits: { size: 48 } }, rev).size, 300);
  assert.throws(() => sync({ size: 450, instanceId: 'expired' }, rev), { code: 'desktop_reconnect' });
  assert.equal(sync({ size: 450, edits: { size: 35 } }, rev).size, 450);
});

test('普通菜单确认与冲突裁决后，再次发出相同目标仍可变更', () => {
  const t = createAppearanceTracker();
  const base = { opacity: 0.75, size: 360, dock: false };
  beginAppearanceSession(t, base, { opacity: 1, size: 1, dock: 1 });
  const requested = planAppearanceSync(t, { opacity: 0.62, appearanceRev: { opacity: 2 } });
  ackAppearance(t, { ...base, opacity: 0.5 });
  assert.equal(t.fields.opacity.inflightToken, requested.requestToken);
  ackAppearance(t, { ...base, opacity: 0.5 }, requested.requestToken);
  ackAppearance(t, { ...base, opacity: 0.62 });
  assert.deepEqual(planAppearanceSync(t, { opacity: 0.5, appearanceRev: { opacity: 3 } }).patch, { opacity: 0.5 });
});

test('实际回环桥区分用户选择与迟到的回传，拒绝旧实例，私有时间字段不进入 AI 回执', async t => {
  const api = createWhaleLive2d();
  const bridge = await startBridge(api, { port: 0 });
  t.after(() => bridge.close());
  async function submit(body) {
    const r = await fetch(new URL('/api/desktop-state', bridge.url), {
      method: 'POST', body: JSON.stringify(body), signal: AbortSignal.timeout(4000),
    });
    return r.json();
  }
  const { result: initial } = await submit({ mode: 'hello', size: 360 });
  const { instanceId, appearanceRev: revs } = initial;
  assert.equal(instanceId, api.getState().instanceId);
  const time = desktopTick();
  api.invoke('setOpacity', { opacity: 0.62 });
  api.invoke('setSize', { size: 448 });
  const packet = { mode: 'update', instanceId, revs, size: 450, opacity: 0.5, edits: { size: desktopTick(), opacity: time } };
  const { result } = await submit(packet);
  assert.equal(result.opacity, 0.62);
  assert.equal(result.size, 450);
  assert.ok(!('edits' in result) && !('edits' in api.invoke('getState')));
  assert.equal((await submit({ ...packet, instanceId: 'another' })).error.code, 'desktop_reconnect');
  assert.equal(api.getState().size, 450);
});
