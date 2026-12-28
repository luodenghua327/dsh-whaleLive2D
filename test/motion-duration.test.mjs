import test from 'node:test';
import assert from 'node:assert/strict';
import { createWhaleLive2d } from '../src/index.mjs';
import { motionOffsets, motionProgress, MOTION_VIEW_SEQUENCE } from '../runtime/motion-playback.mjs';

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);

test('单个动作指定毫秒时长：默认值、独立时长与自然结束回待机', () => {
  let now = 0;
  const api = createWhaleLive2d({ now: () => now });
  let s = api.playMotion('wave', { durationMs: 2000 });
  assert.equal(s.motion.durationMs, 2000);
  assert.equal(s.motion.duration, 2);
  assert.equal(s.motion.elapsed, 0);
  now = 1.99;
  assert.equal(api.getState().motion.name, 'wave');
  now = 2.001;
  assert.equal(api.getState().motion, null);
  // 不指定时长沿用原默认（点默认 1.2 秒）
  s = api.playMotion('nod');
  assert.equal(s.motion.durationMs, 1200);
  assert.equal(s.motion.duration, 1.2);
  now += 1.199;
  assert.equal(api.getState().motion.name, 'nod');
  now += 0.002;
  assert.equal(api.getState().motion, null);
  // 0.8 秒、1.5 秒、1 秒、3 秒分别生效
  for (const [name, ms] of [['nod', 800], ['shake', 1500], ['jump', 1000], ['spin', 3000]]) {
    s = api.invoke('playMotion', { name, duration: ms });
    assert.equal(s.motion.name, name);
    assert.equal(s.motion.durationMs, ms);
    assert.equal(s.motion.duration, ms / 1000);
    now += ms / 1000 - 0.001;
    assert.equal(api.getState().motion.name, name);
    now += 0.002;
    assert.equal(api.getState().motion, null);
  }
});

test('连续同名/不同名调用各自独立、带新 id 重新计时，idle 与序列可中断', () => {
  let now = 100;
  const api = createWhaleLive2d({ now: () => now });
  let a = api.playMotion('wave', { durationMs: 2000 });
  const id1 = a.motion.id;
  now += 0.5;
  let b = api.playMotion('wave', { durationMs: 3000 });
  assert.ok(b.motion.id > id1, '同名重播必须产生新 id');
  assert.equal(b.motion.elapsed, 0);
  assert.equal(b.motion.durationMs, 3000);
  assert.equal(api.getState().motion.durationMs, 3000);
  now += 0.5;
  let c = api.playMotion('nod', { durationMs: 800 });
  assert.notEqual(c.motion.id, b.motion.id);
  assert.equal(c.motion.name, 'nod');
  assert.equal(c.motion.durationMs, 800);
  assert.equal(c.motion.elapsed, 0);
  // 非法时长不打断当前动作
  const rev = api.getState().revision;
  for (const bad of [99, 10001, 0, -5, '800', NaN, Infinity]) {
    assert.throws(() => api.playMotion('jump', { durationMs: bad }), { code: 'bad_duration' });
  }
  assert.equal(api.getState().motion.name, 'nod');
  assert.equal(api.getState().motion.durationMs, 800);
  assert.equal(api.getState().revision, rev);
  // idle 中断
  assert.equal(api.playMotion('idle').motion, null);
  // 姿态序列替换动作
  api.playMotion('shake', { durationMs: 1500 });
  const seq = api.playSequence({ preset: 'hop', loop: false, duration: 1500 });
  assert.equal(seq.motion, null);
  assert.ok(seq.sequence);
});

test('动作偏移曲线按单次时长归一化，起止严格静止，spin 完整一圈回正面', () => {
  const cases = ['nod', 'shake', 'wave', 'jump'];
  for (const name of cases) {
    for (const durationMs of [100, 800, 1500, 2000, 3000, 10000]) {
      const rest = motionOffsets({ name, elapsed: 0, duration: durationMs / 1000 });
      for (const key of ['headRot', 'headX', 'bodyY', 'handR', 'squash']) assert.equal(rest[key], 0, `${name}@0 ${key}`);
      assert.ok(rest.sleeveR === undefined || rest.sleeveR === 0);
      const end = motionOffsets({ name, elapsed: durationMs / 1000, duration: durationMs / 1000 });
      for (const key of ['headRot', 'headX', 'bodyY', 'handR', 'squash']) assert.equal(end[key], 0, `${name}@1 ${key}`);
      // 同一归一化进度在不同时长下得到相同偏移
      const x = motionOffsets({ name, elapsed: 0.25 * durationMs / 1000, duration: durationMs / 1000 });
      const y = motionOffsets({ name, elapsed: 0.25 * 4000 / 1000, duration: 4 });
      for (const key of ['headRot', 'headX', 'bodyY', 'handR', 'squash']) near(x[key], y[key], 1e-12);
    }
    let peak = 0;
    for (let i = 1; i < 20; i++) {
      const sample = motionOffsets({ name, elapsed: i / 20, duration: 1 });
      for (const key of ['headRot', 'headX', 'bodyY', 'handR', 'squash']) peak = Math.max(peak, Math.abs(sample[key] ?? 0));
    }
    assert.ok(peak > 1e-6, `${name} 中段应有明显动作`);
  }
  // spin：按进度依次切换转身视角，0 和终点都正面
  assert.equal(motionOffsets({ name: 'spin', elapsed: 0, duration: 3 }).viewIndex, 'front');
  assert.equal(motionOffsets({ name: 'spin', elapsed: 3, duration: 3 }).viewIndex, 'front');
  const seen = new Set();
  for (let i = 0; i < 80; i++) seen.add(motionOffsets({ name: 'spin', elapsed: i / 80 * 3, duration: 3 }).viewIndex);
  assert.deepEqual([...seen].sort(), [...new Set(MOTION_VIEW_SEQUENCE)].sort());
  // 非法/缺失时长安全退化
  assert.equal(motionProgress({ name: 'wave', elapsed: 1, duration: 0 }), 0);
  assert.equal(motionProgress({ name: 'wave', elapsed: Infinity, duration: 1 }), 0);
  assert.deepEqual(motionOffsets(null), { headRot: 0, headX: 0, bodyY: 0, handR: 0, viewIndex: null, squash: 0 });
  assert.deepEqual(motionOffsets({ name: 'wave', elapsed: 5, duration: -1 }), { headRot: 0, headX: 0, bodyY: 0, handR: 0, viewIndex: null, squash: 0 });
});