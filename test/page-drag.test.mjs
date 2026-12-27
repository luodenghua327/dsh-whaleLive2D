import test from 'node:test';
import assert from 'node:assert/strict';
import { clampPosition, computeBounds, constrainMove, createPageDrag, contentRect, headBoxFromArea, headRect, FRONT_HEAD_BOX } from '../demo/page-drag.mjs';
import { PartGrip, gripTransform } from '../runtime/grip.mjs';

function rect(left, top, width, height) {
  return { left, top, right: left + width, bottom: top + height, width, height };
}

/** 极简假 DOM：只需 addEventListener/removeEventListener/style/getBoundingClientRect/setPointerCapture。 */
function makeElement({ baseLeft, baseTop, width, height }) {
  const listeners = new Map();
  const style = { transform: '' };
  const el = {
    style,
    captured: false,
    getBoundingClientRect() {
      const m = /translate\((-?[\d.]+)px,\s*(-?[\d.]+)px\)/.exec(style.transform || '');
      const x = m ? Number(m[1]) : 0;
      const y = m ? Number(m[2]) : 0;
      return rect(baseLeft + x, baseTop + y, width, height);
    },
    setPointerCapture() { el.captured = true; },
    releasePointerCapture() { el.captured = false; },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = listeners.get(type) || [];
      const i = arr.indexOf(fn);
      if (i >= 0) arr.splice(i, 1);
    },
    dispatch(type, ev) { for (const fn of [...(listeners.get(type) || [])]) fn(ev); },
    count(type) { return (listeners.get(type) || []).length; },
  };
  return el;
}

function makeWindow() {
  const listeners = new Map();
  return {
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, []); listeners.get(type).push(fn); },
    removeEventListener(type, fn) { const a = listeners.get(type) || []; const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); },
    dispatch(type) { for (const fn of [...(listeners.get(type) || [])]) fn({ type }); },
  };
}

// 舞台 1000×800 位于 (0,0)；角色 400×600 初始居中于 (300,100)，translate(0,0)。
const stage = { box: rect(0, 0, 1000, 800), getBoundingClientRect() { return this.box; } };
const setup = () => {
  const el = makeElement({ baseLeft: 300, baseTop: 100, width: 400, height: 600 });
  const win = makeWindow();
  const moves = [];
  const ends = [];
  const drag = createPageDrag({ element: el, container: stage, win, onMove: (s) => moves.push(s), onEnd: (s) => ends.push(s) });
  return { el, win, drag, moves, ends };
};

test('P1 纯几何：初始居中 (0,0) 在边界内；左右上下夹取到舞台边', () => {
  const stageRect = rect(0, 0, 1000, 800);
  const charRect = rect(300, 100, 400, 600);
  const bounds = computeBounds(stageRect, charRect, { x: 0, y: 0 });
  assert.deepEqual(bounds, { minX: -300, maxX: 300, minY: -100, maxY: 100 });
  assert.deepEqual(clampPosition({ x: 0, y: 0 }, bounds), { x: 0, y: 0, clamped: false, clampedX: false, clampedY: false });
  // 向右拖到 +300 恰好贴右边；再大被夹住
  const right = constrainMove(stageRect, charRect, { x: 0, y: 0 }, { x: 999, y: 0 });
  assert.equal(right.x, 300); assert.equal(right.clamped, true); assert.equal(right.clampedX, true);
  // 四边
  assert.equal(constrainMove(stageRect, charRect, { x: 0, y: 0 }, { x: -999, y: 0 }).x, -300);
  assert.equal(constrainMove(stageRect, charRect, { x: 0, y: 0 }, { x: 0, y: 999 }).y, 100);
  assert.equal(constrainMove(stageRect, charRect, { x: 0, y: 0 }, { x: 0, y: -999 }).y, -100);
  // 在界内自由移动
  const free = constrainMove(stageRect, charRect, { x: 0, y: 0 }, { x: -120, y: 40 });
  assert.equal(free.x, -120); assert.equal(free.y, 40); assert.equal(free.clamped, false);
  // 角色大于容器：居中固定，不来回跳
  const big = computeBounds(rect(0, 0, 300, 300), rect(-50, -150, 400, 600), { x: 0, y: 0 });
  assert.equal(big.minX, big.maxX); assert.equal(big.minY, big.maxY);
});

test('P2 拖动跟随指针移动；未超过阈值不移动；松手停在当前位置', () => {
  const { el, drag, moves, ends } = setup();
  el.dispatch('pointerdown', { button: 0, pointerId: 1, clientX: 500, clientY: 400 });
  assert.equal(el.captured, true);
  // 阈值内不移动
  el.dispatch('pointermove', { pointerId: 1, clientX: 502, clientY: 401 });
  assert.equal(el.style.transform, '');
  assert.equal(moves.length, 0);
  // 超过阈值：移动 (+50, +20)
  el.dispatch('pointermove', { pointerId: 1, clientX: 550, clientY: 420 });
  assert.equal(el.style.transform, 'translate(50px, 20px)');
  assert.equal(drag.state().x, 50); assert.equal(drag.state().y, 20); assert.equal(drag.state().dragging, true);
  assert.equal(moves.at(-1).moved, true);
  // 继续移动 (+120, -60)
  el.dispatch('pointermove', { pointerId: 1, clientX: 620, clientY: 340 });
  assert.equal(el.style.transform, 'translate(120px, -60px)');
  // 松手后位置保持
  el.dispatch('pointerup', { pointerId: 1, clientX: 620, clientY: 340 });
  assert.equal(drag.state().dragging, false);
  assert.equal(el.style.transform, 'translate(120px, -60px)');
  assert.equal(ends.length, 1);
  assert.equal(el.captured, false);
  // 松手后再移动无效
  el.dispatch('pointermove', { pointerId: 1, clientX: 900, clientY: 900 });
  assert.equal(el.style.transform, 'translate(120px, -60px)');
});

test('P3 拖到四边被边界夹住（角色外接框始终在舞台内）；非左键/非主指针忽略', () => {
  const { el, drag } = setup();
  // 右键不启动
  el.dispatch('pointerdown', { button: 2, pointerId: 9, clientX: 500, clientY: 400 });
  assert.equal(drag.state().dragging, false);
  // 向右下猛拖
  el.dispatch('pointerdown', { button: 0, pointerId: 1, clientX: 500, clientY: 400 });
  el.dispatch('pointermove', { pointerId: 1, clientX: 2500, clientY: 2400 });
  let r = el.getBoundingClientRect();
  assert.equal(r.right, 1000, '右边贴舞台右边界'); assert.equal(r.bottom, 800, '底边贴舞台下边界');
  assert.ok(r.left >= 0 && r.top >= 0);
  // 继续往左上猛拖
  el.dispatch('pointermove', { pointerId: 1, clientX: -2000, clientY: -2000 });
  r = el.getBoundingClientRect();
  assert.equal(r.left, 0, '左边贴舞台左边界'); assert.equal(r.top, 0, '顶边贴舞台上边界');
  assert.ok(r.right <= 1000 && r.bottom <= 800);
  el.dispatch('pointerup', { pointerId: 1, clientX: -2000, clientY: -2000 });
});

test('P4 容器缩小后自动重新夹取；角色比容器高时居中；复位回中央', () => {
  const { el, win, drag } = setup();
  el.dispatch('pointerdown', { button: 0, pointerId: 1, clientX: 500, clientY: 400 });
  el.dispatch('pointermove', { pointerId: 1, clientX: 800, clientY: 500 });
  el.dispatch('pointerup', { pointerId: 1 });
  assert.equal(drag.state().x, 300); assert.equal(drag.state().y, 100);
  // 舞台缩到 700×700：右/下越界 → 重夹回界内
  stage.box = rect(0, 0, 700, 700);
  win.dispatch('resize');
  const r = el.getBoundingClientRect();
  assert.ok(r.right <= 700 && r.bottom <= 700, `重夹后仍在舞台内: ${JSON.stringify(r)}`);
  assert.equal(drag.state().x, 0); assert.equal(drag.state().y, 0);
  // 舞台缩到比角色还小（300×300）：角色居中固定
  stage.box = rect(0, 0, 300, 300);
  win.dispatch('resize');
  const big = el.getBoundingClientRect();
  assert.equal(big.width, 400); // 尺寸不变，仅位移
  // 复位：回布局中央；当约束框比舞台还大时，复位后夹到舞台中心（不会停在越界位置）
  drag.reset();
  const centered = el.getBoundingClientRect();
  assert.equal((centered.left + centered.right) / 2, 150);
  assert.equal((centered.top + centered.bottom) / 2, 150);
  assert.equal(el.style.transform, 'translate(-350px, -250px)');
  stage.box = rect(0, 0, 1000, 800); // 恢复共享舞台尺寸，避免影响后续用例
  drag.reset();
  assert.equal(el.style.transform, 'translate(0px, 0px)');
  assert.equal(drag.state().x, 0); assert.equal(drag.state().y, 0);
});

test('P5 dispose 卸载监听；缺少参数抛错', () => {
  const { el, win, drag } = setup();
  drag.dispose();
  assert.equal(el.count('pointerdown'), 0);
  assert.equal(el.count('pointermove'), 0);
  assert.equal(el.count('pointerup'), 0);
  assert.equal(el.count('pointercancel'), 0);
  win.dispatch('resize'); // 不应抛错
  assert.throws(() => createPageDrag({ element: el }), /必填/);
});

// —— 头部外接框约束（2026-12-25 复核修订）——
// 角色元素 400×600 初始位于 (300,100)；头部框取元素内的 [0.1,0.1]-[0.6,0.5] → 200×240。
const HEAD_BOX = { left: 0.1, top: 0.1, right: 0.6, bottom: 0.5 };
const headSetup = (headBox = HEAD_BOX, getHeadBox) => {
  stage.box = rect(0, 0, 1000, 800); // 每个用例独立的干净舞台
  const el = makeElement({ baseLeft: 300, baseTop: 100, width: 400, height: 600 });
  const win = makeWindow();
  const drag = createPageDrag({ element: el, container: stage, win, headBox, getHeadBox });
  return { el, win, drag };
};
const headInside = (head, box) => head.left >= box.left - 1e-6 && head.top >= box.top - 1e-6 && head.right <= box.right + 1e-6 && head.bottom <= box.bottom + 1e-6;
const near = (a, b) => Math.abs(a - b) < 1e-6;

test('P6 纯几何：以头部外接框为约束；头部贴边即止，身体可超出容器', () => {
  const stageRect = rect(0, 0, 1000, 800);
  const charRect = rect(300, 100, 400, 600);
  const h = headRect(charRect, HEAD_BOX);
  assert.deepEqual(h, { left: 340, top: 160, right: 540, bottom: 400, width: 200, height: 240 });
  const bounds = computeBounds(stageRect, h, { x: 0, y: 0 });
  assert.deepEqual(bounds, { minX: -340, maxX: 460, minY: -160, maxY: 400 });
  // 向右下猛拖：头部右下角贴舞台右下边，角色元素 400×600 的右/下边超出舞台（允许被裁切）
  const br = constrainMove(stageRect, h, { x: 0, y: 0 }, { x: 999, y: 999 });
  assert.equal(br.x, 460); assert.equal(br.y, 400); assert.equal(br.clamped, true);
  const headBR = { left: h.left + br.x, top: h.top + br.y, right: h.right + br.x, bottom: h.bottom + br.y };
  assert.ok(headInside(headBR, stageRect));
  assert.equal(headBR.right, 1000); assert.equal(headBR.bottom, 800);
  assert.equal(charRect.left + br.x + charRect.width, 1160); // 身体/裙摆右侧超出 1000
  assert.equal(charRect.top + br.y + charRect.height, 1100); // 腿脚下侧超出 800
  // 向左上猛拖：头部左上角贴舞台左上边，角色元素左上超出舞台（允许）
  const tl = constrainMove(stageRect, h, { x: 0, y: 0 }, { x: -999, y: -999 });
  assert.equal(tl.x, -340); assert.equal(tl.y, -160);
  const headTL = { left: h.left + tl.x, top: h.top + tl.y, right: h.right + tl.x, bottom: h.bottom + tl.y };
  assert.ok(headInside(headTL, stageRect));
  assert.equal(headTL.left, 0); assert.equal(headTL.top, 0);
  assert.equal(charRect.left + tl.x, -40); assert.equal(charRect.top + tl.y, -60);
  // 界内自由移动不夹取
  const free = constrainMove(stageRect, h, { x: 0, y: 0 }, { x: 120, y: -40 });
  assert.equal(free.x, 120); assert.equal(free.y, -40); assert.equal(free.clamped, false);
});

test('P7 指针拖动：拖出身体时头部始终完整在舞台内；头部贴边即止；复位回中央', () => {
  const { el, drag } = headSetup();
  el.dispatch('pointerdown', { button: 0, pointerId: 1, clientX: 500, clientY: 400 });
  el.dispatch('pointermove', { pointerId: 1, clientX: 2000, clientY: 2000 });
  assert.equal(drag.state().x, 460); assert.equal(drag.state().y, 400);
  assert.equal(drag.state().clamped, true);
  let r = el.getBoundingClientRect();
  assert.equal(r.right, 1160); assert.equal(r.bottom, 1100); // 身体/裙子/尾巴侧可超出舞台
  let h = drag.headRect();
  assert.ok(headInside(h, rect(0, 0, 1000, 800)));
  assert.equal(h.right, 1000); assert.equal(h.bottom, 800); // 头部右下贴边即止
  el.dispatch('pointerup', { pointerId: 1 });
  // 继续往左上猛拖
  el.dispatch('pointerdown', { button: 0, pointerId: 2, clientX: 500, clientY: 400 });
  el.dispatch('pointermove', { pointerId: 2, clientX: -2000, clientY: -2000 });
  el.dispatch('pointerup', { pointerId: 2 });
  assert.equal(drag.state().x, -340); assert.equal(drag.state().y, -160);
  r = el.getBoundingClientRect();
  assert.equal(r.left, -40); assert.equal(r.top, -60);
  h = drag.headRect();
  assert.ok(headInside(h, rect(0, 0, 1000, 800)));
  assert.equal(h.left, 0); assert.equal(h.top, 0);
  // 复位：回布局中央（translate 归零），头部在舞台内
  drag.reset();
  assert.equal(el.style.transform, 'translate(0px, 0px)');
  assert.ok(headInside(drag.headRect(), rect(0, 0, 1000, 800)));
});

test('P8 缩窗重夹 / 头部大于容器居中 / 复位兜底', () => {
  const { el, win, drag } = headSetup();
  el.dispatch('pointerdown', { button: 0, pointerId: 1, clientX: 500, clientY: 400 });
  el.dispatch('pointermove', { pointerId: 1, clientX: 2500, clientY: 2500 });
  el.dispatch('pointerup', { pointerId: 1 });
  assert.equal(drag.state().x, 460); assert.equal(drag.state().y, 400);
  // 舞台缩到 700×700：头部越界 → 重夹，头部右下仍贴边，角色元素可超出
  stage.box = rect(0, 0, 700, 700);
  win.dispatch('resize');
  assert.equal(drag.state().x, 160); assert.equal(drag.state().y, 300);
  let h = drag.headRect();
  assert.ok(headInside(h, rect(0, 0, 700, 700)));
  assert.equal(h.right, 700); assert.equal(h.bottom, 700);
  let r = el.getBoundingClientRect();
  assert.equal(r.right, 860); assert.equal(r.bottom, 1000); // 身体超出 700 边界
  // 舞台缩到比头部还小（150×180，头部 200×240）：头部居中，不来回跳
  stage.box = rect(0, 0, 150, 180);
  win.dispatch('resize');
  h = drag.headRect();
  assert.ok(near((h.left + h.right) / 2, 75)); // 舞台水平中心
  assert.ok(near((h.top + h.bottom) / 2, 90)); // 舞台垂直中心
  assert.equal(drag.state().x, -365); assert.equal(drag.state().y, -190);
  // 正常舞台下复位回中央
  stage.box = rect(0, 0, 1000, 800);
  drag.reset();
  assert.equal(el.style.transform, 'translate(0px, 0px)');
  assert.ok(headInside(drag.headRect(), rect(0, 0, 1000, 800)));
  // 先拖到右下，再复位
  el.dispatch('pointerdown', { button: 0, pointerId: 2, clientX: 500, clientY: 400 });
  el.dispatch('pointermove', { pointerId: 2, clientX: 2500, clientY: 2500 });
  el.dispatch('pointerup', { pointerId: 2 });
  assert.equal(drag.state().x, 460);
  drag.reset();
  assert.equal(drag.state().x, 0); assert.equal(drag.state().y, 0);
  assert.equal(el.style.transform, 'translate(0px, 0px)');
});

test('P9 动态头部框（视角切换）重夹；FRONT_HEAD_BOX / headBoxFromArea / object-fit 内容区', () => {
  let box = HEAD_BOX;
  const { el, drag } = headSetup(undefined, () => box);
  el.dispatch('pointerdown', { button: 0, pointerId: 1, clientX: 500, clientY: 400 });
  el.dispatch('pointermove', { pointerId: 1, clientX: 2500, clientY: 2500 });
  el.dispatch('pointerup', { pointerId: 1 });
  assert.equal(drag.state().x, 460);
  // 切到更宽的头部框 [0,0]-[0.8,0.6] → 320×360，右边界变 1000-300-320=380
  box = { left: 0, top: 0, right: 0.8, bottom: 0.6 };
  drag.reclamp();
  assert.equal(drag.state().x, 380);
  const h = drag.headRect();
  assert.equal(h.width, 320); assert.equal(h.height, 360);
  assert.ok(headInside(h, rect(0, 0, 1000, 800)));
  assert.equal(h.right, 1000);
  // FRONT_HEAD_BOX：正面头部并集 (139,400)-(966,1057) 加 24px 余量
  const fr = headRect(rect(0, 0, 1152, 2048), FRONT_HEAD_BOX);
  assert.ok(Math.abs(fr.left - 115) < 1e-6 && Math.abs(fr.top - 376) < 1e-6);
  assert.ok(Math.abs(fr.right - 990) < 1e-6 && Math.abs(fr.bottom - 1081) < 1e-6);
  // 其它视角由命中区域估算并夹在模型内
  const side = headBoxFromArea([719, 722, 277, 259, 951]);
  assert.ok(side.left >= 0 && side.right <= 1 && side.top >= 0 && side.bottom <= 1);
  const sr = headRect(rect(0, 0, 1152, 2048), side);
  assert.ok(sr.left <= 719 - 277 && sr.right >= 719 + 277);
  assert.deepEqual(headBoxFromArea(null), { left: 0, top: 0, right: 1, bottom: 1 }); // 非法输入回退整框不抛错
  // object-fit: contain 留白：200×600 元素展示 400×800 位图 → 内容区 200×400，垂直居中 top=100
  const c = contentRect(rect(0, 0, 200, 600), { width: 400, height: 800 });
  assert.deepEqual(c, { left: 0, top: 100, right: 200, bottom: 500, width: 200, height: 400 });
  const hh = headRect(rect(0, 0, 200, 600), { left: 0.1, top: 0.1, right: 0.5, bottom: 0.4 }, { width: 400, height: 800 });
  assert.deepEqual(hh, { left: 20, top: 140, right: 100, bottom: 260, width: 80, height: 120 });
});

test('P10 预设临时避开舞台边缘，恢复待机时可回到原拖动位置', () => {
  let box = HEAD_BOX;
  const { drag } = headSetup(undefined, () => box);
  const before = drag.setPosition({ x: 440, y: 350 });
  box = { left: 0, top: 0, right: 1, bottom: 1 };
  const limited = drag.reclamp();
  assert.equal(limited.x, 300);
  assert.equal(limited.y, 100);
  assert.ok(limited.clamped);
  box = HEAD_BOX;
  assert.deepEqual(drag.setPosition(before), before);
  assert.ok(headInside(drag.headRect(), stage.box));
  drag.dispose();
});

test('P11 向右提尾释放，头部首次回摆接近舞台边缘时脚不被推走，落点只交接一次', () => {
  const element=makeElement({baseLeft:275,baseTop:0,width:450,height:800});
  Object.assign(element,{offsetWidth:450,offsetHeight:800,offsetLeft:275,offsetTop:0,width:720,height:1280});
  const puppet={controller:{state:{transform:{}}}};
  const getTransform=(frame=puppet.gripFrame)=>gripTransform(frame,{x:576,y:1024},450,0);
  const drag=createPageDrag({element,container:stage,headBox:FRONT_HEAD_BOX,getTransform,win:makeWindow()});
  drag.bindGrip(puppet,()=>720);
  drag.setPosition({x:100,y:-36});
  const g=new PartGrip(),hit={id:'Tail',x:990,y:1174};
  g.down(hit,0,0,450/1152,0);
  g.move(100,-36,10);
  const held={...g.sample(6000),point:[978,1132]};
  g.up(6000,false,held,puppet.gripFloor());
  const landing=g.sample(6000).landing;
  let reduced=false;
  for(let t=0;t<2800;t+=10) {
    const f=puppet.gripFrame=g.sample(6000+t);
    const angle=f.angle;
    puppet.onGripFrame(f);
    if (angle>0 && f.angle<angle) reduced=true;
    assert.ok(headInside(drag.headRect(),stage.box));
    assert.equal(drag.state().x,100);
  }
  assert.ok(reduced);
  puppet.gripFrame=null;
  puppet.onGripFrame(null,landing);
  const pos=drag.state();
  assert.equal(pos.x,100+landing[0]*450/1152);
  assert.ok(Math.abs(puppet.gripFloor())<.001);
  drag.reclamp();
  assert.deepEqual(drag.state(),pos);
  drag.dispose();
});
