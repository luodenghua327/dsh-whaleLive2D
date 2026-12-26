import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createWhaleLive2d, apply, SERVICE_NAME } from '../src/index.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

test('初始状态', () => {
  const api = createWhaleLive2d();
  const s = api.getState();
  assert.equal(s.expression, 'neutral');
  assert.equal(s.view, 'front');
});

test('表情：9 个新增 + 3 个原有，均可切换', () => {
  const api = createWhaleLive2d();
  const list = api.listExpressions();
  assert.equal(list.length, 12);
  assert.equal(list.filter((e) => e.origin === 'new').length, 9);
  for (const e of list) assert.equal(api.setExpression(e.id).expression, e.id);
  assert.throws(() => api.setExpression('nope'), (e) => e.code === 'unknown_expression' && e.available.length === 12);
});

test('视角：大角度面对屏幕 4 个、整体转身 6 个，均为新制作且文件存在', () => {
  const api = createWhaleLive2d();
  const views = api.listViews();
  const large = views.filter((v) => v.set === 'large_angle');
  const turn = views.filter((v) => v.set === 'turnaround');
  assert.equal(large.length, 4);
  assert.equal(turn.length, 6);
  for (const v of [...large, ...turn]) {
    assert.equal(v.origin, 'new');
    assert.ok(existsSync(join(ROOT, v.file)), v.file);
    assert.equal(api.setView(v.id).view, v.id);
  }
  assert.deepEqual(turn.map((v) => v.id).sort(), ['turn_back', 'turn_back_three_quarter', 'turn_side_left', 'turn_side_right', 'turn_three_quarter_left', 'turn_three_quarter_right']);
  assert.throws(() => api.setView('sideways'), (e) => e.code === 'unknown_view');
});

test('参数夹取与未知参数', () => {
  const api = createWhaleLive2d();
  assert.equal(api.setParams({ lookX: 5, mouthOpen: -2 }).params.lookX, 1);
  assert.equal(api.getState().params.mouthOpen, 0);
  assert.throws(() => api.setParams({ foo: 1 }), (e) => e.code === 'unknown_param');
  assert.throws(() => api.setParams({ lookY: 'abc' }), (e) => e.code === 'bad_params');
});

test('嘴型、动作、复位与统一入口', () => {
  const api = createWhaleLive2d();
  assert.equal(api.setMouth('grin').mouth, 'grin');
  api.setMouth('auto');
  assert.equal(api.getState().mouthOverride, null);
  assert.throws(() => api.setMouth('zzz'), (e) => e.code === 'unknown_mouth');
  assert.equal(api.playMotion('spin').motion.name, 'spin');
  assert.throws(() => api.playMotion('fly'), (e) => e.code === 'unknown_motion');
  api.invoke('setView', { name: 'turn_back' });
  api.invoke('setExpression', { expression: 'happy' });
  assert.equal(api.invoke('getState').view, 'turn_back');
  const r = api.reset();
  assert.equal(r.view, 'front');
  assert.equal(r.expression, 'neutral');
  assert.throws(() => api.invoke('nope'), (e) => e.code === 'unknown_method');
});

test('状态变更通知', () => {
  const api = createWhaleLive2d();
  const seen = [];
  const off = api.onChange((s, reason) => seen.push([reason, s.view]));
  api.setView('angle_look_up');
  off();
  api.setView('front');
  assert.deepEqual(seen, [['setView', 'angle_look_up']]);
});

test('pilosa / 旧 lfai apply：注册服务与指令，enabled=false 不注册，bridgePort:false 不开桥', () => {
  const provided = {};
  const registered = [];
  const noBridge = { bridgePort: false, autoStartDesktop: false };
  const ctx = { provide: (k, v) => { provided[k] = v; }, pilosa: { tools: { register: (t) => registered.push(t) } } };
  const api = apply(ctx, noBridge);
  assert.equal(provided[SERVICE_NAME], api);
  assert.equal(registered[0].name, 'dsh-whale-live2d__invoke');
  assert.equal(api.bridge, undefined);
  assert.equal(apply({}, { enabled: false }), undefined);
  // 旧 lfai 宿主（ctx.lfai.tools）仍兼容
  const legacy = [];
  apply({ provide: () => {}, lfai: { tools: { register: (t) => legacy.push(t) } } }, noBridge);
  assert.equal(legacy[0].name, 'dsh-whale-live2d__invoke');
});

test('模型引用的图层文件都存在', async () => {
  const { loadModel } = await import('../src/index.mjs');
  const m = loadModel();
  for (const l of m.layers) if (l.file) assert.ok(existsSync(join(ROOT, 'assets', l.file)), l.file);
  for (const mo of m.mouths) assert.ok(existsSync(join(ROOT, 'assets/expr', 'mouth_' + mo + '.png')), mo);
});
