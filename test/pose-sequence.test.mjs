import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createWhaleLive2d, loadModel } from '../src/index.mjs';
import { normalizeSequence, appendSequence, frameTime, sampleSequence, PosePlayer, totalTime } from '../src/pose-sequence.mjs';
import { WhalePuppet } from '../runtime/whale-puppet.mjs';

const model = loadModel();
const normalize = raw => normalizeSequence(raw, model);
const pair = (from = {}, to = {}) => normalize({ frames: [
  { view: 'front', duration: 400, x: -20, y: 10, rotation: 0, scale: .5, ease: 'linear', ...from },
  { view: 'turn_back', duration: 300, x: 20, y: 0, rotation: 360, scale: 1.5, ...to }
] });

test('六段预设共用现有 11 张图，换图点严格遵循帧长', () => {
  const ids = new Set();
  for (const [id] of Object.entries(model.sequences)) {
    const clip = normalize(id);
    assert.equal(clip.loop, true);
    assert.equal(frameTime(clip, clip.frames.length), totalTime(clip));
    for (const [i, f] of clip.frames.entries()) {
      ids.add(f.view);
      assert.equal(sampleSequence(clip, frameTime(clip, i)).index, i);
      assert.equal(sampleSequence(clip, frameTime(clip, i + 1) - .1).index, i);
      assert.equal(model.views[f.view].anchor.length, 2);
    }
  }
  assert.deepEqual(ids, new Set(Object.keys(model.views)));
  assert.equal(Object.keys(model.sequences).length, 6);
});

test('中途只移动一张原图，独立过渡位置、缩放、弧高和完整转数', () => {
  const c = pair({ arc: 12 });
  assert.deepEqual(sampleSequence(c, 200), { index: 0, view: 'front', flip: false, x: 0, y: -7, scale: 1, rotation: 180 });
  assert.equal(sampleSequence(c, 400).view, 'turn_back');
  assert.equal(sampleSequence(pair({}, { rotation: -720 }), 300).rotation, -540);
  assert.equal(sampleSequence(pair({ ease: 'in' }), 200).x, -10);
  assert.equal(sampleSequence(pair({ ease: 'out' }), 200).x, 10);
  assert.equal(sampleSequence(pair({ ease: 'smooth' }), 100).x, -13.75);
});

test('位置瞬移保留缩放和旋转，整帧定住会同时冻结全部变换', () => {
  const c = pair({ teleport: true, arc: 20 });
  assert.deepEqual(sampleSequence(c, 200), { index: 0, view: 'front', flip: false, x: -20, y: 10, scale: 1, rotation: 180 });
  assert.equal(sampleSequence(c, 400).x, 20);
  const held = pair({ ease: 'step' });
  assert.deepEqual(sampleSequence(held, 399), sampleSequence(held, 0));
  assert.equal(sampleSequence(held, 400).rotation, 360);
});

test('暂停、定位、变速、跨圈和重播都以相对毫秒计时', () => {
  let ms = 100;
  const p = new PosePlayer(normalize({ ...pair(), speed: 2, loop: true }), () => ms);
  p.play();
  ms += 3 * 350 + 225;
  assert.equal(p.read().position, 450);
  p.pause(); ms += 600;
  assert.equal(p.read().position, 450);
  p.seek(200); p.play(); ms += 50;
  assert.equal(p.read().position, 300);
  assert.throws(() => p.seek(NaN), { code: 'bad_sequence' });
  const once = new PosePlayer(pair(), () => ms);
  once.play(); ms += 700;
  assert.equal(once.read().playing, false);
  assert.equal(once.read().sample.view, 'turn_back');
  once.play();
  assert.equal(once.read().position, 0);
});

test('串联空翻后不会反转，示例覆盖全部姿态并可再次导入', () => {
  const first = normalize('tumble');
  const clip = appendSequence(first, normalize('hop'), model);
  assert.equal(sampleSequence(clip, totalTime(first)).rotation, 360);
  assert.equal(clip.frames.length, first.frames.length + normalize('hop').frames.length);
  assert.equal(clip.frames.at(-1).rotation, 360);
  const triple = appendSequence(clip, normalize('hello'), model);
  assert.equal(totalTime(triple), totalTime(first) + totalTime(normalize('hop')) + totalTime(normalize('hello')));
  assert.equal(sampleSequence(triple, totalTime(clip)).rotation, 360);
  assert.equal(sampleSequence(triple, totalTime(triple) - 1).rotation, 360);
  const data = JSON.parse(readFileSync(new URL('../demo/sequences/showcase.json', import.meta.url),'utf8'));
  const show = normalize(data);
  assert.equal(show.frames.length, 84);
  assert.equal(totalTime(show), 18385);
  assert.deepEqual(new Set(show.frames.map(f => f.view)), new Set(Object.keys(model.views)));
  assert.deepEqual(normalize(JSON.parse(JSON.stringify(show))), show);
});

test('循环边界自动就近回正，明确写入的正转和反转保留整圈', () => {
  for (const rotation of [360,-720]) {
    const loop = normalize({ ...pair({}, { rotation }), loop: true });
    assert.equal(sampleSequence(loop, 200).rotation, rotation / 2);
    assert.equal(sampleSequence(loop, 550).rotation, rotation);
    const reverse = normalize({ ...loop, frames: [...loop.frames,loop.frames[0]] });
    assert.equal(sampleSequence(reverse, 550).rotation, rotation / 2);
  }
  const quarter = normalize({ ...pair({}, { rotation: 270 }), loop: true });
  assert.equal(sampleSequence(quarter, 550).rotation, 315);
});

test('无效片段拒绝导入，保留正在播放的动作', () => {
  const api = createWhaleLive2d();
  api.playSequence('hello');
  for (const raw of [
    { frames: [] }, { frames: new Array(2) }, { frames: Array(241).fill({ view: 'front' }) },
    { preset: 'constructor' }, { preset: 'hop', frames: [] }, { frames: [{ view: 'toString' }] },
    ...[{ duration: 0 }, { x: Infinity }, { rotation: 3601 }, { scale: 0 }, { ease: 'bad' },
      { flip: 'true' }, { teleport: 1 }].map(f => ({ frames: [{ view: 'front', ...f }] }))
  ]) assert.throws(() => api.playSequence(raw));
  assert.equal(api.getState().sequence.clip.name, '探头问好');
  api.stopSequence();
  assert.throws(() => api.seekSequence(10), { code: 'no_sequence' });
});

test('同一控制器中木偶动作、手动切换和复位能退出姿态序列', () => {
  let now = 0;
  const api = createWhaleLive2d({ now: () => now });
  api.setExpression('sad');
  api.playMotion('spin');
  assert.equal(api.invoke('playSequence', pair()).motion, null);
  now = .4;
  assert.equal(api.pauseSequence().sequence.sample.view, 'turn_back');
  api.seekSequence(180);
  now += 1;
  assert.equal(api.resumeSequence().sequence.position, 180);
  assert.equal(api.stopSequence().expression, 'sad');
  api.playSequence('hop'); assert.equal(api.playMotion('wave').sequence, null);
  api.playSequence('flash'); assert.equal(api.setView('front').sequence, null);
  api.playSequence('drift'); assert.equal(api.reset().sequence, null);
});

test('正面也只画单张 PNG，旋转、翻转和倍率围绕当前姿态的躯干中心生效', () => {
  const calls = [];
  const ctx = new Proxy({}, { get: (_, k) => (...args) => calls.push([k, ...args]) });
  const p = new WhalePuppet({ width: 1600, height: 1000, getContext: () => ctx });
  p.model = model;
  p.controller = createWhaleLive2d({ now: () => 0 }).controller;
  p.images = { get: f => f };
  p.loaded = true;
  p.controller.playSequence(pair({ flip: true }));
  p.controller.seekSequence(200);
  p.draw();
  assert.deepEqual(calls.filter(c => c[0] === 'drawImage'), [['drawImage', 'views/front.png', -553, -1066]]);
  assert.deepEqual(calls.find(c => c[0] === 'rotate'), ['rotate', Math.PI]);
  assert.deepEqual(calls.find(c => c[0] === 'scale'), ['scale', -720/1333, 720/1333]);
  assert.deepEqual(calls.find(c => c[0] === 'translate'), ['translate', 800, 550]);
});
