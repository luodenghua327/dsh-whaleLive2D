// 桌面几何统一用 DIP。主进程先算出目标画布和头部，再一次性提交窗口位置与尺寸。
import { MODEL_SIZE, FRONT_HEAD_BOX, WHOLE_BOX, headBoxFromArea, presetHeadBox, headRect } from '../demo/page-drag.mjs';
import { HEAD_AREAS } from '../runtime/head-press.mjs';
import { BODY_CENTER, SWING_DEGREES } from '../runtime/grip.mjs';
import { presetPadding } from '../src/pose-sequence.mjs';
import { clamp, normalizeTransform, rotatePoint } from '../src/transform-bounds.mjs';

export const HEAD_ANCHOR = Object.freeze({
  x: (FRONT_HEAD_BOX.left + FRONT_HEAD_BOX.right) / 2,
  y: (FRONT_HEAD_BOX.top + FRONT_HEAD_BOX.bottom) / 2,
});

export function headBoxForPose(view = 'front', sequence = false, preset) {
  if (preset) return presetHeadBox(preset);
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

function canvasRect({ width, height }, padded) {
  const { x, y } = padded ? presetPadding(width, height) : { x: 0, y: 0 };
  return { left: -x, top: -y, right: width + x, bottom: height + y, width: width + 2 * x, height: height + 2 * y };
}

export function computeTransformStage(base, input, headBox = FRONT_HEAD_BOX, padded = false) {
  const transform = normalizeTransform(input);
  const { width, height } = base;
  const ax = HEAD_ANCHOR.x * width, ay = HEAD_ANCHOR.y * height;
  // 额外透明区域随画布一起转动。基准位置、头部旋转中心和百分比位移始终使用待机尺寸。
  const canvas = canvasRect(base, padded);
  const body = rotatedBox(canvas, ax, ay, transform.rotation);
  const rw = body.right - body.left, rh = body.bottom - body.top;
  const stageWidth = Math.ceil(rw - 1e-6), stageHeight = Math.ceil(rh - 1e-6);
  const canvasLeft = Math.round((stageWidth - rw) / 2 - body.left);
  const canvasTop = Math.round((stageHeight - rh) / 2 - body.top);
  const head = headRect(canvas, headBox, canvasRect(MODEL_SIZE, padded));
  const box = rotatedBox(head, ax, ay, transform.rotation);
  return {
    baseWidth: width, baseHeight: height, stageWidth, stageHeight, canvasLeft, canvasTop, transform, padded,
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

// 仅在揪住部位时扩一次窗。按抓点扫过整段摆角，覆盖头、尾、脚和松手后的惯性。
// 画布和原来的头部锚点一起平移，不改变基础倍率，不逐帧 resize。
export function expandGripStage(stage, grip) {
  const { baseWidth:w, baseHeight:h, transform } = stage;
  const unit = w / MODEL_SIZE.width, ax = HEAD_ANCHOR.x*w, ay = HEAD_ANCHOR.y*h;
  const px = grip.x*unit, py = grip.y*unit;
  const hair = grip.part === 'Ahoge';
  // 回弹中改抓另一部位时，起点可能已经在原始画布外。计入偏移，连同回正路径一起覆盖。
  const shift = rotatePoint((grip.dx ?? 0)*unit,(grip.dy ?? 0)*unit,0,0,transform.rotation);
  let l = 0, r = stage.stageWidth, t = 0, b = stage.stageHeight;
  // 模型范围含待机摆动及局部形变。另留抓点形变补偿、惯性和采样误差的空间。
  const pad = Math.ceil(244*unit);
  const sweep = hair && !grip.dx && !grip.dy ? SWING_DEGREES.Ahoge : SWING_DEGREES.Tail;
  for (let deg=-sweep; deg<=sweep; deg+=2) {
    for (const x of [0,1152]) for (const y of [236,1760]) {
      const pt = rotatePoint(x*unit,y*unit,px,py,deg);
      const dest = rotatePoint(pt.x,pt.y,ax,ay,transform.rotation);
      const u = dest.x + stage.canvasLeft, v = dest.y + stage.canvasTop;
      l = Math.min(l,Math.floor(u-pad+Math.min(0,shift.x)));
      r = Math.max(r,Math.ceil(u+pad+Math.max(0,shift.x)));
      t = Math.min(t,Math.floor(v-pad+Math.min(0,shift.y)));
      b = Math.max(b,Math.ceil(v+pad+Math.max(0,shift.y)));
    }
    if (!hair) {
      // 松尾后以悬挂时的重心为基准落脚。覆盖离手滑行、落脚后的反向摆角和发梢。
      const center = rotatePoint(BODY_CENTER[0]*unit,BODY_CENTER[1]*unit,px,py,deg);
      const dest = rotatePoint(center.x,center.y,ax,ay,transform.rotation);
      const u = dest.x + stage.canvasLeft + shift.x, v = dest.y + stage.canvasTop + shift.y;
      const reach = Math.ceil(1360*unit);
      l = Math.min(l,Math.floor(u-reach));
      r = Math.max(r,Math.ceil(u+reach));
      t = Math.min(t,Math.floor(v-reach));
      b = Math.max(b,Math.ceil(v+reach));
    }
  }
  const head = stage.head;
  return { ...stage, grip: true, stageWidth:r-l, stageHeight:b-t, desiredX:stage.desiredX+l, desiredY:stage.desiredY+t,
    canvasLeft:stage.canvasLeft-l, canvasTop:stage.canvasTop-t,
    head:{ left:head.left-l, right:head.right-l, top:head.top-t, bottom:head.bottom-t } };
}

export function gripLayout(stage, extra, workArea) {
  const { baseWidth:w, baseHeight:h, canvasLeft, canvasTop } = stage;
  const box = FRONT_HEAD_BOX;
  const rotation = stage.transform.rotation + extra.rotation;
  const rect = rotatedBox({left:box.left*w,right:box.right*w,top:box.top*h,bottom:box.bottom*h},
    HEAD_ANCHOR.x*w, HEAD_ANCHOR.y*h, rotation);
  const x = clamp(extra.x,workArea.x-canvasLeft-rect.left,workArea.x+workArea.width-canvasLeft-rect.right);
  const y = clamp(extra.y,workArea.y-canvasTop-rect.top,workArea.y+workArea.height-canvasTop-rect.bottom);
  return { x,y,rotation,head:{ left:rect.left+canvasLeft+x, right:rect.right+canvasLeft+x,
    top:rect.top+canvasTop+y, bottom:rect.bottom+canvasTop+y } };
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
