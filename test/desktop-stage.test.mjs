import test from 'node:test';
import assert from 'node:assert/strict';
import { HEAD_ANCHOR, computeTransformStage, headBoxForPose, clampWithHead, bufferLayout } from '../desktop/stage.mjs';
import { WHOLE_BOX, FRONT_HEAD_BOX } from '../demo/page-drag.mjs';

const base = { x: 311, y: 256, width: 360, height: 640 };
const normal = { x: 0, y: 0, rotation: 0 };

test('桌面舞台按头部锚点一次得出目标位置、画布偏移和完整窗口尺寸', () => {
  assert.equal(HEAD_ANCHOR.x, 552.5 / 1152);
  assert.equal(HEAD_ANCHOR.y, 728.5 / 2048);
  for (const [rotation, width, height] of [[0,360,640], [90,640,360], [135,708,708], [-90,640,360], [-135,708,708], [360,360,640]]) {
    const d = computeTransformStage(base, { rotation });
    assert.deepEqual([d.stageWidth, d.stageHeight], [width, height]);
    assert.equal(d.desiredX + d.canvasLeft, base.x);
    assert.equal(d.desiredY + d.canvasTop, base.y);
  }
  const d = computeTransformStage(base, { rotation: 90, x: 35, y: 25 });
  assert.deepEqual([d.canvasLeft, d.canvasTop, d.desiredX, d.desiredY], [240, -55, base.x + 126 - 240, base.y + 160 + 55]);
  assert.deepEqual(computeTransformStage(base, normal).transform, normal);
});

test('新角度的头框在移窗之前夹取，负坐标显示器、贴边和三档尺寸都不依赖旧矩形', () => {
  for (const width of [280, 360, 450]) {
    const height = Math.round(width * 16 / 9);
    for (const rotation of [-360, -135, -90, -19.5, 0, 45, 90, 135, 179, 270]) {
      for (const box of [headBoxForPose(), headBoxForPose('turn_back'), headBoxForPose('front', true)]) {
        const area = { x: -1920, y: -180, width: 1920, height: 1080 };
        const dest = computeTransformStage({ x: -width, y: 730, width, height }, { x: 100, y: 100, rotation }, box);
        const h = dest.head;
        const p = clampWithHead(dest.desiredX, dest.desiredY, h, area);
        assert.ok(h.left >= -0.501 && h.top >= -0.501);
        assert.ok(h.right <= dest.stageWidth + 0.501 && h.bottom <= dest.stageHeight + 0.501);
        assert.ok(p.x + h.left >= area.x && p.y + h.top >= area.y);
        assert.ok(p.x + h.right <= 0 && p.y + h.bottom <= 900);
      }
    }
  }
  assert.deepEqual(headBoxForPose('front', true), WHOLE_BOX);
  assert.deepEqual(headBoxForPose('missing'), WHOLE_BOX);
  assert.equal(headBoxForPose('front'), FRONT_HEAD_BOX);
  assert.deepEqual(clampWithHead(0, 0, { left: 0, top: 0, right: 300, bottom: 500 },
    { x: 10, y: 20, width: 200, height: 300 }), { x: -40, y: -80 });
});

test('同一缓冲区能容纳前后两帧，125% 下跨过负半像素也与真实窗口对齐', () => {
  for (const [a, b] of [
    [base, { x: -250, y: -239, width: 708, height: 708 }],
    [{ x: 246, y: 203, width: 280, height: 498 }, { x: -194, y: -186, width: 551, height: 551 }],
    [{ x: -194, y: -186, width: 551, height: 551 }, { x: -221, y: -27, width: 498, height: 280 }],
  ]) {
    for (const scaleFactor of [1, 1.25, 1.5, 1.75, 2]) {
      const result = bufferLayout(a, b, { scaleFactor, bounds: { x: 0, y: 0 } });
      const px = n => Math.sign(n) * Math.round(Math.abs(n) * scaleFactor);
      for (const [source, view] of [[a, result.before], [b, result.after]]) {
        assert.ok(view.x >= 0 && view.y >= 0);
        assert.ok(view.x + view.width <= result.bounds.width && view.y + view.height <= result.bounds.height);
        assert.deepEqual([view.width, view.height], [source.width, source.height]);
        for (const k of ['x', 'y']) {
          const error = px(result.bounds[k]) + px(view[k]) - px(source[k]);
          if (scaleFactor === 1.25) assert.equal(error, 0);
          assert.ok(Math.abs(error) <= 1);
        }
      }
    }
  }
});
