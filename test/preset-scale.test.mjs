import test from 'node:test';
import assert from 'node:assert/strict';
import { createWhaleLive2d, loadModel } from '../src/index.mjs';
import { frameTime, normalizeSequence, sampleSequence } from '../src/pose-sequence.mjs';
import { WhalePuppet } from '../runtime/whale-puppet.mjs';
import { onHead } from '../runtime/head-press.mjs';
import { computeTransformStage, headBoxForPose, clampWithHead } from '../desktop/stage.mjs';

const model = loadModel();
const ids = Object.keys(model.sequences);
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-7, `${a} ≠ ${b}`);

function fixture(width = 720, height = 1280) {
  const calls = [];
  const ctx = new Proxy({ getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) },
    { get: (obj, name) => obj[name] ?? ((...args) => calls.push([name, ...args])) });
  const p = new WhalePuppet({ width, height, getContext: () => ctx });
  const api = createWhaleLive2d({ model, now: () => 0 });
  p.loaded = true;
  p.model = model;
  p.controller = api.controller;
  p.images = { get: file => file };
  p.manualTime = 0;
  p.rig = { draw: () => 'mesh' };
  return { api, p, calls };
}

test('六个预设的首尾沿用待机倍率、躯干位置和脚底高度，切回后不累积留白', () => {
  for (const [w, h] of [[720, 1280], [361, 643], [1600, 1000]]) {
    const { api, p, calls } = fixture(w, h);
    p.draw();
    const [, s, , , , x, y] = calls.filter(c => c[0] === 'setTransform').at(-1);
    near(s, Math.min(w / 1152, h / 2048));
    for (const preset of ids) {
      const { sequence } = api.playSequence({ preset, loop: false });
      p.setPresetPadding(true);
      p.setPresetPadding(true);
      for (const ms of [0, sequence.duration]) {
        api.seekSequence(ms);
        p.draw();
        const r = p.headFrame.placement;
        near(r.scale, s);
        near(r.x - p.padding.x, x + 553 * s);
        near(r.y - p.padding.y, y + 1066 * s);
        near(r.y - p.padding.y + (1733 - r.ay) * r.scale, y + 1733 * s);
        near(Math.cos(r.angle), 1);
        if (p.currentView === 'front') {
          assert.ok(onHead(p.headFrame, r.x, r.y - 330 * s));
          assert.ok(!onHead(p.headFrame, r.x, r.y + 550 * s));
        }
      }
      api.stopSequence();
      p.setPresetPadding(false);
      assert.deepEqual([p.canvas.width, p.canvas.height], [w, h]);
      assert.equal(p.lastDrawn.renderer, 'mesh');
    }
  }
});

test('只消除横屏基准缩放，保留全部关键帧的相对倍率、计时、瞬移、跳跃弧线和整圈', () => {
  const { api } = fixture();
  const original = JSON.stringify(model.sequences);
  for (const id of ids) {
    const raw = normalizeSequence(id, model);
    const { clip } = api.playSequence(id).sequence;
    assert.equal(clip.idlePreset, id);
    assert.equal(clip.frames.length, raw.frames.length);
    assert.equal(clip.loop, raw.loop);
    for (const [i, key] of raw.frames.entries()) {
      for (const field of ['view', 'duration', 'arc', 'ease', 'teleport', 'flip']) {
        assert.equal(clip.frames[i][field], key[field]);
      }
      const ms = frameTime(raw, i) + key.duration / 2;
      near(sampleSequence(clip, ms).scale, sampleSequence(raw, ms).scale / raw.frames[0].scale);
    }
  }
  assert.equal(api.playSequence('tumble').sequence.clip.frames.at(-1).rotation, 360);
  assert.ok(api.playSequence('hello').sequence.clip.frames.some(f => f.scale > 1.4));
  const hop = api.playSequence('hop').sequence.clip;
  assert.ok(hop.frames[1].scale < 1 && hop.frames[4].scale > 1 && hop.frames[4].y < 0);
  assert.equal(JSON.stringify(model.sequences), original);
});

test('控制桥完整片段传递一次或多次都不二次缩放，同名自定义动作维持编辑器构图', () => {
  const { api, p } = fixture();
  for (const preset of ids) {
    const { clip } = api.invoke('playSequence', { preset, speed: 1.5, loop: false }).sequence;
    let received = clip;
    for (let i = 0; i < 3; i++) {
      received = api.playSequence(JSON.parse(JSON.stringify(received))).sequence.clip;
      assert.deepEqual(received, clip);
    }
    const custom = normalizeSequence(preset, model);
    assert.deepEqual(api.playSequence(custom).sequence.clip, custom);
    p.setPresetPadding(false, 1600, 1000);
    p.draw();
    near(p.headFrame.placement.scale, (720 / 1333) * custom.frames[0].scale);
    near(p.headFrame.placement.x, 800 + 16 * custom.frames[0].x);
    near(p.headFrame.placement.y, 500 + 10 * custom.frames[0].y);
  }
});

test('三档桌面尺寸在预设中扩展透明区，旋转和平移继续以待机位置为准', () => {
  for (const width of [280, 360, 450]) {
    const base = { width, height: Math.round(width * 16 / 9), x: 538, y: 246 };
    for (const rotation of [0, 90, 135, -45, 360]) {
      const input = { x: 20, y: -15, rotation };
      const normal = computeTransformStage(base, input);
      for (const preset of ids) {
        const box = headBoxForPose('front', true, preset);
        const d = computeTransformStage(base, input, box, true);
        assert.equal(d.desiredX + d.canvasLeft, normal.desiredX + normal.canvasLeft);
        assert.equal(d.desiredY + d.canvasTop, normal.desiredY + normal.canvasTop);
        assert.ok(d.stageWidth > normal.stageWidth && d.stageHeight > normal.stageHeight);
        if (width === 360 && rotation === 0) assert.deepEqual([d.stageWidth, d.stageHeight], [600, 720]);
        if (width === 360 && rotation === 90) assert.deepEqual([d.stageWidth, d.stageHeight], [720, 600]);
        const area = { x: -1920, y: -170, width: 1920, height: 1080 };
        const pos = clampWithHead(0, 1000, d.head, area);
        assert.ok(pos.x + d.head.left >= area.x && pos.x + d.head.right <= 0);
        assert.ok(pos.y + d.head.top >= area.y && pos.y + d.head.bottom <= 910);
      }
    }
  }
});
