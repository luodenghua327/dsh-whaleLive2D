import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createWhaleLive2d } from '../src/index.mjs';
import {
  createAppearanceTracker, beginAppearanceSession, suspendAppearanceSession, ackAppearance, planAppearanceSync,
  clearPendingAppearance, takePendingAppearance,
  createRemoteMotionTracker, planRemoteMotion,
} from '../desktop/pet-sync.mjs';
import { helloAppearancePatch, handshakeUpdatePatch, appearanceFieldsChangedSince } from '../desktop/appearance.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');

const state = (values) => ({
  ...values,
  opacity: values.opacity ?? 1,
  size: values.size ?? 360,
  dock: values.dock ?? false,
  appearanceRev: { opacity: 1, size: 1, dock: 1, ...(values.appearanceRev || {}) },
});

test('连续反向指令在回执到达前不会被吞掉：最后一条有效指令下发并最终确认', () => {
  const tracker = createAppearanceTracker();
  beginAppearanceSession(tracker, { opacity: 1, size: 360, dock: false }, { opacity: 1, size: 1, dock: 1 }, 1);
  // 初始基线 SSE 同版本同值：不下发
  let plan = planAppearanceSync(tracker, state({}));
  assert.deepEqual(plan.patch, {});
  assert.equal(plan.requestToken, null);

  // 控制器：size 360 -> 420（rev2）
  plan = planAppearanceSync(tracker, state({ size: 420, appearanceRev: { size: 2 } }));
  assert.deepEqual(plan.patch, { size: 420 });
  assert.equal(plan.requestToken, 1);
  const tokenA = plan.requestToken;
  assert.equal(tracker.fields.size.desired, 420);
  assert.equal(tracker.fields.size.requested, 420);
  assert.equal(tracker.fields.size.inflightToken, 1);

  // 回执尚未到达，控制器立刻反向 420 -> 360（rev3）：虽然 360 等于已确认值，也必须下发覆盖在途 420
  plan = planAppearanceSync(tracker, state({ size: 360, appearanceRev: { size: 3 } }));
  assert.deepEqual(plan.patch, { size: 360 });
  assert.equal(plan.requestToken, 2);
  const tokenB = plan.requestToken;
  assert.equal(tracker.fields.size.inflightToken, 2);
  assert.equal(tracker.confirmed.size, 360);

  // 延迟到达的旧回执（tokenA=420）不能清除新请求的在途状态，也不能让新目标被覆盖
  ackAppearance(tracker, { opacity: 1, size: 420, dock: false }, tokenA);
  assert.equal(tracker.confirmed.size, 420);
  assert.equal(tracker.fields.size.inflightToken, tokenB);
  assert.equal(tracker.fields.size.requested, 360);
  // 此时重复收到同版本 SSR 360 不重复下发
  plan = planAppearanceSync(tracker, state({ size: 360, appearanceRev: { size: 3 } }));
  assert.deepEqual(plan.patch, {});

  // 最新回执到达：确认最终状态为 360
  ackAppearance(tracker, { opacity: 1, size: 360, dock: false }, tokenB);
  assert.equal(tracker.confirmed.size, 360);
  assert.equal(tracker.fields.size.inflightToken, null);
  assert.equal(tracker.fields.size.requested, 360);
  // 未变化的重复 SSE 不再触发下发
  plan = planAppearanceSync(tracker, state({ size: 360, appearanceRev: { size: 3 } }));
  assert.deepEqual(plan.patch, {});
});

test('连续反向指令：透明度与窗口吸附同样逐字段独立推进，旧回执晚到不改变最终结果', () => {
  const tracker = createAppearanceTracker();
  beginAppearanceSession(tracker, { opacity: 1, size: 360, dock: false }, { opacity: 1, size: 1, dock: 1 }, 1);
  let plan = planAppearanceSync(tracker, state({ opacity: 0.4, dock: true, appearanceRev: { opacity: 2, dock: 2 } }));
  assert.deepEqual(plan.patch, { opacity: 0.4, dock: true });
  const first = plan.requestToken;
  assert.equal(plan.opacity, 0.4);
  plan = planAppearanceSync(tracker, state({ opacity: 0.9, dock: false, appearanceRev: { opacity: 3, dock: 3 } }));
  assert.deepEqual(plan.patch, { opacity: 0.9, dock: false });
  const second = plan.requestToken;
  assert.ok(second > first);
  // 迟到的第一条回执
  ackAppearance(tracker, { opacity: 0.4, size: 360, dock: true }, first);
  assert.equal(tracker.confirmed.opacity, 0.4);
  assert.equal(tracker.fields.opacity.inflightToken, second);
  // 第二条回执最终生效
  ackAppearance(tracker, { opacity: 0.9, size: 360, dock: false }, second);
  assert.deepEqual(tracker.confirmed, { opacity: 0.9, size: 360, dock: false });
  // 最新请求若被主进程拒绝并回传实际值，仍由最新 token 结算在途状态
  plan = planAppearanceSync(tracker, state({ size: 500, appearanceRev: { size: 4 } }));
  const t3 = plan.requestToken;
  ackAppearance(tracker, { opacity: 0.9, size: 360, dock: false }, t3); // 主进程拒绝（实际仍 360）
  assert.equal(tracker.fields.size.requested, 360);
  assert.equal(tracker.fields.size.inflightToken, null);
  assert.equal(tracker.confirmed.size, 360);
});

test('握手期间不应用 SSE 外观：暂存最新状态，放行后只合并版本更新的字段', () => {
  const tracker = createAppearanceTracker();
  // 桌宠启动时主进程先报告本机实际值（live=false）
  suspendAppearanceSession(tracker, { opacity: 0.7, size: 420, dock: true }, 2);
  assert.equal(tracker.confirmed.opacity, 0.7);
  // 握手期间控制器 SSE 推送全新默认值 1/360/false：不应用，只暂存。
  let plan = planAppearanceSync(tracker, state({ opacity: 1, size: 360, dock: false }));
  assert.equal(plan.active, false);
  assert.deepEqual(plan.patch, {});
  assert.equal(plan.opacity, null);
  assert.deepEqual(tracker.pendingState, { opacity: 1, size: 360, dock: false, appearanceRev: { opacity: 1, size: 1, dock: 1 } });
  // 放行前取出 pending，再以 hello/update 后的基线打开：旧默认版本号不高于基线，必须忽略（不会覆盖持久化的 0.7/420）。
  const stalePending = takePendingAppearance(tracker);
  assert.equal(tracker.pendingState, null);
  beginAppearanceSession(tracker, { opacity: 0.7, size: 420, dock: true }, { opacity: 2, size: 2, dock: 1 }, 2);
  plan = planAppearanceSync(tracker, stalePending);
  assert.deepEqual(plan.patch, {});
  assert.equal(plan.opacity, null);

  // 握手最终 update 在途时收到更新版本 AI 指令：暂存不应用；放行后立即按更新版本合并，无需等下一条动作 SSE。
  suspendAppearanceSession(tracker, { opacity: 0.7, size: 420, dock: false }, 2);
  plan = planAppearanceSync(tracker, state({ opacity: 0.7, size: 448, dock: false, appearanceRev: { opacity: 2, size: 3, dock: 1 } }));
  assert.equal(plan.active, false);
  assert.equal(plan.patch.size, undefined);
  assert.equal(tracker.pendingState.size, 448);
  const freshPending = takePendingAppearance(tracker);
  beginAppearanceSession(tracker, { opacity: 0.7, size: 420, dock: false }, { opacity: 2, size: 2, dock: 1 }, 2);
  plan = planAppearanceSync(tracker, freshPending);
  assert.equal(plan.active, true);
  assert.deepEqual(plan.patch, { size: 448 });
  assert.deepEqual(plan.revsToForward, { size: 3 });
  assert.ok(plan.requestToken > 0);

  // 重连清理 pending：上一条连接遗留状态不得污染新会话。
  suspendAppearanceSession(tracker, { opacity: 0.7, size: 420, dock: false }, 2);
  planAppearanceSync(tracker, state({ size: 450, appearanceRev: { size: 9 } }));
  assert.ok(tracker.pendingState);
  clearPendingAppearance(tracker);
  assert.equal(tracker.pendingState, null);
});

test('握手最终 update 回执不覆盖请求途中本地改过的字段，AI 新版本字段仍可采纳', () => {
  const sent = { opacity: 0.75, size: 360, dock: false };
  const oldSynced = { opacity: 0.75, size: 360, dock: false };
  // 最终 update 已由控制桥处理但响应延迟；期间右键菜单把透明度改为 0.5，旧响应不得把 0.75 落回。
  assert.deepEqual(handshakeUpdatePatch(sent, { ...sent, opacity: 0.5 }, oldSynced, { opacity: true }), {});
  // 本地值已偏离请求值时即使没有 locked 标记，也不会按旧响应回写。
  assert.deepEqual(handshakeUpdatePatch(sent, { ...sent, opacity: 0.5 }, oldSynced, {}), {});
  // 请求发出后本地改过又改回原值：值等于请求值，但 locked 仍阻止控制器的旧/新响应覆盖本地顺序。
  assert.deepEqual(handshakeUpdatePatch(sent, sent, { ...oldSynced, opacity: 0.9 }, { opacity: true }), {});
  assert.deepEqual(handshakeUpdatePatch(sent, sent, { ...oldSynced, opacity: 0.9 }, {}), { opacity: 0.9 });
  // 请求发出后本地改过又改回原值，也同样不能被旧响应覆盖。
  assert.deepEqual(handshakeUpdatePatch(sent, sent, { opacity: 1, size: 448, dock: true }, { opacity: true, size: true, dock: true }), {});
  // 未被本地修改的字段：控制器因更新版本拒绝 update 返回新值（AI 在 hello/update 之间改动）仍应采纳。
  assert.deepEqual(handshakeUpdatePatch(sent, sent, { opacity: 0.75, size: 448, dock: true }, { opacity: true }), { size: 448, dock: true });
  // 本地操作纪元只标记请求发出后真正递增过的字段。
  assert.deepEqual(appearanceFieldsChangedSince({ opacity: 1, size: 2, dock: 2 }, { opacity: 1, size: 3, dock: 2 }), { size: true });
  assert.deepEqual(appearanceFieldsChangedSince({ opacity: 1, size: 2, dock: 2 }, { opacity: 1, size: 2, dock: 2 }), {});
});

test('握手合并跳过本地已修改（含改回原值）的字段，不覆盖本地手动操作', () => {
  const sent = { opacity: 0.7, size: 360, dock: false };
  // 本地在握手期间把 360 改成 500 又改回 360：值碰巧与 sent 相同，但 locked 仍阻止旧响应覆盖
  assert.deepEqual(helloAppearancePatch(sent, { opacity: 0.7, size: 360, dock: false }, { opacity: 0.9, size: 410, dock: true }, { size: true }),
    { opacity: 0.9, dock: true });
  // Set / 数组形式同样生效
  assert.deepEqual(helloAppearancePatch(sent, sent, { opacity: 0.9, size: 410, dock: true }, new Set(['size'])), { opacity: 0.9, dock: true });
  assert.deepEqual(helloAppearancePatch(sent, sent, { opacity: 0.9, size: 410, dock: true }, ['size']), { opacity: 0.9, dock: true });
  // 非锁定字段按原逻辑采纳
  assert.deepEqual(helloAppearancePatch(sent, sent, { opacity: 0.9, size: 410, dock: true }), { opacity: 0.9, size: 410, dock: true });
});

test('远程动作跟踪：区分控制器实例与动作编号，普通断线重连不重复播放', () => {
  const tracker = createRemoteMotionTracker();
  const motion = { id: 1, name: 'wave', durationMs: 2000 };
  let plan = planRemoteMotion(tracker, { instanceId: 'inst-A', motion });
  assert.deepEqual(plan.play, { name: 'wave', durationMs: 2000 });
  // 同一控制器实例的普通断线重连：相同 motion id 不重复播放
  plan = planRemoteMotion(tracker, { instanceId: 'inst-A', motion: { ...motion, elapsed: 0.5 } });
  assert.equal(plan.play, null);
  // 同一实例的新动作：id 递增才播放
  plan = planRemoteMotion(tracker, { instanceId: 'inst-A', motion: { id: 2, name: 'nod', durationMs: 800 } });
  assert.deepEqual(plan.play, { name: 'nod', durationMs: 800 });
  // 控制桥重启：新控制器实例的 motion.id 从 1 重新计数，即使与旧实例数字相同也视为新动作
  plan = planRemoteMotion(tracker, { instanceId: 'inst-B', motion: { id: 1, name: 'shake', durationMs: 1500 } });
  assert.deepEqual(plan.play, { name: 'shake', durationMs: 1500 });
  // 新实例连续推送同 id 不重复
  plan = planRemoteMotion(tracker, { instanceId: 'inst-B', motion: { id: 1, name: 'shake', durationMs: 1500 } });
  assert.equal(plan.play, null);
  // 动作结束清空：只在确有远程动作时通知恢复待机
  plan = planRemoteMotion(tracker, { instanceId: 'inst-B', motion: null });
  assert.equal(plan.play, null);
  assert.equal(plan.clear, true);
  plan = planRemoteMotion(tracker, { instanceId: 'inst-B', motion: null });
  assert.equal(plan.clear, false);
  // 新实例首个状态无动作：清除旧远程动作但不重复播放旧动作
  planRemoteMotion(tracker, { instanceId: 'inst-B', motion: { id: 5, name: 'jump', durationMs: 900 } });
  plan = planRemoteMotion(tracker, { instanceId: 'inst-C', motion: null });
  assert.equal(plan.play, null);
  assert.equal(plan.clear, true);
});

test('控制器实例标识：新建控制器实例不同，同一实例动作编号连续', () => {
  const a = createWhaleLive2d({ now: () => 0 });
  const b = createWhaleLive2d({ now: () => 0 });
  const sa = a.getState();
  const sb = b.getState();
  assert.ok(sa.instanceId && sb.instanceId && sa.instanceId !== sb.instanceId);
  const m1 = a.playMotion('wave', { durationMs: 500 }).motion;
  const m2 = a.playMotion('nod', { durationMs: 500 }).motion;
  assert.equal(m1.id, 1);
  assert.equal(m2.id, 2);
  assert.equal(a.getState().instanceId, sa.instanceId);
  // 显式 instanceId 可用于确定性测试
  const c = createWhaleLive2d({ now: () => 0, instanceId: 'fixed' });
  assert.equal(c.getState().instanceId, 'fixed');
});

test('离线待机页面构建内联 motion-playback，生成的 HTML 不再残留运行时 import', () => {
  const script = readFileSync(join(ROOT, 'scripts', 'build-idle.mjs'), 'utf8');
  assert.match(script, /runtime\/motion-playback\.mjs/);
  const out = join(mkdtempSync(join(tmpdir(), 'whale-idle-test-')), 'idle.html');
  try {
    const r = spawnSync(process.execPath, [join(ROOT, 'scripts', 'build-idle.mjs'), '--out', out], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr || r.stdout);
    const html = readFileSync(out, 'utf8');
    assert.match(html, /function motionOffsets\(motion\)/);
    assert.match(html, /function motionProgress\(motion\)/);
    assert.doesNotMatch(html, /from ['"]\.\.\/runtime\/whale-puppet\.mjs['"]/);
    assert.doesNotMatch(html, /from ['"]\.\.\/runtime\/motion-playback\.mjs['"]/);
    // 仓库内已提交的离线页面与重新构建产物一致（构建后不应再丢失内联）
    assert.equal(readFileSync(join(ROOT, 'demo', '待机与补画.html'), 'utf8'), html);
  } finally {
    rmSync(dirname(out), { recursive: true, force: true });
  }
});