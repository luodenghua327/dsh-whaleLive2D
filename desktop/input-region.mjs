import { canvasPixel } from '../runtime/head-press.mjs';
import { makePose } from '../runtime/idle-pose.mjs';
import { dockAxis, dockSeam } from './window-dock.mjs';
import { GRIP_DISTANCE } from '../runtime/grip.mjs';

// 窗口隐藏后即使系统漏发了 pointerup，也不能让旧按键占住下一次点击。
export function bindDesktopPointer(puppet, bridge, input) {
  const { canvas } = puppet;
  const doc = canvas.ownerDocument;
  let press = null;
  let dragging = false;
  // 与浏览器的鼠标编号隔离。仅在桌宠自身收到 Windows 激活请求却缺失按下时使用。
  const recoveredId = 0x40000000;
  let recovered = null;
  function cancel() {
    recovered = null;
    end(null);
    if (puppet.grip.state?.held) puppet.resetGrip();
  }
  function end(e) {
    const active = press;
    if (!active || (e && e.pointerId !== active.id)) return;
    press = null;
    if (dragging) {
      dragging = false;
      canvas.classList.remove('dragging');
      bridge.dragEnd(e?.type !== 'pointerup');
    } else if (e?.type === 'pointerup' && active.button === 0 && active.head) {
      puppet.tapDockHead();
    }
    input.hold(false);
    try { canvas.releasePointerCapture(active.id); } catch {}
  }
  const primary = e => e.isPrimary !== false && (e.button === 0 || e.button === 2);
  // 捕获阶段先处理漏掉的松键，避免误清掉本次按下刚刚选中的呆毛。
  canvas.addEventListener('pointerdown', e => {
    if (puppet.dockPose?.flying || puppet.dockPose?.phase === 'hidden') {
      e.stopImmediatePropagation();
      return;
    }
    if (recovered && e.pointerId !== recoveredId && e.button === 0) {
      e.stopImmediatePropagation();
      return;
    }
    if (press && primary(e)) cancel();
  }, true);
  // 系统可能仅吞掉按下，照常发送原指针的松键。只让配对的松键结束手势。
  canvas.addEventListener('pointerup', e => {
    if (e.button === 0 && (recovered || puppet.dockPose) && e.pointerId !== press?.id) {
      e.stopImmediatePropagation();
    }
  }, true);
  canvas.addEventListener('pointerdown', e => {
    if (!primary(e) || press) return;
    press = { id:e.pointerId, button:e.button, x:e.screenX, y:e.screenY, head:puppet.dockHeadHits.has(e) };
    input.hold(true);
    try { canvas.setPointerCapture(press.id); } catch {}
  });
  canvas.addEventListener('pointermove', e => {
    if (!press || e.pointerId !== press.id) return;
    if (e.pointerType === 'mouse' && e.buttons === 0) { cancel(); return; }
    if (press.button !== 0 || dragging) return;
    const dx = e.screenX - press.x, dy = e.screenY - press.y;
    if (Math.hypot(dx, dy) <= GRIP_DISTANCE) return;
    dragging = true;
    canvas.classList.add('dragging');
    const s = puppet.grip.state;
    bridge.dragStart({ startX:press.x, startY:press.y, axis:dockAxis(press.head, dx, dy),
      ...(s?.held && s.dragged ? { part:s.part, x:s.hit.x, y:s.hit.y,
        dx:s.anchor[0]-s.hit.x, dy:s.anchor[1]-s.hit.y } : {}) });
  });
  for (const event of ['pointerup','pointercancel','lostpointercapture']) canvas.addEventListener(event, end);
  doc.defaultView.addEventListener('blur', cancel);
  doc.addEventListener('visibilitychange', () => { if (doc.hidden) cancel(); });
  bridge.onDockPointer?.((type,id,clientX,clientY,screenX,screenY) => {
    if (type === 'down') {
      if (press || !['waiting','perch'].includes(puppet.dockPose?.phase)) return;
      if (input.acceptsRecovered?.(clientX,clientY) === false) return;
      recovered = id;
    } else if (id !== recovered) return;
    const ended = type === 'up' || type === 'cancel';
    if (ended) recovered = null;
    canvas.dispatchEvent(new doc.defaultView.PointerEvent('pointer'+type, {
      clientX,clientY,screenX,screenY,pointerId:recoveredId,pointerType:'mouse',isPrimary:true,
      button:type === 'move' ? -1 : 0,buttons:ended ? 0 : 1,bubbles:true,cancelable:true,
    }));
  });
  return {
    cancel,
    stageChanged(previous, next) {
      // 调高度时连续更新裁线，揪呆毛脱离时切回普通桌宠，两种操作都要保持捕获。
      if (previous !== next && (previous === 'waiting' || next === 'waiting' ||
          previous === 'hidden' || next === 'hidden' ||
          next === 'push' || previous === 'land')) cancel();
    },
  };
}

// Windows 窗口区域使用 DIP，按不透明区逐行合并。静止时保留双脚间的透明缝隙。
export function alphaRegion(rgba, width, height, marginAt = () => 0) {
  const rects = [];
  let prev = new Map();
  for (let y = 0; y < height; y++) {
    const row = new Map();
    const alpha = 4*y*width+3;
    for (let x = 0; x < width;) {
      if (!rgba[alpha+4*x]) { x++; continue; }
      const start = x++, margin = marginAt(start,y);
      while (x < width && rgba[alpha+4*x] && marginAt(x,y) === margin) x++;
      const left = Math.max(0,start-margin), top = Math.max(0,y-margin);
      const right = Math.min(width,x+margin), bottom = Math.min(height,y+1+margin);
      const key = left*(width+1)+right;
      const rect = prev.get(key);
      if (rect) {
        const end = Math.max(rect.y + rect.height,bottom);
        rect.y = Math.min(rect.y,top);
        rect.height = end - rect.y;
        row.set(key,rect);
      } else {
        const next = { x:left, y:top, width:right-left, height:bottom-top };
        row.set(key,next);
        rects.push(next);
      }
    }
    prev = row;
  }
  return rects;
}

function reader(canvas) {
  const probe = canvas.ownerDocument.createElement('canvas');
  probe.width = probe.height = 1;
  return probe.getContext('2d', { willReadFrequently: true });
}

function outline(puppet, ctx, w, h, margin) {
  const { canvas, controller, lastDrawn } = puppet;
  if (ctx.canvas.width !== w || ctx.canvas.height !== h) {
    ctx.canvas.width = w;
    ctx.canvas.height = h;
  }
  const css = getComputedStyle(canvas), r = canvas.getBoundingClientRect();
  const m = new DOMMatrixReadOnly(css.transform === 'none' ? undefined : css.transform);
  const scale = Math.min(parseFloat(css.width) / canvas.width, parseFloat(css.height) / canvas.height);
  ctx.resetTransform();
  ctx.clearRect(0,0,w,h);
  // 包围框中心已经包含 transform-origin、平移和留白。只需再绕画布中心旋转。
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  ctx.translate(cx,cy);
  ctx.transform(m.a,m.b,m.c,m.d,0,0);
  ctx.scale(scale,scale);
  ctx.imageSmoothingQuality = 'medium';
  const x = -canvas.width / 2, y = -canvas.height / 2;
  if (margin) ctx.drawImage(canvas,x,y);
  else {
    // 静止时仅更新一次。覆盖同一 DIP 内的子像素，兼顾高 DPI 旋转后的抗锯齿边缘。
    const offset = .12 / scale;
    for (const dx of [-offset,offset]) {
      for (const dy of [-offset,offset]) ctx.drawImage(canvas,x+dx,y+dy);
    }
  }
  const front = puppet.currentView === 'front' && !controller.sequence;
  const modelScale = canvas.height / 2048, unit = modelScale * scale;
  const tail = !puppet.dockPose?.tucked && front && margin && lastDrawn?.renderer === 'mesh';
  if (tail) {
    // 尾鳍外缘的移动幅度最大。沿下一次更新前的摆动方向补轮廓，
    // 仅在命中遮罩中合并这段位移，避免向尾尖四周一律扩边。
    const tip = t => makePose(t,controller.state).point('Tail',1090,1120);
    const [u,v] = tip(lastDrawn.t), [u1,v1] = tip(lastDrawn.t + .125);
    ctx.save();
    ctx.beginPath();
    ctx.rect((960-576)*modelScale,0,200*modelScale,460*modelScale);
    ctx.clip();
    ctx.drawImage(canvas,x+(u1-u)*modelScale,y+(v1-v)*modelScale);
    ctx.restore();
  }
  // 把窗口坐标投影回角色的局部轴。脚踝以下固定，保留双脚间的细缝。
  const marginAt = (x,y) => {
    if (!front || !margin) return margin;
    const localY = m.c*(x-cx) + m.d*(y-cy);
    if (localY >= (1620-1024)*unit) return 0;
    if (tail && localY > 0 && m.a*(x-cx) + m.b*(y-cy) >= (970-576)*unit) return 0;
    return margin;
  };
  return alphaRegion(ctx.getImageData(0,0,w,h).data,w,h,marginAt);
}

// setShape 同时裁切画面和鼠标区域。快速运动期间先释放旧轮廓，
// 改用主进程传入的实际指针坐标，避免旧轮廓切掉转身、回弹或牵引中的身体。
export function createInputRegion(puppet, bridge, getLayout) {
  const { canvas, controller } = puppet;
  let probe, mask, native = bridge.nativeRegion;
  let last = -Infinity, key, mode, held = false;
  function refresh(force = false) {
    const layout = getLayout();
    if (puppet.dockPose?.flying || layout.dock === 'hidden') { key = null; return; }
    const { state, sequence } = controller;
    const moving = layout.grip || puppet.press.active || puppet.gripFrame || state.motion ||
      (sequence && sequence.start !== null);
    const route = held ? 'held' : moving || !native ? 'probe' : 'shape';
    const stamp = route === 'shape' ? [layout.revision, controller.revision, puppet.currentView].join('/') : route + layout.revision;
    const now = performance.now();
    const breath = !sequence && state.idle && state.params.breath > 0;
    const interval = state.params.tailSway > 1 ? 88 : 115;
    if (!force && stamp === key && (route !== 'shape' || !breath || now - last < interval)) return;
    // 布局回执或松开鼠标可能早于新表情的首帧，不能将旧画布记作已绘制的新状态。
    key = force && route === 'shape' ? null : stamp;
    mode = route;
    last = now;
    if (route !== 'shape') {
      bridge.inputRegion(layout.revision,route);
      return;
    }
    try {
      mask ??= reader(canvas);
      const margin = breath ? Math.ceil(layout.baseWidth * Math.max(1,state.params.tailSway) / 300) : 0;
      // 轮廓的呼吸余量也不能越过应用窗口上沿。
      const height = puppet.dockPose?.tucked ? dockSeam(layout.baseHeight, layout.dockCut) : layout.stageHeight;
      const rects = outline(puppet,mask,layout.stageWidth,height,margin);
      if (rects.length && rects.length <= 4096) {
        bridge.inputRegion(layout.revision,route,rects);
        return;
      }
    } catch { native = false; }
    mode = 'probe';
    bridge.inputRegion(layout.revision,'probe');
  }
  function hitAt(x,y) {
    if (puppet.dockPose?.tucked && y >= dockSeam(getLayout().baseHeight, getLayout().dockCut)) return false;
    let hit = false;
    try {
      const pixel = canvasPixel(canvas,x,y);
      if (pixel) {
        probe ??= reader(canvas);
        probe.clearRect(0,0,1,1);
        probe.drawImage(canvas,Math.floor(pixel[0]),Math.floor(pixel[1]),1,1,0,0,1,1);
        hit = probe.getImageData(0,0,1,1).data[3] > 24;
      }
    } catch { hit = true; }
    return hit;
  }
  bridge.onCursor((ticket,x,y) => {
    if (ticket === null) { native = false; refresh(true); return; }
    if (held || mode !== 'probe') return;
    bridge.cursorHit(ticket,hitAt(x,y));
  });
  return {
    refresh,
    // 动画中的光标可能刚移出角色，不能沿用上一次探测的命中结果。
    acceptsRecovered: (x,y) => mode !== 'probe' || hitAt(x,y),
    hold(value) {
      if (held === value) return;
      held = value;
      refresh(true);
    },
  };
}
