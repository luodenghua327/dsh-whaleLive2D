// appearance.mjs —— 桌宠外观（透明度 / 显示宽度 / 窗口吸附）的纯函数校验与同步辅助。
// 规格与 src/controller.mjs 共用同一份，保证 AI 控制、控制桥与右键菜单对合法值的定义一致。
import { OPACITY_SPEC, SIZE_SPEC } from '../src/controller.mjs';

export { OPACITY_SPEC, SIZE_SPEC };

// 右键菜单「透明度」档位；AI 可设置 0.2–1 之间的任意小数，不在档位上时菜单均不勾选。
export const OPACITY_LEVELS = Object.freeze([1, 0.9, 0.8, 0.7, 0.6, 0.5]);

/** 与控制器一致：透明度保留三位小数。 */
export const roundOpacity = (value) => Math.round(value * 1000) / 1000;

/** 严格校验透明度，非法返回 null（不静默改写调用方给的值）。 */
export function validOpacity(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  if (value < OPACITY_SPEC.min || value > OPACITY_SPEC.max) return null;
  return roundOpacity(value);
}

/** 严格校验显示宽度（规范化为 180–640 整数像素），非法返回 null。 */
export function validSize(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const rounded = Math.round(value);
  if (rounded < SIZE_SPEC.min || rounded > SIZE_SPEC.max) return null;
  return rounded;
}

/** 载入持久化配置时使用：非法值回退默认值。 */
export const normalizeOpacity = (value, fallback = OPACITY_SPEC.default) => validOpacity(value) ?? fallback;
export const normalizeSize = (value, fallback = SIZE_SPEC.default) => validSize(value) ?? fallback;

/** 菜单 radio 勾选匹配（按三位小数比较）。 */
export const opacityLevelChecked = (current, level) =>
  validOpacity(current) !== null && validOpacity(level) !== null && validOpacity(current) === validOpacity(level);

/** 当前宽度是否等于某个预设档位；非预设宽度时所有档位均不勾选。 */
export const sizePresetChecked = (current, preset) =>
  validSize(current) !== null && validSize(current) === validSize(preset);

/** 把任意来源状态收敛成合法实际值（用于持久化载入或回退）。 */
export function appearanceSnapshot(source = {}) {
  const s = source && typeof source === 'object' ? source : {};
  return {
    opacity: normalizeOpacity(s.opacity),
    size: normalizeSize(s.size),
    dock: s.dock === true,
  };
}

/**
 * 计算 incoming 相对 current 实际值的有效差异。
 * - 只包含 incoming 出现且通过严格校验、并且与实际值不同的字段；非法字段忽略。
 * - 用于渲染页 patch、启动握手返回值与右键菜单状态回传的统一处理。
 */
export function appearanceDiff(current, incoming) {
  const cur = appearanceSnapshot(current);
  const patch = {};
  if (!incoming || typeof incoming !== 'object') return patch;
  if (Object.hasOwn(incoming, 'opacity')) {
    const opacity = validOpacity(incoming.opacity);
    if (opacity !== null && opacity !== cur.opacity) patch.opacity = opacity;
  }
  if (Object.hasOwn(incoming, 'size')) {
    const size = validSize(incoming.size);
    if (size !== null && size !== cur.size) patch.size = size;
  }
  if (Object.hasOwn(incoming, 'dock')) {
    if (typeof incoming.dock === 'boolean' && incoming.dock !== cur.dock) patch.dock = incoming.dock;
  }
  return patch;
}

/**
 * 启动握手结果合并：只采纳握手期间没有被本地新操作改过的字段（actual[key] === sent[key]），
 * 再按严格校验算出需要应用的差异，避免旧响应覆盖更新的本地指令。
 * locked 传入本地操作过（直到成功同步给控制桥前都不可被旧握手结果覆盖）的字段集合/映射；
 * 即使本地改过又改回原值，只要仍在 locked 中也不会被旧响应覆盖。
 */
export function helloAppearancePatch(sent, actual, result, locked = null) {
  if (!result || typeof result !== 'object') return {};
  const before = appearanceSnapshot(sent);
  const base = appearanceSnapshot(actual);
  const lockedKeys = locked instanceof Set ? locked
    : Array.isArray(locked) ? new Set(locked)
      : locked && typeof locked === 'object' ? new Set(Object.keys(locked).filter((k) => locked[k])) : new Set();
  const incoming = {};
  for (const key of ['opacity', 'size', 'dock']) {
    if (lockedKeys.has(key)) continue;
    if (Object.hasOwn(result, key) && base[key] === before[key]) incoming[key] = result[key];
  }
  return appearanceDiff(base, incoming);
}

/** 握手最终 update 回执合并：只对请求发出后未被本地操作改过的字段采纳控制器结果。 */
export function handshakeUpdatePatch(sent, actual, result, locked = null) {
  return helloAppearancePatch(sent, actual, result, locked);
}

/** 比较请求发出前后的本地操作纪元，找出在最终 update 在途期间又被用户改过的字段。 */
export function appearanceFieldsChangedSince(sentEpochs, currentEpochs) {
  const out = {};
  for (const key of ['opacity', 'size', 'dock']) {
    const before = sentEpochs && Number.isFinite(sentEpochs[key]) ? sentEpochs[key] : 0;
    const now = currentEpochs && Number.isFinite(currentEpochs[key]) ? currentEpochs[key] : 0;
    if (now > before) out[key] = true;
  }
  return out;
}

/** 外观字段版本号：只接受非负整数，用于拒绝在途旧状态回传覆盖更新的 AI 指令。 */
export function appearanceRevs(value) {
  if (!value || typeof value !== 'object') return {};
  const out = {};
  for (const key of ['opacity', 'size', 'dock']) {
    if (Number.isInteger(value[key]) && value[key] >= 0) out[key] = value[key];
  }
  return out;
}

/** 控制桥 POST /api/desktop-state 的请求体；update 携带所确认/基于的外观版本号。 */
export function buildDesktopStateBody(mode, state, revs = null) {
  const snap = appearanceSnapshot(state);
  const body = { mode: mode === 'hello' ? 'hello' : 'update', opacity: snap.opacity, size: snap.size, dock: snap.dock };
  if (body.mode === 'update' && revs) {
    const versions = appearanceRevs(revs);
    if (Object.keys(versions).length) body.revs = versions;
  }
  return body;
}

/**
 * 握手队列里可能同时排着多次握手（启动 + SSE onopen + 断线重连）。
 * 只有最新一次握手结束时才允许放行渲染页对 SSE 外观字段的响应，较早排队的握手不能提前开闸。
 */
export const canReleaseAppearanceGate = (token, latestToken) => token === latestToken;