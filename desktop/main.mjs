// main.mjs —— 鲸鱼娘 Live2D 风格角色 · Windows 桌面透明置顶悬浮窗
// 独立于网页演示页：透明无边框、默认置顶、可在桌面自由拖动（整个头部始终留在屏幕内），
// 右键原生菜单：置顶开关、表情 / 动作 / 视角 / 姿态动画、大小、回右下角、重置角色、退出。
import { app, BrowserWindow, Menu, ipcMain, screen, dialog } from 'electron';
import { readFileSync, writeFileSync, mkdirSync, existsSync, unlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { clamp, normalizeTransform } from '../src/transform-bounds.mjs';
import { desktopTick } from '../src/desktop-order.mjs';
import { createRotationBuffer } from './rotation-buffer.mjs';
import { attachDockPress, attachMouseRouting } from './mouse-routing.mjs';
import { attachBubble } from './bubble.mjs';
import { computeTransformStage, expandGripStage, clampWithHead, headBoxForPose } from './stage.mjs';
import { createDockSession } from './dock-session.mjs';
import { WAIST, dockCut, dockRatio, dockSeam } from './window-dock.mjs';
import { watchForeground } from './windows-focus.mjs';
import { OPACITY_LEVELS, validOpacity, validSize, normalizeOpacity, normalizeSize, opacityLevelChecked,
  sizePresetChecked, appearanceDiff, appearanceRevs, helloAppearancePatch, handshakeUpdatePatch, appearanceFieldsChangedSince,
  buildDesktopStateBody, canReleaseAppearanceGate } from './appearance.mjs';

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
let mouseRouting, dockPress;
let updating = false;
let pendingGeometry = false;
let drag = null;
let dock = null, watcher, focusableBeforeDock, hiddenForDock = false;
const closingWatchers = new Set();
let grip = null, gripHead = null, stageGrip = null;
let statePath = null;
let bubble;
// 吸附状态下程序化调整大小：resize 触发的 present 不能抢在布局提交前用旧 stage 尺寸设 bounds。
let syncingDockSize = false;
// 启动握手期间静默中间状态，只回传最终实际外观。
let silentSync = false;
// 握手完成前（或未连控制桥时直接为 true），渲染页只按持久化外观显示，不把控制桥初始默认值回灌主进程。
let appearanceLive = false;
// 只记录尚未确认的本地操作。记录实际操作时刻，不在重试或队列出队时重新取时。
const localDirty = {};
let controllerInstance = null;
// 本地操作纪元：每次本地外观变化递增，用于识别“最终 update 请求发出后才发生的本地操作”，防止旧响应覆盖。
const localEpoch = { opacity: 0, size: 0, dock: 0 };
function markLocalDirty(key, at = desktopTick()) {
  localDirty[key] = at;
  localEpoch[key]++;
}
// 主进程正在应用控制桥/握手结果时，内部调用 startDock/leaveDock 不应被当成本地新操作。
let applyingRemoteAppearance = false;
let handshakeRetryTimer = null;
const persisted = { width: DEFAULT_WIDTH, opacity: 1, alwaysOnTop: true, bubbles: true, layeredInertia: false,
  dockRatio: .5, dockCut: WAIST, keepDockOnPull: false, hideOnMaximize: false, x: null, y: null };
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
        // 宽度接受 180–640 的任意整数像素；越界或非法值忽略，回退默认宽度。
        persisted.width = normalizeSize(raw.width);
        persisted.opacity = normalizeOpacity(raw.opacity);
        if (typeof raw.alwaysOnTop === 'boolean') persisted.alwaysOnTop = raw.alwaysOnTop;
        if (typeof raw.bubbles === 'boolean') persisted.bubbles = raw.bubbles;
        if (typeof raw.layeredInertia === 'boolean') persisted.layeredInertia = raw.layeredInertia;
        persisted.dockRatio = dockRatio(raw.dockRatio);
        persisted.dockCut = dockCut(raw.dockCut);
        persisted.keepDockOnPull = raw.keepDockOnPull === true;
        persisted.hideOnMaximize = raw.hideOnMaximize === true;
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
  const session = dock;
  const normal = computeTransformStage(baseBounds, activeTransform, headBox, presetActive);
  const targetGrip = presetActive ? null : grip;
  const dest = targetGrip ? expandGripStage(normal, targetGrip) : normal;
  const width = dest.stageWidth, height = dest.stageHeight;
  const display = screen.getDisplayMatching({ x: dest.desiredX, y: dest.desiredY, width, height });
  const { x, y } = clampPosition(dest.desiredX, dest.desiredY, display.workArea, dest.head);
  // 高 DPI 下 getBounds() 会把两边各自向外取整，不能把多出的 1 DIP 当作基础画布大小。
  const before = { ...win.getBounds(), width: stage.stageWidth, height: stage.stageHeight };
  const after = { x, y, width, height };
  // 吸附中的窗口位置由吸附会话决定：旋转缓冲过渡也要用新窗沿落点，不能拿普通桌宠位置计算缓冲层范围。
  if (dock && dock.frame.phase !== 'waiting') { after.x = dock.frame.x; after.y = dock.frame.y; }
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
    if (session !== dock) { pendingGeometry = true; return stage.revision; }
    committed = true;
    if (followDrag) {
      // 过渡缓冲准备期间指针可能还在移动，保持当前屏幕抓点。
      const actual = win.getBounds();
      after.x = actual.x + stage.canvasLeft - dest.canvasLeft;
      after.y = actual.y + stage.canvasTop - dest.canvasTop;
    }
    stageGrip = targetGrip;
    // 旧的原生窗口轮廓不能裁剪新舞台。只接受新布局序号的命中结果。
    if (stage.revision && (resized || rotated || stage.grip !== dest.grip || stage.dock !== dock?.frame.phase)) mouseRouting.reset();
    if (dock && dock.frame.phase !== 'waiting') {
      after.x = dock.frame.x;
      after.y = dock.frame.y;
      if (dock.flying || dock.frame.phase === 'hidden') mouseRouting.flight();
    }
    stage = { ...dest, dock: dock?.frame.phase, dockCut: dock?.frame.cut, revision: ++revision };
    win.webContents.send('pet:stage-layout', stage);
    if (resized || moved || dock) {
      applyingGeometry = true;
      try {
        // 目标头部已夹取。Windows 下分别改位置/大小会产生数像素偏差。
        win.setBounds(after, false);
      } finally {
        applyingGeometry = false;
        geometrySettleUntil = Date.now() + 250;
      }
    }
    resumeDockWindow();
    bubble?.place();
    return stage.revision;
  }

  if (transition && win.isVisible() && (resized || (rotated && moved))) {
    try {
      await transition(before, after, stage.revision, commit, () => {
        // 原生窗口尚未改变时可撤掉已被覆盖的指令。连续流中至多跳过一次，避免一直停在旧画面。
        const locked = drag && (!targetGrip || grip !== targetGrip);
        if (locked) pendingGeometry = true;
        return session !== dock || locked || (pendingGeometry && !keepProgress);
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
  if (drag.slide) { dock?.moveSlide(cursor.x, cursor.y); return; }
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
  if (dock?.frame.phase === 'waiting') {
    // 全身等待时没有可滑动的窗沿。保留跟随开关，按普通桌宠处理身体、呆毛和尾巴。
    if (!dock.beginHomeDrag()) return;
  } else if (dock) {
    if (dock.flying) return;
    const pulling = special && info.part === 'Ahoge';
    if (!pulling || persisted.keepDockOnPull) {
      const kind = pulling ? 'tug' : info?.axis === 'height' ? 'height' : 'slide';
      if (!dock.beginSlide(Number.isFinite(info?.startX) ? info.startX : cursor.x,
        Number.isFinite(info?.startY) ? info.startY : cursor.y, kind)) return;
      drag = { slide: true, timer: setInterval(tickDrag, 12) };
      tickDrag();
      return;
    }
    // 直接在原抓点接管呆毛弹簧，不经过“回到桌宠原位”的中间帧。
    baseBounds = { ...baseBounds, x: left, y: top };
    leaveDock(true);
  }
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

function stopDrag(cancelled = false) {
  if (!drag) return;
  clearInterval(drag.timer);
  if (!cancelled) tickDrag();
  const slide = drag.slide;
  drag = null;
  if (slide) {
    dock?.endSlide(cancelled);
    if (dock && !cancelled) savePersisted({ dockRatio: dock.ratio, dockCut: dock.cut });
  } else {
    saveBaseState();
    if (!grip) finishHomeDrag();
  }
  if (pendingGeometry) applyTransformGeometry();
}

function finishHomeDrag() {
  if (win && !win.isDestroyed() && dock?.frame.phase === 'waiting') {
    dock.endHomeDrag(dockHomeFor(baseBounds));
  }
}

function endGrip(_event,landing) {
  if (!grip || !win || win.isDestroyed()) return;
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
  if (!drag) finishHomeDrag();
  applyTransformGeometry();
}

function sendAction(action) {
  if (win && !win.isDestroyed()) win.webContents.send('pet:action', action);
}

// ---------- 桌宠外观（透明度 / 显示大小 / 窗口吸附）与控制桥同步 ----------
function currentAppearance() {
  return {
    opacity: persisted.opacity,
    size: baseBounds ? baseBounds.width : persisted.width,
    dock: Boolean(dock),
  };
}

function sendAppearance(extra = {}) {
  sendAction({ type: 'appearance', value: {
    ...currentAppearance(), live: appearanceLive, revs: { ...controllerAppearanceRev }, handshake: handshakeSeq, ...extra,
  } });
}

// 控制桥同一外观字段的版本号：回传时带上它，桥端据此拒绝在途旧状态覆盖刚下达的新指令。
let controllerAppearanceRev = { opacity: 0, size: 0, dock: 0 };
function mergeControllerRevs(revs) {
  const clean = appearanceRevs(revs);
  for (const key of ['opacity', 'size', 'dock']) {
    if (clean[key] !== undefined && clean[key] > controllerAppearanceRev[key]) controllerAppearanceRev[key] = clean[key];
  }
}
function resetControllerRevs() {
  controllerAppearanceRev = { opacity: 0, size: 0, dock: 0 };
  controllerInstance = null;
}

function sanitizeDesktopState(value) {
  if (!value || typeof value !== 'object') return null;
  const out = {};
  if (typeof value.instanceId === 'string') out.instanceId = value.instanceId;
  const opacity = validOpacity(value.opacity);
  if (opacity !== null) out.opacity = opacity;
  const size = validSize(value.size);
  if (size !== null) out.size = size;
  if (typeof value.dock === 'boolean') out.dock = value.dock;
  if (value.appearanceRev && typeof value.appearanceRev === 'object') out.appearanceRev = appearanceRevs(value.appearanceRev);
  return out;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// 主进程用 node fetch 发往本机控制桥（无 Origin，可通过桥的 file:// 栅栏；页面不直接 POST）。
async function requestDesktopState(mode, values, { retries = 0, revs = null } = {}) {
  if (!BRIDGE_URL) return null;
  const url = BRIDGE_URL.replace(/\/$/, '') + '/api/desktop-state';
  const payload = buildDesktopStateBody(mode, values, revs);
  if (mode === 'update') {
    if (controllerInstance) payload.instanceId = controllerInstance;
    if (Object.keys(localDirty).length) payload.edits = { ...localDirty };
  }
  const body = JSON.stringify(payload);
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
        signal: AbortSignal.timeout(1800),
      });
      let json = null;
      try { json = await res.json(); } catch { /* 非 JSON 视为不可用 */ }
      if (res.ok && json && json.ok === true) return sanitizeDesktopState(json.result);
      if (res.status >= 500 && attempt < retries) { await sleep(300 * (attempt + 1)); continue; }
      return null;
    } catch {
      if (attempt < retries) { await sleep(300 * (attempt + 1)); continue; }
      return null;
    }
  }
  return null;
}

// 串行队列：启动握手与后续状态回传按顺序发出，避免旧值后到覆盖新值。
let desktopSyncChain = Promise.resolve();
function queueDesktopSync(task) {
  const run = desktopSyncChain.then(task, task);
  desktopSyncChain = run.catch(() => {});
  return run;
}

function clearSyncedDirty(result, locked = null) {
  if (!result) return;
  const cur = currentAppearance();
  const lockedKeys = locked instanceof Set ? locked
    : Array.isArray(locked) ? new Set(locked)
      : locked && typeof locked === 'object' ? new Set(Object.keys(locked).filter((k) => locked[k])) : new Set();
  for (const key of ['opacity', 'size', 'dock']) {
    if (lockedKeys.has(key)) continue;
    if (localDirty[key] && result[key] === cur[key]) delete localDirty[key];
  }
}

function filterStaleAppearance(incoming, revs) {
  const clean = appearanceRevs(revs);
  const filtered = incoming && typeof incoming === 'object' ? { ...incoming } : {};
  for (const key of ['opacity', 'size', 'dock']) {
    // 本地编辑尚未确认，先按操作顺序与桥端合并，不让缓存的 SSE 把它改回去。
    if (localDirty[key] || (clean[key] !== undefined && clean[key] < controllerAppearanceRev[key])) delete filtered[key];
  }
  return { filtered, clean };
}

function syncAppearance(mode = 'update') {
  if (!BRIDGE_URL) return Promise.resolve(null);
  const token = handshakeSeq;
  return queueDesktopSync(async () => {
    if (!appearanceLive || token !== handshakeSeq) return null;
    const sent = currentAppearance();
    const edits = { ...localDirty };
    const result = await requestDesktopState(mode, sent, { revs: controllerAppearanceRev });
    if (token !== handshakeSeq) return null;
    if (!result) {
      if (Object.keys(localDirty).length) scheduleAppearanceHandshakeRetry();
      return null;
    }
    const corrected = {};
    let retry = false;
    for (const key of ['opacity', 'size', 'dock']) {
      const rev = result.appearanceRev?.[key];
      if (rev !== undefined && rev < controllerAppearanceRev[key]) {
        // 若收到更新的 SSE 时正等待本地编辑回执，再用原操作时刻确认一次。
        if (edits[key] && localDirty[key] === edits[key]) retry = true;
        continue;
      }
      if (edits[key] && localDirty[key] === edits[key]) {
        delete localDirty[key];
        if (sent[key] !== result[key]) corrected[key] = result[key];
      } else if (sent[key] !== result[key]) {
        // 不提前确认尚未经过渲染页的 AI 新指令。
        continue;
      }
      if (rev !== undefined) mergeControllerRevs({ [key]: rev });
    }
    if (Object.keys(corrected).length) {
      adoptAppearancePatch(corrected);
      sendAppearance();
      // 拖动或顶飞过程中可能无法切换，回报实际结果，不重复发起本地编辑。
      if (Object.keys(appearanceDiff(currentAppearance(), corrected)).length) retry = true;
    }
    if (retry) syncAppearance();
    return result;
  });
}

// 任何实际外观变化后：先让渲染页按实际值显示，再回传控制桥（失败安静处理）。
function publishAppearance(extra = {}) {
  sendAppearance(extra);
  if (!silentSync) syncAppearance('update');
}

function applyOpacityValue(value) {
  const next = validOpacity(value);
  if (next === null) return false;
  if (persisted.opacity !== next) savePersisted({ opacity: next });
  return true;
}

/** 吸附会话的普通桌宠居所：以当前 baseBounds 为中心，头部夹在屏幕工作区内。 */
function dockHomeFor(bounds) {
  const area = screen.getDisplayMatching(bounds).workArea;
  const ordinary = computeTransformStage(bounds, activeTransform, headBox, presetActive);
  return { ...bounds, ...clampPosition(bounds.x, bounds.y, area, ordinary.head) };
}

function canToggleDock() {
  // 吸附飞行中不允许切换；隐藏等待期间可直接退出吸附（leaveDock 会恢复显示）。
  return !drag && !grip && !(dock && dock.flying);
}

// 把控制桥确认的外观差异应用到主进程（含握手合并与最终同步校正）；这些值来自控制桥，不算本地新操作。
function adoptAppearancePatch(diff) {
  if (!diff || typeof diff !== 'object' || !Object.keys(diff).length) return;
  const wasSilent = silentSync;
  const wasRemote = applyingRemoteAppearance;
  silentSync = true;
  applyingRemoteAppearance = true;
  try {
    if (diff.opacity !== undefined) applyOpacityValue(diff.opacity);
    if (diff.size !== undefined) setWindowWidth(diff.size, { silent: true });
    if (diff.dock === true && !dock) startDock();
    else if (diff.dock === false && dock && canToggleDock()) leaveDock();
  } finally {
    silentSync = wasSilent;
    applyingRemoteAppearance = wasRemote;
  }
  const after = currentAppearance();
  for (const key of ['opacity', 'size', 'dock']) {
    if (diff[key] !== undefined && after[key] === diff[key]) delete localDirty[key];
  }
}

// 渲染页在控制桥 SSE 中看到的外观差异：逐字段严格校验后应用，并以实际值回执（含被拒绝/过期的情况）。
// revs 是这次 SSE 状态的外观版本号：apply 按版本过滤过期字段；应用（或拒绝后校正）都回传实际值并带上请求 token。
function applyAppearancePatch(incoming, revs = null, requestToken = null) {
  const { filtered, clean } = filterStaleAppearance(incoming, revs);
  const patch = appearanceDiff(currentAppearance(), filtered);
  if (!Object.keys(patch).length) {
    mergeControllerRevs(clean);
    sendAppearance({ requestToken });
    return currentAppearance();
  }
  const wasSilent = silentSync;
  const wasRemote = applyingRemoteAppearance;
  silentSync = true;
  applyingRemoteAppearance = true;
  try {
    if (patch.opacity !== undefined) applyOpacityValue(patch.opacity);
    if (patch.size !== undefined) setWindowWidth(patch.size, { silent: true });
    if (patch.dock !== undefined) {
      if (patch.dock) { if (!dock) startDock(); }
      else if (dock && canToggleDock()) leaveDock();
    }
  } finally {
    silentSync = wasSilent;
    applyingRemoteAppearance = wasRemote;
  }
  mergeControllerRevs(clean);
  publishAppearance({ requestToken });
  return currentAppearance();
}

// 启动/重连握手：桌宠先报告本机持久化状态，控制器只回填 AI 尚未明确设置过的字段；随后应用、静默 update 并确认版本，
// 全部成功后才允许渲染页合并期间收到的新版本。失败时保持本地外观并定时重试。
let handshakeSeq = 0;
function scheduleAppearanceHandshakeRetry() {
  if (handshakeRetryTimer || !BRIDGE_URL) return;
  handshakeRetryTimer = setTimeout(() => {
    handshakeRetryTimer = null;
    requestAppearanceHandshake();
  }, 1200);
  handshakeRetryTimer.unref?.();
}

function requestAppearanceHandshake() {
  if (handshakeRetryTimer) { clearTimeout(handshakeRetryTimer); handshakeRetryTimer = null; }
  if (!BRIDGE_URL) { appearanceLive = true; sendAppearance({ reason: 'handshake-live' }); return; }
  const token = ++handshakeSeq;
  // 握手期间渲染页只按本机实际外观显示，暂存但不执行 SSE 外观字段。
  appearanceLive = false;
  sendAppearance({ reason: 'handshake-pending' });
  queueDesktopSync(async () => {
    const sent = currentAppearance();
    const result = await requestDesktopState('hello', sent, { retries: 2 });
    if (!canReleaseAppearanceGate(token, handshakeSeq)) return;
    if (!result) {
      appearanceLive = false;
      sendAppearance({ reason: 'handshake-failed' });
      scheduleAppearanceHandshakeRetry();
      return;
    }
    if (result.instanceId && result.instanceId !== controllerInstance) resetControllerRevs();
    controllerInstance = result.instanceId ?? null;
    mergeControllerRevs(result.appearanceRev);
    // 握手期间先保留用户的本地选择（含改过又改回原值），等 update 按双方操作时刻确认先后。
    const locked = {};
    for (const key of ['opacity', 'size', 'dock']) { if (localDirty[key]) locked[key] = true; }
    const diff = helloAppearancePatch(sent, currentAppearance(), result, locked);
    adoptAppearancePatch(diff);
    if (!canReleaseAppearanceGate(token, handshakeSeq)) return;
    // 握手最后必须把当前实际值（含握手期间本地修改）同步给控制桥；同步失败继续重试，不打开闸门。
    // 记录请求发出时的值、字段版本与本地操作纪元：响应延迟期间 AI 新指令（渲染页缓存后放行合并）
    // 和本地新操作都必须保留，旧响应不能覆盖请求发出后才发生的本地修改。
    const sentUpdate = currentAppearance();
    const sentUpdateEpochs = { ...localEpoch };
    const sentUpdateRevs = { ...controllerAppearanceRev };
    const synced = await requestDesktopState('update', sentUpdate, { revs: sentUpdateRevs });
    if (!canReleaseAppearanceGate(token, handshakeSeq)) return;
    if (!synced) {
      appearanceLive = false;
      sendAppearance({ reason: 'handshake-failed' });
      scheduleAppearanceHandshakeRetry();
      return;
    }
    const changedDuringUpdate = appearanceFieldsChangedSince(sentUpdateEpochs, localEpoch);
    mergeControllerRevs(synced.appearanceRev);
    // 若 hello 与本步之间 AI 又改了外观，update 会因版本号过期被拒绝；以控制器返回的最新状态为准并落回桌宠，
    // 但请求发出后用户又改过的字段锁定为本地值，等待渲染页同轮放行后的 SSE/pending 或队列内回传继续同步。
    const latestDiff = handshakeUpdatePatch(sentUpdate, currentAppearance(), synced, changedDuringUpdate);
    adoptAppearancePatch(latestDiff);
    clearSyncedDirty(synced, changedDuringUpdate);
    appearanceLive = true;
    sendAppearance({ reason: 'handshake-live' });
    // 握手末尾仍在拖动或顶飞时，大小和吸附可能没有执行。按最新版本回报实际值。
    if (Object.keys(appearanceDiff(currentAppearance(), latestDiff)).length) syncAppearance();
  });
}

function startAppearanceHandshake() {
  requestAppearanceHandshake();
}

function setTopmost(flag) {
  if (!win || win.isDestroyed()) return;
  win.setAlwaysOnTop(Boolean(flag), 'floating');
  savePersisted({ alwaysOnTop: Boolean(flag) });
}

function setWindowWidth(value, { silent = false } = {}) {
  if (!win || win.isDestroyed() || !baseBounds) return false;
  const width = validSize(value);
  if (width === null) return false;
  // 拖拽/呆毛牵引/吸附顶飞期间不改变尺寸；拒绝后仍回报实际值让控制桥校正。
  if (drag || grip || (dock && dock.flying)) {
    if (!silent) publishAppearance();
    return false;
  }
  if (baseBounds.width === width) {
    // 用户再次点选当前大小也属于明确选择，可能刚好在等待另一条尺寸指令。
    if (!silent && !applyingRemoteAppearance) { markLocalDirty('size'); publishAppearance(); }
    return true;
  }
  // 记录菜单操作发生的时刻，窗口重排与写盘的耗时不参与排序。失败时不提交编辑。
  const editedAt = !silent && !applyingRemoteAppearance ? desktopTick() : null;
  const previous = baseBounds;
  const { width: w, height: h } = windowSize(width);
  const cx = previous.x + previous.width / 2;
  const cy = previous.y + previous.height / 2;
  const next = { x: Math.round(cx - w / 2), y: Math.round(cy - h / 2), width: w, height: h };
  if (dock) {
    // 吸附期间只更新 baseBounds 与吸附会话的居所，不把吸附窗口位置写进普通桌宠位置。
    baseBounds = next;
    let accepted = false;
    syncingDockSize = true;
    try { accepted = dock.resize(dockHomeFor(next)); }
    finally { syncingDockSize = false; }
    if (!accepted) {
      baseBounds = previous;
      if (!silent) publishAppearance();
      return false;
    }
  } else baseBounds = next;
  applyTransformGeometry();
  saveBaseState();
  if (!silent) {
    if (editedAt !== null) markLocalDirty('size', editedAt);
    publishAppearance();
  }
  return true;
}

function moveToDefaultCorner() {
  if (!win || win.isDestroyed() || !baseBounds) return;
  const pos = defaultPosition(baseBounds.width, baseBounds.height);
  baseBounds.x = pos.x;
  baseBounds.y = pos.y;
  applyTransformGeometry();
  saveBaseState();
}

// 先放到新窗沿，再无焦点地显示。退出或跟随组件异常时同样不能遗留隐形桌宠。
function resumeDockWindow() {
  if (!hiddenForDock || stage.dock === 'hidden') return;
  hiddenForDock = false;
  win.showInactive();
  bubble?.suspend(false);
}

// 吸附期间保持舞台和贴图尺寸不变。只在阶段或可见裁线变化时通知渲染层。
function presentDock(frame) {
  if (!dock || !win || win.isDestroyed()) return;
  if (stage.dock !== frame.phase && stage.dock) dockPress?.cancel();
  if (dock.flying && stage.dock !== frame.phase) {
    if (!dock.hideOnMaximize) watcher?.stop();
    bubble?.suspend(true);
  }
  const hidden = frame.phase === 'hidden';
  if (hidden) {
    hiddenForDock = true;
    mouseRouting.flight();
    win.hide();
  }
  // 吸附期间改大小时，stage 可能还没跟上 baseBounds：不能用旧 stageWidth/stageHeight 设置窗口 bounds。
  const staleStage = !baseBounds || stage.baseWidth !== baseBounds.width || stage.baseHeight !== baseBounds.height;
  if (!stage.dock || updating || staleStage) {
    pendingGeometry = true;
    if (!updating && !syncingDockSize) applyTransformGeometry();
    return;
  }
  if (dock.flying) {
    const crop = Math.max(0, frame.screenTop - frame.y);
    mouseRouting.flight(crop && screen.getAllDisplays().some(d => d.bounds.y < frame.screenTop) ? crop : 0);
  }
  if (stage.dock !== frame.phase || stage.dockCut !== frame.cut) {
    if (stage.dock !== frame.phase && !dock.flying && !hidden) mouseRouting.reset();
    stage = { ...stage, dock: frame.phase, dockCut: frame.cut, revision: ++revision };
    win.webContents.send('pet:stage-layout', stage);
  }
  if (hidden) return;
  win.setBounds({ x: frame.x, y: frame.y, width: stage.stageWidth, height: stage.stageHeight }, false);
  resumeDockWindow();
}

function leaveDock(pulled = false) {
  if (!dock) return;
  if (!applyingRemoteAppearance) markLocalDirty('dock');
  // 监视进程异常或显示器拔出时，等待状态下的普通拖动也必须结束。
  if (drag) stopDrag(true);
  const wasHidden = hiddenForDock;
  hiddenForDock = false;
  dock.stop();
  if (watcher) dockPress.retire(watcher,pulled);
  dock = watcher = null;
  if (!win || win.isDestroyed()) {
    // 窗口关闭/退出时也把实际 dock=false 回传（不可达安静失败），避免下次启动沿用旧吸附标记。
    publishAppearance();
    return;
  }
  geometrySettleUntil = Date.now() + 300;
  win.setFocusable(focusableBeforeDock);
  win.setAlwaysOnTop(persisted.alwaysOnTop, 'floating');
  if (!pulled) {
    applyTransformGeometry();
    bubble?.suspend(false);
    // 从最大化/全屏暂时隐藏中直接退出吸附（例如 AI 关闭窗口吸附）时恢复普通桌宠显示。
    if (wasHidden) win.showInactive();
  }
  publishAppearance();
}

function startDock() {
  if (process.platform !== 'win32' || dock || drag || grip || !win || win.isDestroyed() || !baseBounds) return false;
  if (!applyingRemoteAppearance) markLocalDirty('dock');
  const fail = () => {
    if (!dock || dock !== session) return;
    leaveDock();
    if (win && !win.isDestroyed()) dialog.showMessageBox(win, {
      type: 'warning', title: '鲸鱼娘', message: '无法启动 Windows 窗口跟随，已恢复普通桌宠。',
      detail: '请检查系统 .NET Framework 是否可用，以及系统是否允许运行本地窗口跟随组件。',
    });
  };
  activeTransform = normalizeTransform();
  presetActive = false;
  headBox = headBoxForPose();
  const home = dockHomeFor(baseBounds);
  const session = dock = createDockSession({
    home, screen, ratio: persisted.dockRatio, cut: persisted.dockCut,
    hideOnMaximize: persisted.hideOnMaximize, present: presentDock,
    requestSpace: (id, space) => watcher?.requestSpace(id, space),
    complete: () => leaveDock(),
  });
  focusableBeforeDock = win.isFocusable();
  // 点击角色时前台仍属于应用。退出后恢复进入前的置顶与焦点设置。
  win.setAlwaysOnTop(true, 'floating');
  if (win.isFocused()) win.blur();
  win.setFocusable(false);
  applyTransformGeometry();
  try {
    const handle = watcher = watchForeground(app.getPath('userData'), sample => {
      if (dock !== session) return;
      // 失去按键捕获时，旧的拖动计时器不能阻止最大化切换，也不能再采样屏幕上的新位置。
      if (drag?.slide && (sample.maximized || sample.fullscreen)) stopDrag(true);
      session.receive(sample);
    }, fail, id => dockPress.release(id));
    closingWatchers.add(handle.closed);
    handle.closed.finally(() => {
      closingWatchers.delete(handle.closed);
      dockPress.watcherClosed(handle);
    });
  } catch { fail(); }
  if (dock === session) publishAppearance();
  return dock === session;
}

function dockMenu() {
  if (process.platform !== 'win32') return [];
  const label = dock?.frame.phase === 'waiting' ? '吸附前台窗口（等待中）' : '吸附前台窗口';
  const choices = [[.12, '偏左'], [.5, '居中'], [.88, '偏右']];
  return [
    { label, type: 'checkbox', checked: !!dock, enabled: !drag && !grip && !dock?.flying,
      click: () => dock ? leaveDock() : startDock() },
    { label: '吸附位置', enabled: !drag && !dock?.flying, submenu: [
      ...choices.map(([value, name]) => ({
        label: name, type: 'checkbox', checked: Math.abs(persisted.dockRatio - value) < .001,
        click: () => { dock?.setRatio(value); savePersisted({ dockRatio: value }); },
      })),
      { type: 'separator' },
      { label: '恢复半身高度', enabled: persisted.dockCut !== WAIST || dock?.frame.cut < WAIST,
        click: () => { dock?.restoreHeight(); savePersisted({ dockCut: WAIST }); } },
      { label: '揪呆毛后继续跟随', type: 'checkbox', checked: persisted.keepDockOnPull,
        click: item => savePersisted({ keepDockOnPull: item.checked }) },
      { label: '最大化或全屏时暂时隐藏', type: 'checkbox', checked: persisted.hideOnMaximize,
        click: item => {
          dock?.setHideOnMaximize(item.checked);
          savePersisted({ hideOnMaximize: item.checked });
        } },
      { type: 'separator' },
      { label: '左键按头上下拖，可停在只露呆毛', enabled: false },
      { label: persisted.keepDockOnPull ? '揪呆毛松手后弹回，至少露出头顶' : '揪呆毛可直接拉出桌宠', enabled: false },
      { label: persisted.hideOnMaximize ? '还原或切到普通窗口后继续跟随' : '最大化或全屏后落回桌面', enabled: false },
      { label: '靠近屏幕顶部自动降低露出高度，最少露出呆毛', enabled: false },
    ] },
  ];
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
    enabled: !dock || !['spin', 'jump'].includes(m.id),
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
    checked: sizePresetChecked(currentWidth, s.width),
    click: () => setWindowWidth(s.width),
  }));
  // 透明度档位：AI 也可设置档位之间的任意值，此时子菜单均不勾选。
  const opacities = OPACITY_LEVELS.map((level) => ({
    label: `${Math.round(level * 100)}%`,
    type: 'radio',
    checked: opacityLevelChecked(persisted.opacity, level),
    click: () => {
      const at = desktopTick();
      if (applyOpacityValue(level)) { markLocalDirty('opacity', at); publishAppearance(); }
    },
  }));
  const sizeLocked = Boolean(drag) || Boolean(grip) || Boolean(dock?.flying);
  return Menu.buildFromTemplate([
    { label: '置顶显示', type: 'checkbox', checked: alwaysOnTop, enabled: !dock, click: () => setTopmost(!win.isAlwaysOnTop()) },
    ...dockMenu(),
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
    { label: '视角', enabled: !dock, submenu: cleanViews },
    { label: '姿态动画', enabled: !dock, submenu: sequences },
    { type: 'separator' },
    { label: '透明度', submenu: opacities },
    { label: '大小', enabled: !sizeLocked, submenu: sizes },
    { label: '回到右下角', enabled: !dock, click: () => moveToDefaultCorner() },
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
  mouseRouting = attachMouseRouting(win,screen,() => stage);
  if (process.platform === 'win32') dockPress = attachDockPress(win,screen,mouseRouting,() =>
    dock && !dock.flying && !hiddenForDock && (stage.dock === 'perch' || stage.dock === 'waiting') ? watcher : null);
  if (process.connected) bubble = attachBubble(win, __dirname, () => {
    if (stage.dock !== 'perch') return gripHead || stage.head;
    const bottom = Math.min(stage.head.bottom, dockSeam(stage.baseHeight, stage.dockCut));
    return { ...stage.head, bottom };
  }, persisted.bubbles);
  win.loadFile(join(__dirname, 'pet.html'), { query: BRIDGE_URL ? { bridge: BRIDGE_URL } : {} });
  win.once('ready-to-show', () => {
    applyTransformGeometry();
    win.show();
    if (process.platform === 'win32') {
      try { transition = createRotationBuffer(win); }
      catch (err) { console.warn('无法初始化旋转缓冲', err); }
    }
  });
  // 禁止页面跳转 / 弹新窗（页面只加载本地插件文件）
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.on('move', () => {
    if (dock || applyingGeometry || updating || Date.now() < geometrySettleUntil || drag || stage.grip || stage.padded || transformActive() || !baseBounds || !win || win.isDestroyed()) return;
    const b = win.getBounds();
    baseBounds.x = b.x; baseBounds.y = b.y;
    saveBaseState();
  });
  win.on('resize', () => {
    if (dock || applyingGeometry || updating || Date.now() < geometrySettleUntil || drag || stage.grip || stage.padded || transformActive() || !baseBounds || !win || win.isDestroyed()) return;
    const cb = win.getContentBounds();
    baseBounds = { x: cb.x, y: cb.y, width: cb.width, height: cb.height };
    saveBaseState();
  });
  win.on('closed', () => { transition = null; win = null; stopDrag(true); leaveDock(); });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win && !win.isDestroyed()) {
      if (dock) { if (!hiddenForDock) win.showInactive(); return; }
      win.show();
      win.focus();
    }
  });

  ipcMain.on('pet:ready', (_e, data) => {
    sendAction({ type: 'layered-inertia', value: persisted.layeredInertia });
    startAppearanceHandshake();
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
  ipcMain.on('pet:apply-appearance', (_e, patch, revs, requestToken) => {
    if (patch && typeof patch === 'object') applyAppearancePatch(patch, revs, requestToken);
  });
  ipcMain.on('pet:appearance-revs', (_e, revs) => { mergeControllerRevs(revs); });
  // 控制桥 SSE 首次连上或断线重连：重置外观版本并重新握手，避免桥端默认值覆盖本机持久化外观。
  ipcMain.on('pet:bridge-connected', () => { resetControllerRevs(); requestAppearanceHandshake(); });
  ipcMain.on('pet:get-layout', (e) => { e.returnValue = stage; });
  ipcMain.on('pet:transform', (_e, t) => {
    if (!baseBounds || dock) return;
    activeTransform = normalizeTransform(t);
    presetActive = Boolean(t?.preset);
    headBox = headBoxForPose(t?.view, t?.sequence, t?.preset);
    applyTransformGeometry();
  });
  ipcMain.on('pet:drag-start', (_e, info) => startDrag(info));
  ipcMain.on('pet:drag-end', (_e, cancelled) => stopDrag(cancelled === true));
  ipcMain.on('pet:grip-head', (_e, head) => {
    if (!bubble || !grip || !head || ![head.left,head.top,head.right,head.bottom].every(Number.isFinite)) return;
    gripHead = head;
    bubble.place();
  });
  ipcMain.on('pet:grip-end', endGrip);
  ipcMain.on('pet:open-menu', () => {
    if (!win || win.isDestroyed() || dock?.flying) return;
    dockPress?.cancel();
    const menu = buildMenu();
    menu.popup({ window: win });
  });
  // 仅隔离 E2E 使用：按 label 路径触发真实右键菜单模板条目的 click 处理器，验证本地菜单操作与握手竞态。
  if (process.env.WHALE_DESKTOP_TEST_MENU === '1') {
    ipcMain.handle('pet:test-menu-click', (_e, labels) => {
      if (!Array.isArray(labels) || !labels.length) return false;
      let items = buildMenu().items;
      let target = null;
      for (const label of labels) {
        target = items.find((item) => item && item.label === label) || null;
        if (!target) return false;
        items = target.submenu?.items || [];
      }
      if (!target || typeof target.click !== 'function') return false;
      target.click(target, win, {});
      return true;
    });
  }

  app.whenReady().then(() => {
    loadPersisted();
    createWindow();
    writeInstanceRecord();
    screen.on('display-metrics-changed', () => dock ? dock.refresh() : applyTransformGeometry());
    screen.on('display-removed', () => dock ? leaveDock() : applyTransformGeometry());
  });

  app.on('before-quit', () => {
    dockPress?.cancel();
    if (handshakeRetryTimer) { clearTimeout(handshakeRetryTimer); handshakeRetryTimer = null; }
    stopDrag();
    dock?.stop();
    watcher?.stop();
    saveBaseState();
    removeInstanceRecord();
  });
  app.on('will-quit', event => {
    if (!closingWatchers.size) return;
    event.preventDefault();
    Promise.all([...closingWatchers]).then(() => app.quit());
  });
  app.on('window-all-closed', () => {
    removeInstanceRecord();
    app.quit();
  });
}
