import test from 'node:test';
import assert from 'node:assert/strict';
import { createWhaleLive2d, loadModel } from '../src/index.mjs';
import { normalizeSequence, PosePlayer, totalTime, PLAYBACK_SPEED_SPEC } from '../src/pose-sequence.mjs';

const model = loadModel();
const ids = Object.keys(model.sequences);

test('六个预设均可按 duration 指定总播放毫秒时长，实际耗时与指定值一致', () => {
  for (const id of ids) {
    const raw = model.sequences[id];
    const total = raw.frames.reduce((sum, f) => sum + (f.duration ?? 350), 0);
    const minMs = Math.ceil(total / PLAYBACK_SPEED_SPEC.max), maxMs = Math.floor(total / PLAYBACK_SPEED_SPEC.min);
    for (const target of [minMs, Math.max(minMs, Math.round(total * 0.35)), Math.round(total * 0.7), Math.min(maxMs, 3000), maxMs]) {
      const clip = normalizeSequence({ preset: id, loop: false, duration: target }, model);
      assert.ok(clip.speed >= PLAYBACK_SPEED_SPEC.min && clip.speed <= PLAYBACK_SPEED_SPEC.max, `${id} ${target}`);
      assert.ok(Math.abs(total / clip.speed - target) < 1e-6, `${id} ${target}`);
      let now = 0;
      const player = new PosePlayer(clip, () => now);
      player.play();
      now = target - 1;
      assert.equal(player.read().playing, true, `${id} ${target} 未结束过早`);
      now = target + 0.01;
      const end = player.read();
      assert.equal(end.playing, false, `${id} ${target} 应结束`);
      assert.equal(end.position, total);
    }
  }
});

test('预设 duration 与 speed 互斥、超范围报错含可行范围，默认行为不变', () => {
  const total = totalTime(normalizeSequence('hop', model));
  const minMs = Math.ceil(total / PLAYBACK_SPEED_SPEC.max), maxMs = Math.floor(total / PLAYBACK_SPEED_SPEC.min);
  assert.throws(() => normalizeSequence({ preset: 'hop', duration: minMs - 1 }, model), (e) => e.code === 'bad_duration' && e.message.includes(String(minMs)));
  assert.throws(() => normalizeSequence({ preset: 'hop', duration: maxMs + 1 }, model), (e) => e.code === 'bad_duration' && e.message.includes(String(maxMs)));
  assert.throws(() => normalizeSequence({ preset: 'hop', duration: '1000' }, model), { code: 'bad_duration' });
  assert.throws(() => normalizeSequence({ preset: 'hop', speed: 2, duration: 2000 }, model), { code: 'bad_duration' });
  const base = normalizeSequence('hop', model);
  assert.equal(base.speed, 1);
  // 速度区间上限提升至 8，超过仍拒绝
  assert.equal(normalizeSequence({ preset: 'hop', speed: 8 }, model).speed, 8);
  assert.throws(() => normalizeSequence({ preset: 'hop', speed: 8.01 }, model));
});

test('控制器 playSequence 支持 duration，且不改动原始预设数据', () => {
  const original = JSON.stringify(model.sequences);
  let now = 0;
  const api = createWhaleLive2d({ model, now: () => now });
  const r = api.playSequence({ preset: 'hop', loop: false, duration: 1500 });
  assert.ok(Math.abs(r.sequence.duration / r.sequence.clip.speed - 1500) < 1e-6);
  assert.equal(r.sequence.playing, true);
  now = 1.4;
  assert.equal(api.getState().sequence.playing, true);
  now = 1.5;
  const ended = api.getState().sequence;
  assert.equal(ended.playing, false);
  assert.ok(Math.abs(ended.position - ended.duration) < 1e-6);
  // durationMs 别名
  const r2 = api.playSequence({ preset: 'pirouette', loop: false, durationMs: 1100 });
  assert.ok(Math.abs(r2.sequence.duration / r2.sequence.clip.speed - 1100) < 1e-6);
  assert.throws(() => api.playSequence({ preset: 'hop', loop: false, duration: 10 }), { code: 'bad_duration' });
  assert.equal(api.getState().sequence.clip.idlePreset, 'pirouette', '非法 duration 不应替换当前序列');
  assert.equal(JSON.stringify(model.sequences), original);
});