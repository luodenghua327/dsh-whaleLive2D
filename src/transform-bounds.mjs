// transform-bounds.mjs —— 整体图像实时位移/旋转的边界几何（零依赖，纯函数，浏览器/Node 共用）
// 约定：
// - transform = { x, y, rotation }：x/y 为画布宽高百分比（与姿态序列一致，正右/正下），
//   rotation 为顺时针角度（deg，CSS rotate 同向）。
// - CSS 施加方式：transform: translate(tx, ty) rotate(rotation)，transform-origin: 50% 50%。
// - 约束：旋转后「头部外接框的轴对齐包围盒」必须完整落在渲染范围（舞台/窗口）内；
//   身体、裙摆、尾巴允许超出渲染范围被裁切。头部比渲染范围还大时把头部居中。

export const TRANSFORM_SPEC = Object.freeze({
  x: { min: -100, max: 100, desc: '整体图像左右位移（画布宽度百分比，右为正）' },
  y: { min: -100, max: 100, desc: '整体图像上下位移（画布高度百分比，下为正）' },
  rotation: { min: -360, max: 360, desc: '整体图像顺时针旋转角度（度）' },
});

export const ZERO_TRANSFORM = Object.freeze({ x: 0, y: 0, rotation: 0 });

export function clamp(v, min, max) {
  if (min > max) return (min + max) / 2;
  return Math.min(max, Math.max(min, v));
}

function num(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

/** 把任意输入规整/夹取为合法 transform。 */
export function normalizeTransform(t = {}) {
  const src = t && typeof t === 'object' ? t : {};
  return {
    x: clamp(num(src.x, 0), TRANSFORM_SPEC.x.min, TRANSFORM_SPEC.x.max),
    y: clamp(num(src.y, 0), TRANSFORM_SPEC.y.min, TRANSFORM_SPEC.y.max),
    rotation: clamp(num(src.rotation, 0), TRANSFORM_SPEC.rotation.min, TRANSFORM_SPEC.rotation.max),
  };
}

/** 画布元素框内实际绘制内容区（object-fit: contain 扣留白），与 demo/page-drag.mjs 同口径。 */
export function contentRect(elementRect, intrinsic) {
  const iw = Number(intrinsic?.width), ih = Number(intrinsic?.height);
  if (!(iw > 0 && ih > 0 && elementRect.width > 0 && elementRect.height > 0)) return elementRect;
  const scale = Math.min(elementRect.width / iw, elementRect.height / ih);
  const w = iw * scale, h = ih * scale;
  const left = elementRect.left + (elementRect.width - w) / 2;
  const top = elementRect.top + (elementRect.height - h) / 2;
  return { left, top, right: left + w, bottom: top + h, width: w, height: h };
}

function normalizeBox(box) {
  const b = box && typeof box === 'object' ? box : { left: 0, top: 0, right: 1, bottom: 1 };
  const f = (v, d) => (Number.isFinite(Number(v)) ? Math.min(1, Math.max(0, Number(v))) : d);
  const left = f(b.left, 0), top = f(b.top, 0), right = f(b.right, 1), bottom = f(b.bottom, 1);
  return right >= left && bottom >= top ? { left, top, right, bottom } : { left: 0, top: 0, right: 1, bottom: 1 };
}

/** 屏幕坐标（y 向下）中绕 (cx, cy) 顺时针旋转 deg 度。 */
export function rotatePoint(x, y, cx, cy, deg) {
  const rad = (Number(deg) || 0) * Math.PI / 180;
  const cos = Math.cos(rad), sin = Math.sin(rad);
  const dx = x - cx, dy = y - cy;
  return { x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos };
}

/**
 * 元素未旋转布局矩形 elementRect 内，头部外接框绕元素中心旋转 rotationDeg 后的轴对齐包围盒（AABB）。
 * 这是不额外平移时的头部 AABB；整体平移 (tx,ty) 时该盒整体平移。
 */
export function rotatedHeadAabb(elementRect, headBox, intrinsic, rotationDeg = 0) {
  const c = contentRect(elementRect, intrinsic);
  const b = normalizeBox(headBox);
  const l = c.left + b.left * c.width;
  const r = c.left + b.right * c.width;
  const t = c.top + b.top * c.height;
  const bt = c.top + b.bottom * c.height;
  const rot = Number(rotationDeg) || 0;
  if (!rot) return { left: l, top: t, right: r, bottom: bt, width: r - l, height: bt - t };
  const cx = elementRect.left + elementRect.width / 2;
  const cy = elementRect.top + elementRect.height / 2;
  const pts = [
    rotatePoint(l, t, cx, cy, rot),
    rotatePoint(r, t, cx, cy, rot),
    rotatePoint(r, bt, cx, cy, rot),
    rotatePoint(l, bt, cx, cy, rot),
  ];
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys);
  return { left, top, right, bottom, width: right - left, height: bottom - top };
}

/**
 * 给定旋转角，计算整体平移 (tx, ty) 的允许范围：旋转后的头部 AABB 必须落在 stageRect 内。
 * 返回 minX/maxX/minY/maxY（px，作用在 translate 上；与 rotate 组合时等价于整体平移）。
 * 头部 AABB 大于 stage 时该轴居中（minX=maxX）。
 */
export function transformBounds(stageRect, elementRect, headBox, intrinsic, rotationDeg = 0) {
  const aabb = rotatedHeadAabb(elementRect, headBox, intrinsic, rotationDeg);
  let minX = stageRect.left - aabb.left;
  let maxX = stageRect.right - aabb.right;
  let minY = stageRect.top - aabb.top;
  let maxY = stageRect.bottom - aabb.bottom;
  if (minX > maxX) minX = maxX = (minX + maxX) / 2;
  if (minY > maxY) minY = maxY = (minY + maxY) / 2;
  return { minX, maxX, minY, maxY, headAabb: aabb };
}

/** 把 transform 的百分比换算为像素位移（以画布实际显示内容宽高为 100%）。 */
export function transformToPixels(transform, displayedContentSize) {
  const t = normalizeTransform(transform);
  const w = Number(displayedContentSize?.width) || 0;
  const h = Number(displayedContentSize?.height) || 0;
  return { x: t.x / 100 * w, y: t.y / 100 * h, rotation: t.rotation };
}

/** 应用旋转/平移约束后的实际像素位移与 AABB（供渲染层直接使用）。 */
export function resolveTransformPixels({ stageRect, elementRect, headBox, intrinsic, transform, displayedContentSize }) {
  const px = transformToPixels(transform, displayedContentSize);
  const bounds = transformBounds(stageRect, elementRect, headBox, intrinsic, px.rotation);
  const x = clamp(px.x, bounds.minX, bounds.maxX);
  const y = clamp(px.y, bounds.minY, bounds.maxY);
  const clamped = Math.abs(x - px.x) > 1e-6 || Math.abs(y - px.y) > 1e-6;
  const aabb = { left: bounds.headAabb.left + x, top: bounds.headAabb.top + y, right: bounds.headAabb.right + x, bottom: bounds.headAabb.bottom + y };
  return { x, y, rotation: px.rotation, clamped, bounds, headAabb: aabb };
}