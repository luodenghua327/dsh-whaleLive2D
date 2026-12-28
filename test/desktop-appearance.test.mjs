import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  OPACITY_SPEC, SIZE_SPEC, OPACITY_LEVELS, roundOpacity, validOpacity, validSize,
  normalizeOpacity, normalizeSize, opacityLevelChecked, sizePresetChecked,
  appearanceSnapshot, appearanceDiff, helloAppearancePatch, buildDesktopStateBody, canReleaseAppearanceGate,
} from '../desktop/appearance.mjs';
import { createDockSession } from '../desktop/dock-session.mjs';
import { dockSeam, perchPosition, visibleCut, windowEdge, WAIST } from '../desktop/window-dock.mjs';
import { parseWindowSample } from '../desktop/windows-focus.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const read = (name) => readFileSync(join(HERE, '..', name), 'utf8');

// ---------- 外观规格 / 校验 / 菜单匹配 / 差异 ----------

test('外观规格与控制器共享同一份范围与默认值', () => {
  assert.equal(OPACITY_SPEC.min, 0.2);
  assert.equal(OPACITY_SPEC.max, 1);
  assert.equal(OPACITY_SPEC.default, 1);
  assert.equal(SIZE_SPEC.min, 180);
  assert.equal(SIZE_SPEC.max, 640);
  assert.equal(SIZE_SPEC.default, 360);
  assert.deepEqual([...OPACITY_LEVELS], [1, 0.9, 0.8, 0.7, 0.6, 0.5]);
});

test('透明度严格校验、三位小数取整，非法值不静默夹取', () => {
  assert.equal(validOpacity(1), 1);
  assert.equal(validOpacity(0.2), 0.2);
  assert.equal(validOpacity(0.5), 0.5);
  assert.equal(validOpacity(0.6666), roundOpacity(0.6666));
  assert.equal(validOpacity(0.6666), 0.667);
  for (const bad of [0.199, 0.1, 1.001, 2, -1, NaN, Infinity, '0.5', null, undefined, {}, [], true]) {
    assert.equal(validOpacity(bad), null, `应拒绝 ${String(bad)}`);
  }
  assert.equal(normalizeOpacity('bad'), 1);
  assert.equal(normalizeOpacity(0.199), 1);
  assert.equal(normalizeOpacity(0.42), 0.42);
  assert.equal(normalizeOpacity(0.7, 0.9), 0.7);
});

test('显示宽度接受 180–640 任意整数像素，非法值回退默认', () => {
  for (const ok of [180, 200, 333, 360, 450, 639, 640]) assert.equal(validSize(ok), ok);
  assert.equal(validSize(333.6), 334);
  assert.equal(validSize(640.4), 640);
  for (const bad of [179, 179.4, 640.6, 641, 0, -360, NaN, Infinity, '360', null, undefined, {}, true]) {
    assert.equal(validSize(bad), null, `应拒绝 ${String(bad)}`);
  }
  assert.equal(normalizeSize(undefined), 360);
  assert.equal(normalizeSize(1000), 360);
  assert.equal(normalizeSize(280), 280);
  assert.equal(normalizeSize(500), 500);
});

test('右键菜单：透明度档位与大小预设按当前实际值勾选，非档位/非预设均不勾选', () => {
  assert.equal(opacityLevelChecked(1, 1), true);
  assert.equal(opacityLevelChecked(0.9, 0.9), true);
  assert.equal(opacityLevelChecked(0.5, 0.5), true);
  assert.equal(opacityLevelChecked(0.7, 0.6), false);
  assert.equal(opacityLevelChecked(0.73, 0.7), false);
  assert.equal(opacityLevelChecked(0.73, 0.8), false);
  assert.equal(opacityLevelChecked(NaN, 1), false);
  for (const width of [280, 360, 450]) {
    for (const preset of [280, 360, 450]) {
      assert.equal(sizePresetChecked(width, preset), width === preset);
    }
  }
  for (const preset of [280, 360, 450]) assert.equal(sizePresetChecked(333, preset), false);
  assert.equal(sizePresetChecked(undefined, 360), false);
});

test('appearanceSnapshot 收敛非法值，appearanceDiff 只保留出现且合法且实际变化的字段', () => {
  assert.deepEqual(appearanceSnapshot({ opacity: 0.8, size: 420, dock: true }), { opacity: 0.8, size: 420, dock: true });
  assert.deepEqual(appearanceSnapshot({ opacity: 9, size: 'x', dock: 'yes' }), { opacity: 1, size: 360, dock: false });
  assert.deepEqual(appearanceSnapshot(null), { opacity: 1, size: 360, dock: false });

  const current = { opacity: 1, size: 360, dock: false };
  assert.deepEqual(appearanceDiff(current, { opacity: 0.5, size: 360, dock: true }), { opacity: 0.5, dock: true });
  assert.deepEqual(appearanceDiff(current, { size: 480 }), { size: 480 });
  assert.deepEqual(appearanceDiff(current, { opacity: 0.5, size: '480', dock: 'true' }), { opacity: 0.5 });
  assert.deepEqual(appearanceDiff(current, { opacity: 5, size: 999, dock: 1 }), {});
  assert.deepEqual(appearanceDiff(current, null), {});
  // 渲染页 patch 与控制器状态使用同一套严格校验：越界字段直接忽略，不夹取。
  assert.deepEqual(appearanceDiff({ opacity: 0.8, size: 420, dock: true }, { opacity: 0.2, size: 180, dock: false }),
    { opacity: 0.2, size: 180, dock: false });
  assert.deepEqual(appearanceDiff({ opacity: 0.8, size: 420, dock: true }, { opacity: 0.1001 }), {});
});

test('启动握手合并：采纳控制器返回的合法差异，但不覆盖握手期间本地新改的字段', () => {
  const sent = { opacity: 1, size: 360, dock: false };
  // 控制器保留了 AI 在桌宠未启动时设置的 size=410，其余字段采纳桌宠持久化值。
  assert.deepEqual(
    helloAppearancePatch(sent, { opacity: 1, size: 360, dock: false }, { opacity: 0.7, size: 410, dock: true }),
    { opacity: 0.7, size: 410, dock: true },
  );
  // 握手期间本地把大小改成 500：旧响应里的 size 不再应用，其余字段照常采纳。
  assert.deepEqual(
    helloAppearancePatch(sent, { opacity: 1, size: 500, dock: false }, { opacity: 0.7, size: 410, dock: true }),
    { opacity: 0.7, dock: true },
  );
  // 本地已改过 dock 时不回退。
  assert.deepEqual(
    helloAppearancePatch(sent, { opacity: 1, size: 360, dock: true }, { opacity: 1, size: 360, dock: false }),
    {},
  );
  // 控制器与本地一致或返回非法值时不产生应用项。
  assert.deepEqual(helloAppearancePatch(sent, sent, { opacity: 1, size: 360, dock: false }), {});
  assert.deepEqual(helloAppearancePatch(sent, sent, { opacity: 5, size: '410', dock: 'yes' }), {});
  assert.deepEqual(helloAppearancePatch(sent, sent, null), {});
});

test('断线重连：桥端全新默认状态经 hello 合并后不覆盖本机持久化外观，较旧握手不能提前开闸', () => {
  // 桌宠本机持久化 0.7 / 500 / true；控制桥刚重启，控制器是全新默认 1 / 360 / false。
  const local = { opacity: 0.7, size: 500, dock: true };
  const freshController = { opacity: 1, size: 360, dock: false };
  // 桥收到 hello 后按契约回填未触碰字段并返回合并结果 = 本机实际值，桌宠不需要应用任何改动。
  const merged = { ...local };
  assert.deepEqual(helloAppearancePatch(local, local, merged), {});
  // 若此时错误地把控制器全新默认值当握手结果应用，差异会是三项——这正是必须由 live 闸门挡住的情况。
  assert.deepEqual(appearanceDiff(local, freshController), freshController);
  // 桥端控制器有 AI 在桌宠离线期间明确设置的值（如 size 410 touched）：握手结果里的该字段应被应用。
  assert.deepEqual(helloAppearancePatch(local, local, { ...local, size: 410 }), { size: 410 });
  // 队列中多次握手：只有最新一次（token === latest）可以放行渲染页，较早排队的不能提前开闸。
  assert.equal(canReleaseAppearanceGate(1, 1), true);
  assert.equal(canReleaseAppearanceGate(1, 2), false);
  assert.equal(canReleaseAppearanceGate(2, 2), true);
  assert.equal(canReleaseAppearanceGate(3, 2), false);
});

test('控制桥请求体：hello/update 模式与归一化字段', () => {
  assert.deepEqual(buildDesktopStateBody('hello', { opacity: 0.7, size: 500, dock: true }),
    { mode: 'hello', opacity: 0.7, size: 500, dock: true });
  assert.deepEqual(buildDesktopStateBody('update', { opacity: 1, size: 360, dock: false }),
    { mode: 'update', opacity: 1, size: 360, dock: false });
  // 非法模式不会伪造 hello 握手，按 update 回传实际值。
  assert.equal(buildDesktopStateBody('reset', { opacity: 1, size: 360, dock: false }).mode, 'update');
  assert.deepEqual(buildDesktopStateBody('update', { opacity: 99, size: -1, dock: 1 }),
    { mode: 'update', opacity: 1, size: 360, dock: false });
});

// ---------- 吸附会话 resize（吸附中调整显示大小） ----------

const DISPLAY = Object.freeze({
  bounds: { x: 0, y: 0, width: 1920, height: 1080 },
  workArea: { x: 0, y: 0, width: 1920, height: 1040 },
  scaleFactor: 1,
});
const HOME = Object.freeze({ x: 126, y: 91, width: 360, height: 640 });
const normal = parseWindowSample('1 270 504 1270 816 0 0 1920 1080 0');

function setup(cut = WAIST, hideOnMaximize = false) {
  let now = 0;
  const frames = [], requests = [], events = new Map();
  const add = (fn, ms, period) => { events.set(fn, { at: now + ms, period }); return fn; };
  const clock = {
    performance: { now: () => now },
    setTimeout: (fn, ms) => add(fn, ms, 0), clearTimeout: (fn) => events.delete(fn),
    setInterval: (fn, ms) => add(fn, ms, ms), clearInterval: (fn) => events.delete(fn),
  };
  const session = createDockSession({
    home: HOME, ratio: 0.5, cut, hideOnMaximize, clock,
    screen: { screenToDipPoint: (p) => p, getDisplayNearestPoint: () => DISPLAY, getDisplayMatching: () => DISPLAY },
    present: (frame) => frames.push(frame), requestSpace: (...args) => requests.push(args), complete: () => {},
  });
  return {
    session, frames, requests,
    get pending() { return events.size; },
    step(ms) {
      const stop = now + ms;
      while (events.size) {
        const [fn, e] = [...events].sort((a, b) => a[1].at - b[1].at)[0];
        if (e.at > stop) break;
        now = e.at;
        if (!e.period) events.delete(fn);
        else e.at += e.period;
        fn();
      }
      now = stop;
    },
  };
}

const scaled = (width) => ({ width, height: Math.round(width * 16 / 9) });

test('吸附会话 resize：贴窗沿时保留比例与露出裁线，按新尺寸重新贴靠', () => {
  const a = setup(900), s = a.session;
  s.receive(normal);
  s.setRatio(0.75);
  assert.equal(s.frame.phase, 'perch');
  assert.equal(s.ratio, 0.75);
  assert.equal(s.cut, 900);

  const nextHome = { x: 180, y: 120, ...scaled(450) };
  assert.equal(s.resize(nextHome), true);
  assert.equal(s.ratio, 0.75);
  assert.equal(s.cut, 900);
  assert.equal(s.frame.phase, 'perch');

  const edge = windowEdge(normal, DISPLAY);
  const pos = perchPosition(nextHome, edge, 0.75, 900);
  if (pos.needsRoom) {
    // 变高后顶部空间不足：先按可见裁线贴住，再沿用原有流程申请净空。
    const line = visibleCut(nextHome, edge, 900);
    assert.deepEqual(s.frame, { phase: 'perch', x: pos.x, y: Math.round(edge.top) - dockSeam(nextHome.height, line), cut: line });
  } else {
    assert.deepEqual(s.frame, { phase: 'perch', x: pos.x, y: Math.round(edge.top) - dockSeam(nextHome.height, 900), cut: 900 });
  }
});

test('吸附会话 resize：缩小尺寸后仍按原水平比例贴窗沿，心算位置与窗沿接缝一致', () => {
  const a = setup(WAIST), s = a.session;
  s.receive(normal);
  s.setRatio(0.3);
  const nextHome = { x: 400, y: 300, ...scaled(240) };
  assert.equal(s.resize(nextHome), true);
  assert.equal(s.frame.phase, 'perch');
  assert.equal(s.frame.cut, WAIST);
  assert.equal(s.frame.y + dockSeam(nextHome.height, WAIST), Math.round(normal.top));
  const expect = perchPosition(nextHome, windowEdge(normal, DISPLAY), 0.3, WAIST);
  assert.equal(s.frame.x, expect.x);
  assert.equal(expect.needsRoom, false);
  assert.equal(s.ratio, 0.3);
});

test('吸附会话 resize：点击自己或没有可用窗口时也更新落在新居所的位置', () => {
  const a = setup(900), s = a.session;
  // 尚未跟随任何窗口：保持等待并移动到新居所。
  const waitingHome = { x: 10, y: 20, ...scaled(300) };
  assert.equal(s.resize(waitingHome), true);
  assert.deepEqual(s.frame, { phase: 'waiting', x: waitingHome.x, y: waitingHome.y });

  s.receive(normal);
  s.setRatio(0.35);
  s.receive({ kind: 'self' });
  const nextHome = { x: 200, y: 100, ...scaled(480) };
  assert.equal(s.resize(nextHome), true);
  const edge = windowEdge(normal, DISPLAY);
  const line = visibleCut(nextHome, edge, 900);
  const pos = perchPosition(nextHome, edge, 0.35, 900);
  assert.deepEqual(s.frame, { phase: 'perch', x: pos.x, y: Math.round(edge.top) - dockSeam(nextHome.height, line), cut: line });
});

test('吸附会话 resize：切换应用后无窗口时回到新居所等待', () => {
  const a = setup(WAIST), s = a.session;
  s.receive(normal);
  const nextHome = { x: 60, y: 80, ...scaled(320) };
  assert.equal(s.resize(nextHome), true);
  s.receive({ kind: 'none' });
  a.step(300);
  assert.deepEqual(s.frame, { phase: 'waiting', x: nextHome.x, y: nextHome.y });
});

test('吸附会话 resize：暂时隐藏期间保持隐藏，恢复后按新尺寸在原高度继续跟随', () => {
  const a = setup(760, true), s = a.session;
  s.receive(normal);
  s.setRatio(0.22);
  s.receive({ ...normal, top: 0, maximized: true, id: 2 });
  a.step(3100);
  assert.equal(s.frame.phase, 'hidden');
  const before = s.frame;
  const nextHome = { x: 40, y: 120, ...scaled(300) };
  assert.equal(s.resize(nextHome), true);
  assert.deepEqual(s.frame, { phase: 'hidden', x: nextHome.x, y: nextHome.y, cut: before.cut });
  assert.equal(s.ratio, 0.22);
  assert.equal(s.cut, 760);

  s.receive({ ...normal, id: 5 });
  a.step(1200);
  assert.equal(s.frame.phase, 'perch');
  assert.equal(s.ratio, 0.22);
  assert.equal(s.cut, 760);
  assert.equal(s.frame.y + dockSeam(nextHome.height, s.frame.cut), normal.top);
  // 恢复后的横向位置按新宽度与原有比例计算。
  assert.equal(s.frame.x, perchPosition(nextHome, windowEdge(normal, DISPLAY), 0.22, 760).x);
});

test('吸附会话 resize：拖动调节、顶飞与关闭后拒绝', () => {
  // 横向拖动中
  {
    const a = setup(WAIST), s = a.session;
    s.receive(normal);
    assert.equal(s.beginSlide(100, 200, 'slide'), true);
    const before = s.frame;
    assert.equal(s.resize({ x: 0, y: 0, ...scaled(400) }), false);
    assert.deepEqual(s.frame, before);
    s.endSlide();
    assert.equal(s.resize({ x: 0, y: 0, ...scaled(400) }), true);
  }
  // 顶飞/落回动画中
  {
    const a = setup(WAIST), s = a.session;
    s.receive(normal);
    s.receive({ ...normal, top: 0, maximized: true, id: 2 });
    a.step(80);
    assert.equal(s.frame.phase, 'push');
    const before = s.frame;
    assert.equal(s.resize({ x: 0, y: 0, ...scaled(400) }), false);
    assert.deepEqual(s.frame, before);
  }
  // 已关闭
  {
    const a = setup(WAIST), s = a.session;
    s.receive(normal);
    s.stop();
    assert.equal(s.resize({ x: 0, y: 0, ...scaled(400) }), false);
  }
  // 非法居所
  {
    const a = setup(WAIST), s = a.session;
    s.receive(normal);
    const before = s.frame;
    for (const bad of [null, undefined, {}, { x: 0, y: 0, width: 0, height: 100 }, { x: NaN, y: 0, width: 360, height: 640 },
      { x: 0, y: 0, width: -360, height: 640 }]) {
      assert.equal(s.resize(bad), false);
    }
    assert.deepEqual(s.frame, before);
  }
});

// ---------- 接线检查：确保 Electron 主进程 / 预加载 / 渲染页的接口没有脱节 ----------

test('主进程、预加载与渲染页通过控制桥与 appearance action 接线', () => {
  const main = read('desktop/main.mjs');
  const preload = read('desktop/preload.cjs');
  const page = read('desktop/pet.html');
  const dockSession = read('desktop/dock-session.mjs');

  // 透明度用画布 CSS opacity，不窗口级 setOpacity（避免与旋转缓冲交接冲突）。
  assert.match(page, /canvas\.style\.opacity/);
  assert.doesNotMatch(main, /win\.setOpacity\s*\(/);

  // SSE 以 desktop 身份订阅，渲染页把外观差异、字段版本号与请求 token 转交主进程；使用纯同步模型区分期望/在途/已确认。
  assert.match(page, /\/api\/events\?client=desktop/);
  assert.match(page, /from '\.\/pet-sync\.mjs'/);
  assert.match(page, /createAppearanceTracker/);
  assert.match(page, /planAppearanceSync\(/);
  assert.match(page, /bridge\.appearanceRevs\?\.\(/);
  assert.match(page, /bridge\.applyAppearance\(plan\.patch, plan\.revs, plan\.requestToken\)/);
  assert.match(page, /case 'appearance':/);
  assert.match(page, /syncAppearanceState\(s\)/);
  assert.doesNotMatch(page, /pendingAppearanceState/);
  assert.match(page, /suspendAppearanceSession/);
  assert.match(page, /clearPendingAppearance\(appearanceSync\)/);
  assert.match(page, /pendingToSync = takePendingAppearance\(appearanceSync\)/);
  assert.match(page, /if \(pendingToSync\) syncAppearanceState\(pendingToSync\)/);
  assert.match(main, /localEpoch/);
  assert.match(main, /markLocalDirty\('opacity', at\)/);
  assert.match(main, /markLocalDirty\('size', editedAt\)/);
  assert.match(main, /markLocalDirty\('size'\)/);
  assert.match(main, /markLocalDirty\('dock'\)/);
  assert.match(main, /appearanceFieldsChangedSince\(sentUpdateEpochs, localEpoch\)/);
  assert.match(main, /handshakeUpdatePatch\(sentUpdate, currentAppearance\(\), synced, changedDuringUpdate\)/);
  assert.match(main, /clearSyncedDirty\(synced, changedDuringUpdate\)/);
  assert.match(main, /WHALE_DESKTOP_TEST_MENU/);
  assert.match(preload, /WHALE_DESKTOP_TEST_MENU/);
  assert.match(page, /beginAppearanceSession/);
  assert.match(page, /ackAppearance/);
  assert.match(main, /sendAction\(\{ type: 'appearance', value: \{/);
  assert.match(main, /live: appearanceLive/);
  assert.match(main, /handshake: handshakeSeq/);
  assert.match(preload, /applyAppearance:.*ipcRenderer\.send\('pet:apply-appearance', patch, revs, requestToken\)/);
  assert.match(preload, /appearanceRevs:.*ipcRenderer\.send\('pet:appearance-revs'/);
  assert.match(main, /ipcMain\.on\('pet:apply-appearance', \(_e, patch, revs, requestToken\)/);
  assert.match(main, /ipcMain\.on\('pet:appearance-revs'/);
  assert.match(main, /controllerAppearanceRev/);
  assert.match(main, /revs: controllerAppearanceRev/);
  assert.match(main, /filterStaleAppearance/);
  assert.match(main, /localDirty/);
  assert.match(main, /helloAppearancePatch\(sent, currentAppearance\(\), result, locked\)/);

  // 主进程通过 node fetch 调用控制桥 /api/desktop-state（hello 握手 + update 回传）。
  assert.match(main, /\/api\/desktop-state/);
  assert.match(main, /requestDesktopState\('hello'/);
  assert.match(main, /requestDesktopState\('update'/);
  assert.match(main, /dock\.resize\(dockHomeFor\(next\)\)/);
  assert.match(dockSession, /resize\(nextHome\)/);
  // 握手成功并完成版本确认后才打开闸门；失败保持关闭并定时重试，重连时重新握手。
  assert.match(page, /if \(appearanceSync\.live\) suspendAppearanceSession\(appearanceSync, appearanceSync\.confirmed\)/);
  assert.match(main, /appearanceLive = true/);
  assert.match(main, /appearanceLive = false/);
  assert.match(preload, /bridgeConnected:.*ipcRenderer\.send\('pet:bridge-connected'/);
  assert.match(page, /bridge\.bridgeConnected\?\.\(\)/);
  assert.match(main, /ipcMain\.on\('pet:bridge-connected', \(\) => \{ resetControllerRevs\(\); requestAppearanceHandshake\(\); \}\)/);
  assert.match(main, /function requestAppearanceHandshake\(\)/);
  assert.match(main, /const token = \+\+handshakeSeq;/);
  assert.match(main, /canReleaseAppearanceGate\(token, handshakeSeq\)/);
  assert.match(main, /scheduleAppearanceHandshakeRetry/);

  // 右键菜单：透明度档位与任意宽度大小都可用。
  assert.match(main, /label: '透明度'/);
  assert.match(main, /label: '大小', enabled: !sizeLocked/);
  assert.match(main, /checked: opacityLevelChecked\(persisted\.opacity, level\)/);
  assert.match(main, /checked: sizePresetChecked\(currentWidth, s\.width\)/);
});
