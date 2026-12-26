import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { WhaleController } from '../src/controller.mjs';
import { loadModel } from '../src/index.mjs';
import { WhalePuppet } from '../runtime/whale-puppet.mjs';

const asset = (file) => new URL('../assets/' + file, import.meta.url);
const base = ['layers/Eyes_Open.png', 'layers/Eyes_Iris.png', 'layers/Eyes_Orbit.png'];
const lashes = ['layers/Eyes_Lash_L.png', 'layers/Eyes_Lash_R.png'];

// Record the renderer's actual draw order without a browser or native canvas package.
function renderer() {
  const painted = [], clips = [];
  const ctx = {
    save() {}, restore() {}, setTransform() {}, translate() {}, clearRect() {},
    beginPath() {}, clip() {}, rect(...args) { clips.push(args); },
    drawImage(file) {
      assert.ok(file && existsSync(asset(file)), 'Missing asset ' + file);
      painted.push(file);
    }
  };
  const puppet = new WhalePuppet({ width: 1152, height: 2048, getContext: () => ctx });
  puppet.model = loadModel();
  puppet.controller = new WhaleController(puppet.model);
  puppet.controller.setIdle(false);
  puppet.controller.setAutoBlink(false);
  puppet.manualTime = 1;
  puppet.images = { get: file => file };
  puppet.loaded = true;
  return (name, eyeOpen = 1) => {
    painted.length = clips.length = 0;
    puppet.controller.setExpression(name);
    puppet.controller.setParams({ eyeOpen });
    puppet.draw();
    const bangs = painted.indexOf('layers/Face_Bangs.png');
    assert.ok(bangs > painted.indexOf('layers/Face_NoEyes.png'));
    const eyes = painted.filter(f => /^(layers\/Eyes|expr\/(eyes|iris)_)/.test(f));
    for (const file of eyes) assert.ok(painted.lastIndexOf(file) < bangs);
    return { eyes, clips: [...clips] };
  };
}

test('默认睫毛左右各一层，保留原始 Eyes.png', () => {
  const m = loadModel();
  assert.deepEqual(m.layers.filter(l => l.slot === 'lash').map(l => l.file), lashes);
  assert.equal(createHash('sha256').update(readFileSync(asset('layers/Eyes.png'))).digest('hex'),
    'ea49243412646c8fa5263bb8d7db604b943a8185e97ad142e0ba5385672d1cdf');
  assert.deepEqual(renderer()('neutral').eyes, [...base, ...lashes]);
});

test('切换半睁表情只绘制对应虹膜与眼眶，切回常态无残留', () => {
  const frame = renderer();
  for (const e of ['sad', 'angry', 'sleepy']) {
    assert.deepEqual(frame(e).eyes, ['expr/iris_' + e + '.png', 'expr/eyes_' + e + '.png']);
  }
  assert.deepEqual(frame('neutral').eyes, [...base, ...lashes]);
});

test('眨眼俏皮裁剪掉左眼的三个常态图层，闭眼、开心无常态眼眶', () => {
  const frame = renderer();
  const wink = frame('wink');
  assert.deepEqual(wink.eyes, [...base, lashes[1], 'expr/eyes_wink_l.png']);
  assert.deepEqual(wink.clips, Array(3).fill([547, 0, 605, 2048]));
  assert.deepEqual(frame('blink').eyes, ['expr/eyes_closed.png']);
  assert.deepEqual(frame('happy').eyes, ['expr/eyes_happy.png']);
});

test('半眨眼各档使用成对的眼眶和虹膜，完全闭合只留闭眼线', () => {
  const frame = renderer();
  for (const [open, key] of [[.88, 'high'], [.7, 'mid'], [.6, 'low']]) {
    assert.deepEqual(frame('neutral', open).eyes, [
      'expr/iris_blink_' + key + '.png', 'expr/eyes_blink_' + key + '.png'
    ]);
  }
  assert.deepEqual(frame('smile', 0).eyes, ['expr/eyes_closed.png']);
  assert.deepEqual(frame('smile', 1).eyes, [...base, ...lashes]);
});
