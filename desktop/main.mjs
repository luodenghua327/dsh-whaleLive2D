// main.mjs —— 鲸鱼娘 Live2D 风格角色 · Windows 桌面透明置顶悬浮窗
// 独立于网页演示页：透明无边框、默认置顶、可在桌面自由拖动（整个头部始终留在屏幕内），
// 右键原生菜单：置顶开关、表情 / 动作 / 视角 / 姿态动画、大小、回右下角、重置角色、退出。
import { app, BrowserWindow, Menu, ipcMain, screen } from 'electron';
import { readFileSync, writeFileSync, mkdirSync, existsSync, unlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { clamp, normalizeTransform } from '../src/transform-bounds.mjs';
import { createRotationBuffer } from './rotation-buffer.mjs';
import { attachBubble } from './bubble.mjs';
import { computeTransformStage, expandGripStage, clampWithHead, headBoxForPose } from './stage.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ASPECT = 1280 / 720; // 与插件画布 720x1280 / 模型 1152x2048 同比例
// 本机控制桥（MCP / 演示桥）地址：默认 http://127.0.0.1:8765；--bridge <url> 覆盖，--no-bridge 关闭。
const CLI_ARGS = process.argv.slice(2);
let BRIDGE_URL = process.env.WHALE_BRIDGE_URL || 'http://127.0.0.1:8765';
{
  const bi = CLI_ARGS.indexOf('--bridge');
  if (bi >= 0 && CLI_ARGS[bi + 1]) BRIDGE_URL = CLI_ARGS[bi + 1];
  if (CLI_ARGS.includes('--no-bridge')) BRIDGE_URL = '';
}
const SIZES = [
  { id: 'small', label: '小（280 宽）', width: 280 },
  { id: 'medium', label: '中（360 宽）', width: 360 },
  { id: 'large', label: '大（450 宽）', width: 450 },
];
const DEFAULT_WIDTH = 360;

app.setName('dsh-whale-live2d-desktop');
// 测试/多实例隔离：WHALE_DESKTOP_USER_DATA 指定独立 userData 目录（含单实例锁与 desktop-state.json）。
if (process.env.WHALE_DESKTOP_USER_DATA) {
  try {
    const dir = process.env.WHALE_DESKTOP_USER_DATA;
    mkdirSync(dir, { recursive: true });
    app.setPath('userData', dir);
  } catch { /* 忽略，退回默认 userData */ }
}

let win = null;
let menuData = { expressions: [], motions: [], views: [], sequences: [] };
let lastState = { expression: null, view: null, sequence: null };
let headBox = headBoxForPose(); // 模型归一化坐标，不能沿用上一个角度的像素框
let presetActive = false;
let stage = null;
let revision = 0;
let transition = null;
let updating = false;
let pendingGeometry = false;
let drag = null;
let grip = null, gripHead = null, stageGrip = null;
let statePath = null;
let bubble;
let persisted = { width: DEFAULT_WIDTH, alwaysOnTop: true, bubbles: true, layeredInertia: false, x: null, y: null };
let baseBounds = null; // 未变换时的基础窗口内容矩形（记住这个位置，旋转/平移只在它之上推导）
let activeTransform = { x: 0, y: 0, rotation: 0 };
let applyingGeometry = false;
let geometrySettleUntil = 0; // 扩窗/移窗后 Windows 的 move/resize 事件可能异步到达，短时间内不把它们当作用户改动基准

// 单实例记录：启动就绪后写 instance.json（pid/owner/startedAt），退出时删除；
// 供外部启动器识别已有实例、仅关闭本轮自己拉起的窗口。owner 来自 WHALE_DESKTOP_OWNER。
const instancePath = join(app.getPath('userData'), 'instance.json');
function writeInstanceRecord() {
  try {
    mkdirSync(dirname(instancePath), { recursive: true });
    writeFileSync(instancePath, JSON.stringify({
      pid: process.pid,
      owner: process.env.WHALE_DESKTOP_OWNER || '',
      startedAt: new Date().toISOString(),
    }), 'utf8');
  } catch { /* 记录失败不影响窗口运行 */ }
}
function removeInstanceRecord() {
  try { if (existsSync(instancePath)) unlinkSync(instancePath); } catch { /* 忽略 */ }
}

function loadPersisted() {
  statePath = join(app.getPath('userData'), 'desktop-state.json');
  try {
    if (existsSync(statePath)) {
      const raw = JSON.parse(readFileSync(statePath, 'utf8'));
      if (raw && typeof raw === 'object') {
        if (SIZES.some((s) => s.width === raw.width)) persisted.width = raw.width;
        if (typeof raw.alwaysOnTop === 'boolean') persisted.alwaysOnTop = raw.alwaysOnTop;
        if (typeof raw.bubbles === 'boolean') persisted.bubbles = raw.bubbles;
        if (typeof raw.layeredInertia === 'boolean') persisted.layeredInertia = raw.layeredInertia;
        if (Number.isFinite(raw.x) && Number.isFinite(raw.y)) { persisted.x = raw.x; persisted.y = raw.y; }
      }
    }
  } catch { /* 损坏则用默认值 */ }
}

function savePersisted(patch = {}) {
  Object.assign(persisted, patch);
  if (!statePath) return;
  try {
    if (win && !win.isDestroyed() && patch.x === undefined && patch.y === undefined) {
      const b = baseBounds || win.getBounds();
      persisted.x = b.x;
      persisted.y = b.y;
    }
    mkdirSync(dirname(statePath), { recursive: true });
    writeFileSync(statePath, JSON.stringify(persisted, null, 2), 'utf8');
  } catch { /* 持久化失败不影响运行 */ }
}

function windowSize(width) {
  return { width, height: Math.round(width * ASPECT) };
}

/** 默认位置：主屏工作区右下角，留一点边距。 */
function defaultPosition(width, height) {
  const wa = screen.getPrimaryDisplay().workArea;
  return {
    x: Math.round(wa.x + wa.width - width - 24),
    y: Math.round(wa.y + wa.height - height - 8),
  };
}

function transformActive(t = activeTransform) {
  return !!t && (t.x !== 0 || t.y !== 0 || t.rotation !== 0);
}

function saveBaseState() {
  if (!baseBounds) return;
  savePersisted({ x: Math.round(baseBounds.x), y: Math.round(baseBounds.y), width: baseBounds.width });
}

function clampPosition(x, y, workArea, head = stage.head) {
  const cb = win.getContentBounds();
  const b = win.getBounds();
  return clampWithHead(x, y, head, workArea, cb.x - b.x, cb.y - b.y);
}

async function commitGeometry(keepProgress) {
  const normal = computeTransformStage(baseBounds, activeTransform, headBox, presetActive);
  const targetGrip = presetActive ? null : grip;
  const dest = targetGrip ? expandGripStage(normal, targetGrip) : normal;
  const width = dest.stageWidth, height = dest.stageHeight;
  const display = screen.getDisplayMatching({ x: dest.desiredX, y: dest.desiredY, width, height });
  const { x, y } = clampPosition(dest.desiredX, dest.desiredY, display.workArea, dest.head);
  // 高 DPI 下 getBounds() 会把两边各自向外取整，不能把多出的 1 DIP 当作基础画布大小。
  const before = { ...win.getBounds(), width: stage.stageWidth, height: stage.stageHeight };
  const after = { x, y, width, height };
  // 快拖快放时，缓冲帧准备好之前可能已经松手。仍须保留最后一次拖动的位置。
  const followDrag = Boolean(drag?.special && dest.grip);
  if (followDrag) {
    after.x = before.x + stage.canvasLeft - dest.canvasLeft;
    after.y = before.y + stage.canvasTop - dest.canvasTop;
  }
  const resized = !stage.revision || width !== before.width || height !== before.height;
  const moved = after.x !== before.x || after.y !== before.y;
  const rotated = stage.transform.rotation !== dest.transform.rotation;
  let committed = false;
  function commit() {
    committed = true;
    if (followDrag) {
      // 过渡缓冲准备期间指针可能还在移动，保持当前屏幕抓点。
      const actual = win.getBounds();
      after.x = actual.x + stage.canvasLeft - dest.canvasLeft;
      after.y = actual.y + stage.canvasTop - dest.canvasTop;
    }
    stageGrip = targetGrip;
    stage = { ...dest, revision: ++revision };
    win.webContents.send('pet:stage-layout', stage);
    if (resized || moved) {
      applyingGeometry = true;
      try {
        // 目标头部已夹取。Windows 下分别改位置/大小会产生数像素偏差。
        win.setBounds(after, false);
      } finally {
        applyingGeometry = false;
        geometrySettleUntil = Date.now() + 250;
      }
    }
    bubble?.place();
    return stage.revision;
  }

  if (transition && win.isVisible() && (resized || (rotated && moved))) {
    try {
      await transition(before, after, stage.revision, commit, () => {
        // 原生窗口尚未改变时可撤掉已被覆盖的指令。连续流中至多跳过一次，避免一直停在旧画面。
        const locked = drag && (!targetGrip || grip !== targetGrip);
        if (locked) pendingGeometry = true;
        return locked || (pendingGeometry && !keepProgress);
      }, followDrag);
    } catch (err) {
      // 抓帧失败或渲染进程超时，仍然完成目标布局，不重放已经提交的指令。
      if (!win || win.isDestroyed()) return;
      console.warn('旋转缓冲不可用，直接提交布局', err);
      if (!committed) commit();
    }
  } else {
    commit();
  }
  return committed;
}

// 同一时刻只有一个布局在提交。连发期间只保留最新的绝对目标，避免排队回放历史角度。
async function applyTransformGeometry() {
  pendingGeometry = true;
  const allowed = () => !drag || (drag.special && grip && stageGrip !== grip && !presetActive);
  if (updating || !allowed()) return;
  updating = true;
  let keepProgress = false;
  try {
    while (pendingGeometry && allowed() && win && !win.isDestroyed() && baseBounds) {
      pendingGeometry = false;
      keepProgress = !(await commitGeometry(keepProgress));
    }
  } catch (err) {
    if (win && !win.isDestroyed()) console.error('桌面布局提交失败', err);
  } finally {
    updating = false;
  }
}

function tickDrag() {
  if (!win || win.isDestroyed() || !drag) return;
  const cursor = screen.getCursorScreenPoint();
  const display = screen.getDisplayNearestPoint(cursor);
  const p = clampPosition(cursor.x + drag.ox - stage.canvasLeft, cursor.y + drag.oy - stage.canvasTop, display.workArea);
  const nx = Math.round(p.x), ny = Math.round(p.y);
  const b = win.getBounds();
  if (nx !== b.x || ny !== b.y) {
    win.setBounds({ x: nx, y: ny, width: stage.stageWidth, height: stage.stageHeight }, false);
    if (baseBounds) {
      baseBounds.x = drag.baseX + nx + stage.canvasLeft - drag.left;
      baseBounds.y = drag.baseY + ny + stage.canvasTop - drag.top;
    }
  }
}

function startDrag(info) {
  if (!win || win.isDestroyed() || drag) return;
  const cursor = screen.getCursorScreenPoint();
  const b = win.getBounds();
  const left = b.x + stage.canvasLeft, top = b.y + stage.canvasTop;
  const special = ['Tail','Ahoge'].includes(info?.part) && info.x >= 0 && info.x <= 1152 && info.y >= 0 && info.y <= 2048;
  if (updating) pendingGeometry = true;
  drag = { special, left, top, baseX:baseBounds.x, baseY:baseBounds.y,
    ox: left - (Number.isFinite(info?.startX) ? info.startX : cursor.x),
    oy: top - (Number.isFinite(info?.startY) ? info.startY : cursor.y) };
  if (special) {
    const offset = value => Number.isFinite(value) ? clamp(value,-2048,2048) : 0;
    grip = { part:info.part, x:info.x, y:info.y, dx:offset(info.dx), dy:offset(info.dy) };
    // 回弹未结束时可以重新抓取另一部位。按新支点计算所需空间。
    gripHead = null;
    applyTransformGeometry();
  }
  drag.timer = setInterval(tickDrag, 16);
  tickDrag();
}

function stopDrag() {
  if (!drag) return;
  clearInterval(drag.timer);
  tickDrag();
  drag = null;
  saveBaseState();
  if (pendingGeometry) applyTransformGeometry();
}

function endGrip(_event,landing) {
  if (!grip) return;
  if (grip.part==='Tail' && Number.isFinite(landing?.x) && Number.isFinite(landing?.y)) {
    // 以实际画布位置为准，避免屏幕边缘夹取、临时旋转或 DPI 取整造成二次偏移。
    const normal = computeTransformStage(baseBounds,activeTransform,headBox);
    const bounds = win.getBounds();
    const limit = stage.stageWidth+stage.stageHeight;
    const offset = n => Math.round(clamp(n,-limit,limit));
    baseBounds.x += bounds.x+stage.canvasLeft+offset(landing.x)-normal.desiredX-normal.canvasLeft;
    baseBounds.y += bounds.y+stage.canvasTop+offset(landing.y)-normal.desiredY-normal.canvasTop;
    saveBaseState();
  }
  grip = gripHead = null;
  applyTransformGeometry();
}

function sendAction(action) {
  if (win && !win.isDestroyed()) win.webContents.send('pet:action', action);
}

function setTopmost(flag) {
  if (!win || win.isDestroyed()) return;
  win.setAlwaysOnTop(Boolean(flag), 'floating');
  savePersisted({ alwaysOnTop: Boolean(flag) });
}

function setWindowWidth(width) {
  if (!win || win.isDestroyed() || !baseBounds) return;
  const { width: w, height: h } = windowSize(width);
  const cx = baseBounds.x + baseBounds.width / 2;
  const cy = baseBounds.y + baseBounds.height / 2;
  baseBounds = { x: Math.round(cx - w / 2), y: Math.round(cy - h / 2), width: w, height: h };
  applyTransformGeometry();
  saveBaseState();
}

function moveToDefaultCorner() {
  if (!win || win.isDestroyed() || !baseBounds) return;
  const pos = defaultPosition(baseBounds.width, baseBounds.height);
  baseBounds.x = pos.x;
  baseBounds.y = pos.y;
  applyTransformGeometry();
  saveBaseState();
}

function buildMenu() {
  const state = lastState || {};
  const alwaysOnTop = win ? win.isAlwaysOnTop() : true;
  const expressions = (menuData.expressions || []).map((e) => ({
    label: e.label || e.id,
    type: 'radio',
    checked: state.expression === e.id,
    click: () => sendAction({ type: 'expression', value: e.id }),
  }));
  const motions = (menuData.motions || []).map((m) => ({
    label: m.label || m.id,
    click: () => sendAction({ type: 'motion', value: m.id }),
  }));
  const views = [];
  for (const v of menuData.views || []) {
    if (views.length && views[views.length - 1].__set !== v.set) {
      views.push({ type: 'separator', __set: v.set });
    }
    views.push({
      label: v.label || v.id,
      type: 'radio',
      checked: state.view === v.id,
      __set: v.set,
      click: () => sendAction({ type: 'view', value: v.id }),
    });
  }
  const cleanViews = views
    .filter((v, i) => !(v.type === 'separator' && i === 0))
    .map(({ __set, ...rest }) => rest);
  const sequences = [
    { label: '停止姿态动画', click: () => sendAction({ type: 'sequence-stop' }) },
    { type: 'separator' },
    ...(menuData.sequences || []).map((s) => ({
      label: s.name || s.id,
      click: () => sendAction({ type: 'sequence', value: s.id }),
    })),
  ];
  const currentWidth = baseBounds?.width ?? persisted.width;
  const sizes = SIZES.map((s) => ({
    label: s.label,
    type: 'radio',
    checked: currentWidth === s.width,
    click: () => setWindowWidth(s.width),
  }));
  return Menu.buildFromTemplate([
    { label: '置顶显示', type: 'checkbox', checked: alwaysOnTop, click: () => setTopmost(!win.isAlwaysOnTop()) },
    { label: '对话气泡', type: 'checkbox', enabled: Boolean(process.connected), checked: Boolean(process.connected && persisted.bubbles),
      click: item => { savePersisted({ bubbles: item.checked }); bubble?.enable(item.checked); } },
    { label: '分层惯性', type: 'checkbox', checked: persisted.layeredInertia,
      click: item => {
        savePersisted({ layeredInertia: item.checked });
        sendAction({ type: 'layered-inertia', value: item.checked });
      } },
    { type: 'separator' },
    { label: '表情', submenu: expressions },
    { label: '动作', submenu: motions },
    { label: '视角', submenu: cleanViews },
    { label: '姿态动画', submenu: sequences },
    { type: 'separator' },
    { label: '大小', submenu: sizes },
    { label: '回到右下角', click: () => moveToDefaultCorner() },
    { label: '重置角色', click: () => sendAction({ type: 'reset' }) },
    { type: 'separator' },
    { label: '退出', click: () => app.quit() },
  ]);
}

function createWindow() {
  const { width, height } = windowSize(persisted.width);
  const initial = (Number.isFinite(persisted.x) && Number.isFinite(persisted.y))
    ? { x: persisted.x, y: persisted.y }
    : defaultPosition(width, height);
  win = new BrowserWindow({
    width,
    height,
    x: initial.x,
    y: initial.y,
    useContentSize: true,
    frame: false,
    thickFrame: false,
    transparent: true,
    backgroundColor: '#00000000',
    alwaysOnTop: persisted.alwaysOnTop !== false,
    skipTaskbar: true,
    resizable: false,
    enableLargerThanScreen: true,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    hasShadow: false,
    show: false,
    title: '鲸鱼娘',
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
      spellcheck: false,
    },
  });
  win.setAlwaysOnTop(persisted.alwaysOnTop !== false, 'floating');
  win.setMenuBarVisibility(false);
  win.setWindowButtonVisibility?.(false);
  baseBounds = { x: initial.x, y: initial.y, width, height };
  activeTransform = { x: 0, y: 0, rotation: 0 };
  stage = { ...computeTransformStage(baseBounds, activeTransform, headBox), revision };
  if (process.connected) bubble = attachBubble(win, __dirname, () => gripHead || stage.head, persisted.bubbles);
  win.loadFile(join(__dirname, 'pet.html'), { query: BRIDGE_URL ? { bridge: BRIDGE_URL } : {} });
  win.once('ready-to-show', () => {
    applyTransformGeometry();
    win.show();
    if (process.platform === 'win32') {
      try { transition = createRotationBuffer(win); }
      catch (err) { console.warn('无法初始化旋转缓冲', err); }
    }
    // 默认透明区域鼠标穿透；指针移到角色实体上时由渲染层关掉穿透以便拖动/右键
    win.setIgnoreMouseEvents(true, { forward: true });
  });
  // 禁止页面跳转 / 弹新窗（页面只加载本地插件文件）
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.on('move', () => {
    if (applyingGeometry || updating || Date.now() < geometrySettleUntil || drag || stage.grip || stage.padded || transformActive() || !baseBounds || !win || win.isDestroyed()) return;
    const b = win.getBounds();
    baseBounds.x = b.x; baseBounds.y = b.y;
    saveBaseState();
  });
  win.on('resize', () => {
    if (applyingGeometry || updating || Date.now() < geometrySettleUntil || drag || stage.grip || stage.padded || transformActive() || !baseBounds || !win || win.isDestroyed()) return;
    const cb = win.getContentBounds();
    baseBounds = { x: cb.x, y: cb.y, width: cb.width, height: cb.height };
    saveBaseState();
  });
  win.on('closed', () => { transition = null; win = null; });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win && !win.isDestroyed()) {
      win.show();
      win.focus();
    }
  });

  ipcMain.on('pet:ready', (_e, data) => {
    sendAction({ type: 'layered-inertia', value: persisted.layeredInertia });
    if (data && typeof data === 'object') {
      menuData = {
        expressions: Array.isArray(data.expressions) ? data.expressions : [],
        motions: Array.isArray(data.motions) ? data.motions : [],
        views: Array.isArray(data.views) ? data.views : [],
        sequences: Array.isArray(data.sequences) ? data.sequences : [],
      };
      if (data.state) lastState = data.state;
    }
  });
  ipcMain.on('pet:state', (_e, state) => { if (state && typeof state === 'object') lastState = state; });
  ipcMain.on('pet:get-layout', (e) => { e.returnValue = stage; });
  // 透明区域点击穿透：鼠标不在角色实体上时让窗口不吃桌面点击；在角色上时恢复正常交互（拖动/右键菜单）。
  ipcMain.on('pet:ignore-mouse', (_e, ignore) => {
    if (!win || win.isDestroyed()) return;
    win.setIgnoreMouseEvents(Boolean(ignore), ignore ? { forward: true } : undefined);
  });
  ipcMain.on('pet:transform', (_e, t) => {
    if (!baseBounds) return;
    activeTransform = normalizeTransform(t);
    presetActive = Boolean(t?.preset);
    headBox = headBoxForPose(t?.view, t?.sequence, t?.preset);
    applyTransformGeometry();
  });
  ipcMain.on('pet:drag-start', (_e, info) => startDrag(info));
  ipcMain.on('pet:drag-end', () => stopDrag());
  ipcMain.on('pet:grip-head', (_e, head) => {
    if (!bubble || !grip || !head || ![head.left,head.top,head.right,head.bottom].every(Number.isFinite)) return;
    gripHead = head;
    bubble.place();
  });
  ipcMain.on('pet:grip-end', endGrip);
  ipcMain.on('pet:open-menu', () => {
    if (!win || win.isDestroyed()) return;
    const menu = buildMenu();
    menu.popup({ window: win });
  });

  app.whenReady().then(() => {
    loadPersisted();
    createWindow();
    writeInstanceRecord();
    screen.on('display-metrics-changed', applyTransformGeometry);
    screen.on('display-removed', applyTransformGeometry);
  });

  app.on('before-quit', () => {
    stopDrag();
    saveBaseState();
    removeInstanceRecord();
  });
  app.on('window-all-closed', () => {
    removeInstanceRecord();
    app.quit();
  });
}
