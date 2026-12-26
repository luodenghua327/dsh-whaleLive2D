import test from 'node:test';
import assert from 'node:assert/strict';
import { createWhaleLive2d } from '../src/index.mjs';
import {
  TRANSFORM_SPEC, normalizeTransform, rotatedHeadAabb, transformBounds,
  transformToPixels, resolveTransformPixels,
} from '../src/transform-bounds.mjs';
import { createPageDrag } from '../demo/page-drag.mjs';

const rect = (left, top, width, height) => ({ left, top, right: left + width, bottom: top + height, width, height });
const HEAD_BOX = { left: 0.1, top: 0.1, right: 0.6, bottom: 0.5 };
const near = (a, b, eps = 1e-6) => Math.abs(a - b) < eps;

test('T1 normalizeTransform 夹取范围；transformToPixels 以显示内容宽高换算', () => {
  assert.deepEqual(normalizeTransform({ x: 10, y: -20, rotation: 45 }), { x: 10, y: -20, rotation: 45 });
  assert.deepEqual(normalizeTransform({ x: 999, y: -999, rotation: 999 }), { x: 100, y: -100, rotation: 360 });
  assert.deepEqual(normalizeTransform(null), { x: 0, y: 0, rotation: 0 });
  assert.deepEqual(transformToPixels({ x: 50, y: -25, rotation: 30 }, { width: 400, height: 600 }), { x: 200, y: -150, rotation: 30 });
  assert.equal(TRANSFORM_SPEC.rotation.max, 360);
});

test('T2 rotatedHeadAabb：绕元素中心顺时针旋转，返回旋转后的头部 AABB', () => {
  // 元素 400×600 @ (300,100)，中心 (500,400)；头部 [0.1,0.1]-[0.6,0.5] → 200×240 @ (340,160)-(540,400)
  const el = rect(300, 100, 400, 600);
  const h0 = rotatedHeadAabb(el, HEAD_BOX, null, 0);
  assert.deepEqual(h0, { left: 340, top: 160, right: 540, bottom: 400, width: 200, height: 240 });
  // 顺时针 90°：头部中心相对元素中心 (-60,-120) → (120,-60)；半宽/半高对调 120/100
  const h90 = rotatedHeadAabb(el, HEAD_BOX, null, 90);
  assert.ok(near(h90.left, 500) && near(h90.top, 240) && near(h90.right, 740) && near(h90.bottom, 440), JSON.stringify(h90));
  assert.ok(near(h90.width, 240) && near(h90.height, 200));
  // 180°：中心移到 (560,520)
  const h180 = rotatedHeadAabb(el, HEAD_BOX, null, 180);
  assert.ok(near(h180.left, 460) && near(h180.top, 400) && near(h180.right, 660) && near(h180.bottom, 640), JSON.stringify(h180));
});

test('T3 transformBounds：旋转后头部 AABB 必须留在舞台内，允许身体超出；头部比舞台大时居中', () => {
  const stage = rect(0, 0, 1000, 800);
  const el = rect(300, 100, 400, 600);
  const b90 = transformBounds(stage, el, HEAD_BOX, null, 90);
  // 90° 头部 AABB (500,240)-(740,440)；可平移范围 x∈[-500,260], y∈[-240,360]
  assert.ok(near(b90.minX, -500) && near(b90.maxX, 260), JSON.stringify(b90));
  assert.ok(near(b90.minY, -240) && near(b90.maxY, 360));
  // 期望按百分比算出的位移超界时被夹到最大，旋转后头部右下正好贴舞台右下
  const r = resolveTransformPixels({
    stageRect: stage, elementRect: el, headBox: HEAD_BOX, intrinsic: null,
    transform: { x: 100, y: 100, rotation: 90 }, displayedContentSize: { width: 400, height: 600 },
  });
  // x=100% → 400px, 夹到 260；y=100% → 600px, 夹到 360
  assert.ok(near(r.x, 260) && near(r.y, 360) && r.clamped === true);
  assert.ok(near(r.headAabb.right, 1000) && near(r.headAabb.bottom, 800));
  // 身体元素可超出舞台右侧/下侧（400×600 元素右/下=1160/1100）
  const stage2 = rect(0, 0, 150, 150);
  const small = transformBounds(stage2, el, HEAD_BOX, null, 90);
  assert.equal(small.minX, small.maxX);
  assert.equal(small.minY, small.maxY);
  // 居中后头部 AABB 中心落在舞台中心
  const rc = resolveTransformPixels({
    stageRect: stage2, elementRect: el, headBox: HEAD_BOX, intrinsic: null,
    transform: { x: 0, y: 0, rotation: 90 }, displayedContentSize: { width: 400, height: 600 },
  });
  assert.ok(near((rc.headAabb.left + rc.headAabb.right) / 2, 75));
  assert.ok(near((rc.headAabb.top + rc.headAabb.bottom) / 2, 75));
});

/** 带 layout 指标和对象位置度量的假元素（供带旋转的 page-drag 测试）。 */
function makeLayoutElement({ left, top, width, height }) {
  const listeners = new Map();
  const el = {
    width, height,
    offsetLeft: left, offsetTop: top, offsetWidth: width, offsetHeight: height,
    style: { transform: '' },
    getBoundingClientRect() { return rect(left, top, width, height); }, // 仅用于 container/layout 场景，不解析 transform
    setPointerCapture() {}, releasePointerCapture() {},
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, []); listeners.get(type).push(fn); },
    removeEventListener() {},
    dispatch(type, ev) { for (const fn of [...(listeners.get(type) || [])]) fn(ev); },
  };
  return el;
}
const stage = { box: rect(0, 0, 1000, 800), getBoundingClientRect() { return this.box; } };
const headInside = (head, box) => head.left >= box.left - 1e-6 && head.top >= box.top - 1e-6 && head.right <= box.right + 1e-6 && head.bottom <= box.bottom + 1e-6;

test('T4 page-drag 支持外部整体旋转/平移：旋转后头部 AABB 始终在舞台内，身体可超出；拖动/复位仍受约束', () => {
  const el = makeLayoutElement({ left: 300, top: 100, width: 400, height: 600 });
  const win = { addEventListener() {}, removeEventListener() {} };
  let ext = { x: 0, y: 0, rotation: 90 };
  const drag = createPageDrag({ element: el, container: stage, win, headBox: HEAD_BOX, getTransform: () => ext });
  drag.reclamp();
  assert.equal(el.style.transform, 'translate(0px, 0px) rotate(90deg)');
  // 外部大幅平移超界：总平移被夹到 x=260,y=360（头部右下贴舞台边）
  ext = { x: 500, y: 500, rotation: 90 };
  drag.reclamp();
  assert.equal(el.style.transform, 'translate(260px, 360px) rotate(90deg)');
  let h = drag.headRect();
  assert.ok(headInside(h, rect(0, 0, 1000, 800)), JSON.stringify(h));
  assert.ok(near(h.right, 1000) && near(h.bottom, 800));
  // 角色元素整体（旋转后的外接）可超出舞台：身体允许被裁切
  assert.equal(drag.state().x, 260 - 500);
  assert.equal(drag.state().y, 360 - 500);
  // 指针继续向右下猛拖也不能让头部超过舞台
  el.dispatch('pointerdown', { button: 0, pointerId: 1, clientX: 0, clientY: 0 });
  el.dispatch('pointermove', { pointerId: 1, clientX: 9999, clientY: 9999 });
  h = drag.headRect();
  assert.ok(headInside(h, rect(0, 0, 1000, 800)));
  assert.ok(near(h.right, 1000) && near(h.bottom, 800));
  el.dispatch('pointerup', { pointerId: 1 });
  // 复位：外部变换仍在，头部仍留在舞台内
  drag.reset();
  h = drag.headRect();
  assert.ok(headInside(h, rect(0, 0, 1000, 800)), JSON.stringify(h));
  // 撤销外部变换后：之前为满足头部约束被压到 -240,-140 的位移仍合法；再复位回 (0,0)
  ext = { x: 0, y: 0, rotation: 0 };
  drag.reclamp();
  assert.equal(el.style.transform, 'translate(-240px, -140px)');
  h = drag.headRect();
  assert.ok(headInside(h, rect(0, 0, 1000, 800)));
  drag.reset();
  assert.equal(el.style.transform, 'translate(0px, 0px)');
});

test('T5 控制器 setTransform / nudgeTransform / resetTransform / reset 与状态回执', () => {
  const api = createWhaleLive2d();
  assert.deepEqual(api.getState().transform, { x: 0, y: 0, rotation: 0 });
  let s = api.setTransform({ x: 10, rotation: 45 });
  assert.deepEqual(s.transform, { x: 10, y: 0, rotation: 45 });
  s = api.nudgeTransform({ dx: 5, dy: -5, drotation: 15 });
  assert.deepEqual(s.transform, { x: 15, y: -5, rotation: 60 });
  // 越界夹取
  s = api.setTransform({ x: 999, y: -999, rotation: 999 });
  assert.deepEqual(s.transform, { x: 100, y: -100, rotation: 360 });
  // 通过 invoke 统一入口
  s = api.invoke('setTransform', { x: 20, y: 30, rotation: -90 });
  assert.deepEqual(s.transform, { x: 20, y: 30, rotation: -90 });
  assert.ok(s.feature && s.feature.id === 'WHALE-LIVE2D' && s.feature.tier === 'optional');
  s = api.invoke('nudgeTransform', { dx: -5, dy: 10, drotation: 90 });
  assert.deepEqual(s.transform, { x: 15, y: 40, rotation: 0 });
  s = api.resetTransform();
  assert.deepEqual(s.transform, { x: 0, y: 0, rotation: 0 });
  // 非法字段/非数字 fail-closed
  assert.throws(() => api.setTransform({ scale: 2 }), /未知位移\/旋转字段/);
  assert.throws(() => api.setTransform({ x: 'abc' }), /不是数字/);
  assert.throws(() => api.nudgeTransform({ dz: 1 }), /未知位移\/旋转字段/);
  // reset 一并归零 transform、清序列/动作
  api.setTransform({ x: 50, rotation: 30 });
  api.playSequence({ preset: 'tumble' });
  s = api.reset();
  assert.deepEqual(s.transform, { x: 0, y: 0, rotation: 0 });
  assert.equal(s.sequence, null);
});