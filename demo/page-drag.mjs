// demo/page-drag.mjs —— 网页容器内角色拖动移动 + 头部边界约束（零依赖；纯几何函数 + 指针绑定，Node 可单测）
// 支持外部整体变换（getTransform 返回 {x,y,rotation}，x/y 为像素附加位移，rotation 为顺时针角度）：
// 整体位移/旋转后仍按旋转后的头部外接框 AABB 夹取——头部完整留在容器内，身体/裙子/尾巴可被裁切。
import { transformBounds as rotatedTransformBounds, rotatedHeadAabb } from '../src/transform-bounds.mjs';
import { presetPadding } from '../src/pose-sequence.mjs';
import { FOOT_CENTER, fitLandingSwing, landingOffset } from '../runtime/grip.mjs';
//
// 口径（2026-12-25 用户补充 + 复核修订）：本轮只做「网页容器 / 浏览器页面内角色可自由移动」，
// 不实现桌面悬浮窗；拖动以「头部外接框」为约束边界——头部四边全程留在容器（#stage）内可见，
// 身体 / 裙子 / 尾巴等可以正常被容器裁切；容器尺寸变化后自动重新夹取；复位回容器中央；
// 头部外接框大于容器时居中摆放（无法完整放入时的确定回退）。
//
// 用法（demo/index.html）：
//   import { createPageDrag, FRONT_HEAD_BOX } from './page-drag.mjs';
//   const drag = createPageDrag({ element: canvas, container: stage, headBox: FRONT_HEAD_BOX });
//   // 复位按钮：drag.reset();  // 页面卸载：drag.dispose();

/** 正面木偶模型坐标尺寸（runtime/model.json 的 1152×2048 画布）。 */
export const MODEL_SIZE = Object.freeze({ width: 1152, height: 2048 });
/** 不裁剪时的回退框：整个角色元素（旧行为，供未提供头部框的调用方使用）。 */
export const WHOLE_BOX = Object.freeze({ left: 0, top: 0, right: 1, bottom: 1 });
/** 头部外接框相对模型四周额外预留的余量（模型像素），覆盖呼吸 / 摆动 / 轻转头的位移。 */
export const HEAD_PAD = 24;
// 六个预设播放时，取整段头部活动范围，避免在屏幕边缘逐帧挪窗。
// 模型坐标，按各姿态上半身的透明轮廓、位移和角度测量，包含点按回弹并向外留余量。
const PRESET_HEAD_BOUNDS = {
  pirouette: [24, 280, 1136, 1248],
  hop: [-192, 64, 1344, 1264],
  hello: [-120, -72, 1376, 1184],
  flash: [-40, 248, 1200, 1392],
  tumble: [-200, 264, 1360, 1344],
  drift: [-192, 272, 1344, 1392],
};
export function presetHeadBox(id) {
  if (!Object.hasOwn(PRESET_HEAD_BOUNDS, id)) return WHOLE_BOX;
  const [left, top, right, bottom] = PRESET_HEAD_BOUNDS[id];
  const { width, height } = MODEL_SIZE;
  const { x, y } = presetPadding(width, height);
  return {
    left: (left + x) / (width + 2 * x), right: (right + x) / (width + 2 * x),
    top: (top + y) / (height + 2 * y), bottom: (bottom + y) / (height + 2 * y),
  };
}
// 正面分层木偶头部外接框（模型坐标）：呆毛 / 后发 / 脸 / 刘海 / 鲸鱼耳鳍的透明通道并集
// 为 (139,400)-(966,1057)，四周各留 HEAD_PAD 余量后归一化到 0..1（相对画布内容区）。
export const FRONT_HEAD_BOX = Object.freeze({
  left: (139 - HEAD_PAD) / MODEL_SIZE.width,
  top: (400 - HEAD_PAD) / MODEL_SIZE.height,
  right: (966 + HEAD_PAD) / MODEL_SIZE.width,
  bottom: (1057 + HEAD_PAD) / MODEL_SIZE.height,
});

/** 数值夹取。 */
export function clamp(v, min, max) {
  if (min > max) return (min + max) / 2;
  return Math.min(max, Math.max(min, v));
}

/** 把归一化头部框规整为 0..1 的 {left,top,right,bottom}。 */
function normalizeBox(box) {
  const b = box || WHOLE_BOX;
  const num = (v, d) => (Number.isFinite(Number(v)) ? Math.min(1, Math.max(0, Number(v))) : d);
  const left = num(b.left, 0), top = num(b.top, 0), right = num(b.right, 1), bottom = num(b.bottom, 1);
  return right >= left && bottom >= top ? { left, top, right, bottom } : WHOLE_BOX;
}

/** 由 head-press 的命中区域 [cx,cy,rx,ry,chin]（模型坐标）估算其它视角的归一化头部外接框。 */
export function headBoxFromArea(area, { pad = HEAD_PAD, width = MODEL_SIZE.width, height = MODEL_SIZE.height } = {}) {
  if (!Array.isArray(area) || area.length < 5) return WHOLE_BOX;
  const [cx, cy, rx, ry, chin] = area;
  const left = Math.max(0, cx - rx - pad), right = Math.min(width, cx + rx + pad);
  const top = Math.max(0, cy - ry - pad), bottom = Math.min(height, chin + pad);
  if (!(right > left && bottom > top)) return WHOLE_BOX;
  return { left: left / width, top: top / height, right: right / width, bottom: bottom / height };
}

/**
 * canvas 元素框内实际绘制内容区（canvas 默认 object-fit: contain）。
 * 元素宽高比与位图固有宽高比一致时就是元素框本身；不一致时扣除居中留白。
 */
export function contentRect(elementRect, intrinsic) {
  const iw = Number(intrinsic?.width), ih = Number(intrinsic?.height);
  if (!(iw > 0 && ih > 0 && elementRect.width > 0 && elementRect.height > 0)) return elementRect;
  const scale = Math.min(elementRect.width / iw, elementRect.height / ih);
  const w = iw * scale, h = ih * scale;
  const left = elementRect.left + (elementRect.width - w) / 2;
  const top = elementRect.top + (elementRect.height - h) / 2;
  return { left, top, right: left + w, bottom: top + h, width: w, height: h };
}

/**
 * 计算头部外接框在视口中的矩形。
 * @param {object} elementRect 角色元素的当前视口矩形（含现有 translate）
 * @param {{left:number,top:number,right:number,bottom:number}} headBox 头部框（相对画布内容区的归一化坐标）
 * @param {{width:number,height:number}} [intrinsic] 位图固有尺寸（用于 object-fit: contain 扣留白；可省略）
 */
export function headRect(elementRect, headBox = WHOLE_BOX, intrinsic = null) {
  const c = contentRect(elementRect, intrinsic);
  const b = normalizeBox(headBox);
  const left = c.left + b.left * c.width;
  const right = c.left + b.right * c.width;
  const top = c.top + b.top * c.height;
  const bottom = c.top + b.bottom * c.height;
  return { left, top, right, bottom, width: right - left, height: bottom - top };
}

/**
 * 由容器与「约束矩形」（头部外接框）的屏幕矩形，计算当前位置 (x, y) 下允许的 translate 范围。
 * 角色采用 CSS transform: translate(x px, y px)，初始 (0, 0) 为布局居中位置。
 * 约束矩形四边都落在容器内即满足边界；角色其余部分允许超出容器被裁切。
 * @param {{left:number,top:number,right:number,bottom:number,width:number,height:number}} stageRect 容器视口矩形
 * @param {{left:number,top:number,right:number,bottom:number,width:number,height:number}} constraintRect 约束矩形当前视口矩形（含现有 translate）
 * @param {{x:number,y:number}} current 当前 translate
 * @returns {{minX:number,maxX:number,minY:number,maxY:number}}
 */
export function computeBounds(stageRect, constraintRect, current = { x: 0, y: 0 }) {
  const baseLeft = constraintRect.left - current.x;
  const baseTop = constraintRect.top - current.y;
  let minX = stageRect.left - baseLeft;
  let maxX = stageRect.right - baseLeft - constraintRect.width;
  let minY = stageRect.top - baseTop;
  let maxY = stageRect.bottom - baseTop - constraintRect.height;
  // 约束框（头部）比容器还大：无法完整放入时把头部居中摆放，避免在两侧之间来回跳。
  if (minX > maxX) minX = maxX = (minX + maxX) / 2;
  if (minY > maxY) minY = maxY = (minY + maxY) / 2;
  return { minX, maxX, minY, maxY };
}

/**
 * 把期望 translate 夹取到边界内；返回夹取后的坐标与是否发生边界夹取。
 * @param {{x:number,y:number}} desired 期望 translate（相对布局原位）
 * @param {{minX:number,maxX:number,minY:number,maxY:number}} bounds
 */
export function clampPosition(desired, bounds) {
  const x = clamp(Number(desired?.x) || 0, bounds.minX, bounds.maxX);
  const y = clamp(Number(desired?.y) || 0, bounds.minY, bounds.maxY);
  const cx = Math.abs(x - desired.x) > 1e-6;
  const cy = Math.abs(y - desired.y) > 1e-6;
  return { x, y, clamped: cx || cy, clampedX: cx, clampedY: cy };
}

/** 让约束框（头部外接框）处于容器内的完整纯函数：期望位移 → 夹取结果。 */
export function constrainMove(stageRect, constraintRect, current, desired) {
  const bounds = computeBounds(stageRect, constraintRect, current);
  return { ...clampPosition(desired, bounds), bounds };
}

function rectOf(el) {
  const r = el.getBoundingClientRect();
  return {
    left: r.left, top: r.top, right: r.right, bottom: r.bottom,
    width: r.width ?? (r.right - r.left), height: r.height ?? (r.bottom - r.top),
  };
}

/**
 * 绑定指针拖动。不阻止 pointerdown 默认行为，头部轻点（HeadPress）仍可工作；
 * 移动超过 threshold 像素才视为拖动。支持鼠标 / 触屏 / 触控笔（Pointer Events）。
 * @param {object} opts
 * @param {HTMLElement} opts.element 角色元素（canvas）
 * @param {HTMLElement} opts.container 容器（#stage）
 * @param {{left:number,top:number,right:number,bottom:number}} [opts.headBox] 头部外接框（相对画布内容区归一化 0..1）；缺省为整个元素
 * @param {()=>{left:number,top:number,right:number,bottom:number}} [opts.getHeadBox] 动态返回当前头部框（如按视角/动作切换）；优先于 headBox
 * @param {number} [opts.threshold=4] 拖动阈值（px）
 * @param {object} [opts.win=globalThis] 监听 resize 的窗口对象（无 addEventListener 时跳过）
 * @param {(state:object)=>void} [opts.onMove]
 * @param {(state:object)=>void} [opts.onEnd]
 * @param {(grip?:object)=>{x?:number,y?:number,rotation?:number}} [opts.getTransform] 外部整体变换，允许试算回摆姿态
 */
export function createPageDrag({ element, container, headBox = WHOLE_BOX, getHeadBox, getTransform, threshold = 4, win = globalThis, onMove, onEnd } = {}) {
  if (!element || !container) throw new Error('createPageDrag: element 与 container 必填');
  const state = { x: 0, y: 0, dragging: false, moved: false, pointerId: null, clamped: false };

  function externalNow(grip) {
    const t = typeof getTransform === 'function' ? getTransform(grip) : null;
    return { x: Number(t?.x) || 0, y: Number(t?.y) || 0, rotation: Number(t?.rotation) || 0 };
  }

  function hasExternal(ext = externalNow()) {
    return ext.rotation !== 0 || ext.x !== 0 || ext.y !== 0;
  }

  function apply(x, y) {
    state.x = x;
    state.y = y;
    const ext = externalNow();
    const tx = x + ext.x, ty = y + ext.y;
    if (!element.style) return;
    if (ext.rotation) element.style.transform = `translate(${tx}px, ${ty}px) rotate(${ext.rotation}deg)`;
    else if (ext.x || ext.y) element.style.transform = `translate(${tx}px, ${ty}px)`;
    else element.style.transform = `translate(${x}px, ${y}px)`;
  }

  function boxNow() {
    return typeof getHeadBox === 'function' ? getHeadBox() : headBox;
  }

  function intrinsicNow() {
    const w = Number(element.width), h = Number(element.height);
    return w > 0 && h > 0 ? { width: w, height: h } : null;
  }

  function hasLayoutMetrics() {
    const w = Number(element.offsetWidth), h = Number(element.offsetHeight);
    return w > 0 && h > 0 && Number.isFinite(element.offsetLeft) && Number.isFinite(element.offsetTop);
  }

  function shiftRect(r, tx, ty) {
    return { left: r.left + tx, top: r.top + ty, right: r.right + tx, bottom: r.bottom + ty, width: r.width, height: r.height };
  }

  /** 未变换布局矩形（旋转中心/内容区基准）；优先用 layout 指标（不受现有 CSS transform 影响），退化时由当前 rect 反推平移。 */
  function layoutRectNow(ext = externalNow()) {
    if (hasLayoutMetrics()) {
      const c = rectOf(container);
      const w = Number(element.offsetWidth), h = Number(element.offsetHeight);
      const left = c.left + element.offsetLeft, top = c.top + element.offsetTop;
      return { left, top, right: left + w, bottom: top + h, width: w, height: h };
    }
    const r = rectOf(element);
    const tx = state.x + ext.x, ty = state.y + ext.y;
    return { left: r.left - tx, top: r.top - ty, right: r.right - tx, bottom: r.bottom - ty, width: r.width, height: r.height };
  }

  /** 当前视口下的头部外接框矩形（含现有 translate；有旋转时为旋转后的 AABB）。
   *  有 layout 指标时一律从未变换布局框 + 当前变换计算，避免外部旋转/复位后 getBoundingClientRect 仍带旧 transform 导致约束失真。 */
  function headRectNow() {
    const ext = externalNow();
    const box = boxNow();
    const intrinsic = intrinsicNow();
    const tx = state.x + ext.x, ty = state.y + ext.y;
    if (hasLayoutMetrics()) {
      return shiftRect(rotatedHeadAabb(layoutRectNow(ext), box, intrinsic, ext.rotation), tx, ty);
    }
    if (!hasExternal(ext)) return headRect(rectOf(element), box, intrinsic);
    const aabb = rotatedHeadAabb(layoutRectNow(ext), box, intrinsic, ext.rotation);
    return shiftRect(aabb, tx, ty);
  }

  function boundsNow(grip) {
    const ext = externalNow(grip);
    if (hasLayoutMetrics()) {
      const b = rotatedTransformBounds(rectOf(container), layoutRectNow(ext), boxNow(), intrinsicNow(), ext.rotation);
      // 结果约束的是总平移（state + ext），换算回拖动位移 state 的允许范围。
      return { minX: b.minX - ext.x, maxX: b.maxX - ext.x, minY: b.minY - ext.y, maxY: b.maxY - ext.y };
    }
    if (!hasExternal(ext)) return computeBounds(rectOf(container), headRectNow(), state);
    const b = rotatedTransformBounds(rectOf(container), layoutRectNow(ext), boxNow(), intrinsicNow(), ext.rotation);
    return { minX: b.minX - ext.x, maxX: b.maxX - ext.x, minY: b.minY - ext.y, maxY: b.maxY - ext.y };
  }

  function snapshot() {
    return { x: state.x, y: state.y, dragging: state.dragging, moved: state.moved, clamped: state.clamped };
  }

  function setPosition({ x, y }) {
    const res = clampPosition({ x, y }, boundsNow());
    state.clamped = res.clamped;
    // 始终重写一次样式：初始/外部旋转或平移刚接入、或位置被夹取时，都要把当前总变换同步到元素。
    apply(res.x, res.y);
    return snapshot();
  }

  /** 容器尺寸变化 / 视角或布局变化后，把当前位置按当前头部外接框重新夹进边界。 */
  function reclamp() {
    return setPosition(state);
  }

  // 网页、离线预览共用。释放时计算鞋底余量，回摆结束只把落点加进拖动坐标一次。
  function bindGrip(puppet, floor = () => rectOf(container).bottom) {
    const modelRect = () => contentRect(layoutRectNow(),MODEL_SIZE);
    puppet.gripFloor = () => {
      const r = modelRect();
      const y = puppet.controller.state.transform?.y || 0;
      return floor()-r.top-state.y-r.height*(FOOT_CENTER[1]/MODEL_SIZE.height+y/100)-8;
    };
    puppet.onGripFrame = (frame,landing) => {
      fitLandingSwing(frame, candidate => !clampPosition(state,boundsNow(candidate)).clamped);
      if (!landing) return reclamp();
      const rotation = puppet.controller.state.transform?.rotation || 0;
      const {x,y} = landingOffset(landing,modelRect().width,rotation);
      return setPosition({x:state.x+x,y:state.y+y});
    };
  }

  let start = null;
  function onPointerDown(ev) {
    if (ev.button !== undefined && ev.button !== 0) return;
    if (ev.isPrimary === false) return;
    start = { pointerId: ev.pointerId ?? null, clientX: ev.clientX, clientY: ev.clientY, x: state.x, y: state.y };
    state.dragging = true;
    state.moved = false;
    state.pointerId = start.pointerId;
    state.clamped = false;
    try { element.setPointerCapture?.(start.pointerId); } catch { /* ignore */ }
  }

  function onPointerMove(ev) {
    if (!state.dragging || !start) return;
    if (start.pointerId !== null && ev.pointerId !== undefined && ev.pointerId !== start.pointerId) return;
    const dx = ev.clientX - start.clientX;
    const dy = ev.clientY - start.clientY;
    if (!state.moved && Math.hypot(dx, dy) <= threshold) return;
    state.moved = true;
    const res = constrainMove(rectOf(container), headRectNow(), state, { x: start.x + dx, y: start.y + dy });
    state.clamped = res.clamped;
    apply(res.x, res.y);
    onMove?.(snapshot());
  }

  function finish(ev) {
    if (!state.dragging || !start) return;
    if (start.pointerId !== null && ev?.pointerId !== undefined && ev.pointerId !== start.pointerId) return;
    state.dragging = false;
    try { element.releasePointerCapture?.(start.pointerId); } catch { /* ignore */ }
    start = null;
    onEnd?.(snapshot());
  }

  function reset() {
    state.moved = false;
    apply(0, 0);
    // 布局居中后再按当前头部约束夹一次：通常 (0,0) 已在界内；头部外接框大于容器时会把头部居中。
    const res = clampPosition({ x: 0, y: 0 }, boundsNow());
    state.clamped = res.clamped;
    if (res.x !== 0 || res.y !== 0) apply(res.x, res.y);
    return snapshot();
  }

  element.addEventListener('pointerdown', onPointerDown);
  element.addEventListener('pointermove', onPointerMove);
  element.addEventListener('pointerup', finish);
  element.addEventListener('pointercancel', finish);
  element.addEventListener('lostpointercapture', finish);
  win?.addEventListener?.('blur', finish);
  if (win && typeof win.addEventListener === 'function') win.addEventListener('resize', reclamp);

  return {
    state: snapshot,
    headRect: headRectNow,
    bounds: boundsNow,
    bindGrip,
    reset,
    setPosition,
    reclamp,
    dispose() {
      element.removeEventListener('pointerdown', onPointerDown);
      element.removeEventListener('pointermove', onPointerMove);
      element.removeEventListener('pointerup', finish);
      element.removeEventListener('pointercancel', finish);
      element.removeEventListener('lostpointercapture', finish);
      win?.removeEventListener?.('blur', finish);
      if (win && typeof win.removeEventListener === 'function') win.removeEventListener('resize', reclamp);
    },
  };
}
