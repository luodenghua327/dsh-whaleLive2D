// pet-sync.mjs —— 渲染页与控制桥之间的纯同步模型（浏览器与 Node 单测共用）。
// 外观同步区分「期望状态（SSE 目标）」「在途状态（已发给主进程、尚未确认的请求）」「已确认状态（主进程回执的实际值）」，
// 分字段比较版本。握手期间只保存最近一条完整 SSE，放行后才与主进程基线比较。
import { appearanceSnapshot, appearanceRevs, validOpacity, validSize } from './appearance.mjs';

const KEYS = ['opacity', 'size', 'dock'];

function validField(key, value) {
  if (key === 'opacity') return validOpacity(value);
  if (key === 'size') return validSize(value);
  return typeof value === 'boolean' ? value : null;
}

/** 渲染页外观同步状态。nextToken 在会话之间保持递增，避免握手前的旧回执被新会话误认。 */
export function createAppearanceTracker() {
  const fields = {};
  for (const key of KEYS) fields[key] = { desired: null, desiredRev: null, requested: null, inflightToken: null };
  return { session: null, live: false, confirmed: null, fields, nextToken: 0, lastForwardedRevs: {}, pendingState: null };
}

/** 控制桥重连/首次订阅：丢弃上一条 SSE 连接遗留的握手期待处理状态，避免旧控制器高版本号污染新握手。 */
export function clearPendingAppearance(tracker) {
  tracker.pendingState = null;
}

/** 取出握手暂停期间收到的最新 SSE 外观状态；主进程放行后用于立即合并、无需等待下一条 SSE。 */
export function takePendingAppearance(tracker) {
  const pending = tracker.pendingState;
  tracker.pendingState = null;
  return pending;
}

function rememberPendingAppearance(tracker, state) {
  const snap = appearanceSnapshot(state);
  tracker.pendingState = { ...snap, appearanceRev: appearanceRevs(state.appearanceRev) };
}

/**
 * 握手成功、闸门打开：以主进程确认的实际值与本轮控制器字段版本作为基线。
 * 调用方先取出暂存的状态，之后只有版本号更新的字段才会成为新的期望值。
 */
export function beginAppearanceSession(tracker, confirmed, revs, session = 0) {
  const snap = appearanceSnapshot(confirmed);
  const clean = appearanceRevs(revs);
  tracker.session = session;
  tracker.live = true;
  tracker.pendingState = null;
  tracker.confirmed = { ...snap };
  tracker.lastForwardedRevs = { ...clean };
  for (const key of KEYS) {
    tracker.fields[key] = { desired: snap[key], desiredRev: clean[key] ?? null, requested: snap[key], inflightToken: null };
  }
  return snap;
}

/** 暂停执行远端外观并清除在途请求。仅换连接时清除暂存状态。 */
export function suspendAppearanceSession(tracker, confirmed = null, session = null) {
  if (session !== null) tracker.session = session;
  tracker.live = false;
  if (confirmed && typeof confirmed === 'object') tracker.confirmed = appearanceSnapshot(confirmed);
  for (const key of KEYS) {
    tracker.fields[key] = { desired: null, desiredRev: null, requested: null, inflightToken: null };
  }
  tracker.lastForwardedRevs = {};
  return tracker.confirmed;
}

/** 主进程 appearance action 回执：更新已确认值；仅最新 token 能结算每个字段的在途状态。 */
export function ackAppearance(tracker, actual, requestToken = null) {
  const snap = appearanceSnapshot(actual);
  tracker.confirmed = { ...snap };
  for (const key of KEYS) {
    const field = tracker.fields[key];
    // 菜单或冲突裁决产生的回执没有请求号。已无在途请求时，下一条命令要与实际值比较。
    if (field.inflightToken !== requestToken) continue;
    field.inflightToken = null;
    field.requested = snap[key];
  }
  return snap;
}

/**
 * 处理一条控制桥 SSE 状态，返回渲染页应执行的动作：
 * { active, patch, requestToken, revs, revsToForward, opacity }
 * - 只接受版本号比基线/上次更新的字段；同版本重复状态不重复下发。
 * - 字段值即使回到主进程曾确认过的值，只要不同于最近一次已下发（在途/已请求）值，仍会下发，保证最后一次有效指令生效。
 */
export function planAppearanceSync(tracker, state) {
  const out = { active: false, patch: {}, requestToken: null, revs: null, revsToForward: null, opacity: null };
  if (!tracker.live && tracker.confirmed && state && typeof state === 'object') {
    // 握手/失败期间不应用 SSE 外观，但暂存最新完整状态；放行后按主进程基线与字段版本决定是否合并，
    // 避免丢失握手最终 update 在途时到达的新指令，同时仍拒绝旧默认值回放。
    rememberPendingAppearance(tracker, state);
    return out;
  }
  if (!tracker.live || !tracker.confirmed || !state || typeof state !== 'object') return out;
  out.active = true;
  const incoming = appearanceRevs(state.appearanceRev);
  const patch = {};
  const forward = {};
  for (const key of KEYS) {
    const value = validField(key, state[key]);
    if (value === null) continue;
    const field = tracker.fields[key];
    const rev = incoming[key];
    let accept = false;
    if (rev !== undefined) {
      if (field.desiredRev === null || rev > field.desiredRev) accept = true;
    } else if (field.desired === null || value !== field.desired) {
      accept = true;
    }
    if (!accept) continue;
    field.desired = value;
    if (rev !== undefined) field.desiredRev = rev;
    if (rev !== undefined && rev > (tracker.lastForwardedRevs[key] ?? -1)) forward[key] = rev;
    if (key === 'opacity') out.opacity = value;
    if (value !== field.requested) {
      patch[key] = value;
      field.requested = value;
    }
  }
  for (const key of Object.keys(forward)) {
    if (forward[key] > (tracker.lastForwardedRevs[key] ?? -1)) tracker.lastForwardedRevs[key] = forward[key];
  }
  out.patch = patch;
  if (Object.keys(forward).length) out.revsToForward = forward;
  if (Object.keys(incoming).length) out.revs = incoming;
  if (Object.keys(patch).length) {
    out.requestToken = ++tracker.nextToken;
    for (const key of Object.keys(patch)) tracker.fields[key].inflightToken = out.requestToken;
  }
  return out;
}

/** 远程动作/序列跟踪：控制器实例标识 + 动作编号共同决定是否播放，普通断线重连不重复播放。 */
export function createRemoteMotionTracker() {
  return { instanceId: null, hasInstance: false, motionId: null, hasRemote: false };
}

export function planRemoteMotion(tracker, state) {
  const s = state && typeof state === 'object' ? state : {};
  let instanceChanged = false;
  if (typeof s.instanceId === 'string' && s.instanceId) {
    if (!tracker.hasInstance) {
      tracker.instanceId = s.instanceId;
      tracker.hasInstance = true;
    } else if (tracker.instanceId !== s.instanceId) {
      // 新控制器实例：动作编号会从头计数，即使数字与旧动作相同也必须视为新动作。
      tracker.instanceId = s.instanceId;
      tracker.motionId = null;
      instanceChanged = true;
    }
  }
  const m = s.motion;
  if (!m || typeof m.name !== 'string') {
    const hadRemote = tracker.hasRemote;
    tracker.motionId = null;
    tracker.hasRemote = false;
    return { play: null, clear: hadRemote };
  }
  if (!instanceChanged && tracker.motionId === m.id) return { play: null, clear: false };
  tracker.motionId = m.id;
  tracker.hasRemote = true;
  return { play: { name: m.name, durationMs: m.durationMs }, clear: false };
}
