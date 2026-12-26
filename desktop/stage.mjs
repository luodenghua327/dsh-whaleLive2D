// 桌面几何统一用 DIP。主进程先算出目标画布和头部，再一次性提交窗口位置与尺寸。
import { FRONT_HEAD_BOX, WHOLE_BOX, headBoxFromArea, headRect } from '../demo/page-drag.mjs';
import { HEAD_AREAS } from '../runtime/head-press.mjs';
import { clamp, normalizeTransform, rotatePoint } from '../src/transform-bounds.mjs';

export const HEAD_ANCHOR = Object.freeze({
  x: (FRONT_HEAD_BOX.left + FRONT_HEAD_BOX.right) / 2,
  y: (FRONT_HEAD_BOX.top + FRONT_HEAD_BOX.bottom) / 2,
});

export function headBoxForPose(view = 'front', sequence = false) {
  if (sequence) return WHOLE_BOX;
  return view === 'front' ? FRONT_HEAD_BOX : headBoxFromArea(HEAD_AREAS[view]);
}

function rotatedBox(box, ax, ay, angle) {
  const { left, right, top, bottom } = box;
  const points = [[left, top], [right, top], [right, bottom], [left, bottom]]
    .map(([x, y]) => rotatePoint(x, y, ax, ay, angle));
  const xs = points.map(p => p.x), ys = points.map(p => p.y);
  return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
}

export function computeTransformStage(base, input, headBox = FRONT_HEAD_BOX) {
  const transform = normalizeTransform(input);
  const { width, height } = base;
  const ax = HEAD_ANCHOR.x * width, ay = HEAD_ANCHOR.y * height;
  const body = rotatedBox({ left: 0, top: 0, right: width, bottom: height }, ax, ay, transform.rotation);
  const rw = body.right - body.left, rh = body.bottom - body.top;
  const stageWidth = Math.ceil(rw - 1e-6), stageHeight = Math.ceil(rh - 1e-6);
  const canvasLeft = Math.round((stageWidth - rw) / 2 - body.left);
  const canvasTop = Math.round((stageHeight - rh) / 2 - body.top);
  const head = headRect({ left: 0, top: 0, width, height }, headBox, { width: 720, height: 1280 });
  const box = rotatedBox(head, ax, ay, transform.rotation);
  return {
    baseWidth: width, baseHeight: height, stageWidth, stageHeight, canvasLeft, canvasTop, transform,
    desiredX: Math.round(base.x + transform.x * width / 100 - canvasLeft),
    desiredY: Math.round(base.y + transform.y * height / 100 - canvasTop),
    head: {
      left: canvasLeft + box.left, right: canvasLeft + box.right,
      top: canvasTop + box.top, bottom: canvasTop + box.bottom,
    },
  };
}

export function clampWithHead(x, y, head, workArea, dx = 0, dy = 0) {
  const minX = workArea.x - dx - head.left;
  const maxX = workArea.x + workArea.width - dx - head.right;
  const minY = workArea.y - dy - head.top;
  const maxY = workArea.y + workArea.height - dy - head.bottom;
  return {
    x: Math.round(clamp(x, Math.ceil(minX), Math.floor(maxX))),
    y: Math.round(clamp(y, Math.ceil(minY), Math.floor(maxY))),
  };
}

// Windows 对负数半像素向远离 0 的方向取整。原生窗口和 ImageView 分别取整，
// 直接用两者 DIP 坐标相减会出现 1 个物理像素的跳动。选择两帧都能对齐的缓冲区原点。
function bufferAxis(a, b, origin, scale) {
  const px = n => Math.sign(n) * Math.round(Math.abs(n) * scale);
  const start = Math.min(a, b);
  let best;
  // 常见 125% / 150% / 175% 缩放每 4 DIP 重复，兼顾自定义缩放。
  for (let i = 0; i < 16; i++) {
    const at = start - i;
    const offset = n => px(n - origin) - px(at - origin);
    const first = Math.round(offset(a) / scale);
    const last = Math.round(offset(b) / scale);
    const error = Math.abs(px(first) - offset(a)) + Math.abs(px(last) - offset(b));
    if (!best || error < best.error) best = { at, first, last, error };
    if (!error) break;
  }
  return best;
}

export function bufferLayout(before, after, { bounds, scaleFactor }) {
  const x = bufferAxis(before.x, after.x, bounds.x, scaleFactor);
  const y = bufferAxis(before.y, after.y, bounds.y, scaleFactor);
  return {
    bounds: {
      x: x.at, y: y.at,
      width: Math.max(x.first + before.width, x.last + after.width),
      height: Math.max(y.first + before.height, y.last + after.height),
    },
    before: { ...before, x: x.first, y: y.first },
    after: { ...after, x: x.last, y: y.last },
  };
}
