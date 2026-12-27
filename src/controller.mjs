// 鲸鱼娘 Live2D 风格插件 —— 控制核心（与渲染无关，Node 与浏览器共用）
// 所有 AI 控制、MCP 调用都落到这里，保证两条通道行为一致。

import { normalizeSequence, PosePlayer, totalTime } from './pose-sequence.mjs';
import { TRANSFORM_SPEC, ZERO_TRANSFORM, normalizeTransform } from './transform-bounds.mjs';

export { TRANSFORM_SPEC };

export const PARAM_SPEC = {
  lookX:     { min: -1, max: 1, desc: '视线/头部左右，-1 左，1 右' },
  lookY:     { min: -1, max: 1, desc: '视线/头部上下，-1 下，1 上' },
  bodyX:     { min: -1, max: 1, desc: '身体左右倾斜' },
  mouthOpen: { min: 0,  max: 1, desc: '嘴张开程度（说话）' },
  eyeOpen:   { min: 0,  max: 1, desc: '眼睛睁开程度，0 为闭眼' },
  breath:    { min: 0,  max: 1, desc: '待机呼吸总幅度' },
  hairSway:  { min: 0,  max: 1.5, desc: '正面发梢、刘海及发饰的额外摆动倍率' },
  handSway:  { min: 0,  max: 1.5, desc: '正面手腕和袖口的额外起伏倍率' },
  tailSway:  { min: 0,  max: 1.5, desc: '正面尾鳍摆动倍率' },
};

// 原素材已有的表情：默认（ω 嘴）、闭眼、说话（张嘴）
export const ORIGINAL_EXPRESSIONS = new Set(['neutral', 'blink', 'talk_open']);

// 动画室在横屏舞台上编排，预设的起始倍率各不相同。只在木偶播放内置预设时
// 换算一次。控制桥转发的是完整片段，接收端保留坐标系，不再按首帧重复换算。
function playbackClip(input, model) {
  const clip = normalizeSequence(input, model);
  const idlePreset = typeof input === 'string' ? input : input.preset;
  if (idlePreset === undefined) {
    return typeof input.idlePreset === 'string' && Object.hasOwn(model.sequences ?? {}, input.idlePreset)
      ? Object.freeze({ ...clip, idlePreset: input.idlePreset }) : clip;
  }
  const rest = clip.frames[0];
  const frames = clip.frames.map((key, i) => {
    const boundary = i === 0 || i === clip.frames.length - 1;
    return Object.freeze({
      ...key,
      x: boundary ? 0 : key.x,
      y: boundary ? 0 : key.y - rest.y,
      scale: key.scale / rest.scale,
      // 回到正立时保留整圈数，空翻的末帧仍为 360°。
      rotation: boundary ? Math.round(key.rotation / 360) * 360 || 0 : key.rotation,
    });
  });
  return Object.freeze({ ...clip, idlePreset, frames: Object.freeze(frames) });
}

export class WhaleController {
  constructor(model, options = {}) {
    this.model = model;
    this.now = options.now ?? (() => Date.now() / 1000);
    this.listeners = new Set();
    this.revision = 0;
    this.reset(false);
  }

  reset(notify = true) {
    this.sequence = null;
    this.state = {
      expression: 'neutral',
      view: 'front',
      mouth: null,
      params: { lookX: 0, lookY: 0, bodyX: 0, mouthOpen: 0, eyeOpen: 1, breath: 1,
        hairSway: 1, handSway: 1, tailSway: 1 },
      autoBlink: true,
      idle: true,
      talking: false,
      motion: null,
      // 整体图像实时位移/旋转（画布宽高百分比 + 顺时针角度）；默认归零。
      transform: { ...ZERO_TRANSFORM },
    };
    if (notify) this.#changed('reset');
    return this.getState();
  }

  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }

  #changed(reason) {
    this.revision++;
    for (const fn of this.listeners) { try { fn(this.getState(), reason); } catch {} }
  }

  #fail(code, message, extra = {}) {
    const err = new Error(message);
    err.code = code;
    Object.assign(err, extra);
    throw err;
  }

  listExpressions() {
    return Object.entries(this.model.expressions).map(([id, e]) => ({ id, label: e.label, mouth: e.mouth, eyes: e.eyes, origin: ORIGINAL_EXPRESSIONS.has(id) ? 'original' : 'new' }));
  }
  listViews() {
    return Object.entries(this.model.views).map(([id, v]) => ({ id, label: v.label, set: v.set, origin: v.origin, file: 'assets/' + v.file }));
  }
  listMotions() {
    return Object.entries(this.model.motions).map(([id, m]) => ({ id, label: m.label }));
  }
  listMouths() { return [...this.model.mouths]; }

  getState() {
    const m = this.state.motion;
    const t = this.now();
    const blinkAge = t - this.state.blinkAt;
    let motion = null;
    if (m) {
      const elapsed = t - m.start;
      if (m.name !== 'idle' && elapsed > m.duration) { this.state.motion = null; }
      else motion = { name: m.name, elapsed: Math.max(0, elapsed), duration: m.duration };
    }
    const expr = this.model.expressions[this.state.expression];
    return {
      revision: this.revision,
      expression: this.state.expression,
      expressionLabel: expr.label,
      view: this.state.view,
      viewLabel: this.model.views[this.state.view].label,
      viewSet: this.model.views[this.state.view].set,
      mouth: this.state.mouth ?? expr.mouth,
      mouthOverride: this.state.mouth,
      params: { ...this.state.params },
      autoBlink: this.state.autoBlink,
      // 传递已经过的秒数，使控制桥和浏览器无需共用绝对时钟。
      blinkElapsed: blinkAge >= 0 && blinkAge < 0.2 ? blinkAge : null,
      idle: this.state.idle,
      talking: this.state.talking,
      motion,
      transform: { ...this.state.transform },
      sequence: this.sequence?.read() ?? null,
      time: t,
    };
  }

  setExpression(name) {
    if (typeof name !== 'string' || !(name in this.model.expressions)) {
      this.#fail('unknown_expression', `未知表情: ${name}`, { available: Object.keys(this.model.expressions) });
    }
    this.state.expression = name;
    this.state.mouth = null;
    this.#changed('setExpression');
    return this.getState();
  }

  setView(name) {
    if (typeof name !== 'string' || !(name in this.model.views)) {
      this.#fail('unknown_view', `未知视角: ${name}`, { available: Object.keys(this.model.views) });
    }
    this.sequence = null;
    this.state.view = name;
    this.#changed('setView');
    return this.getState();
  }

  setMouth(mouth) {
    if (mouth === null || mouth === 'auto') { this.state.mouth = null; }
    else if (typeof mouth === 'number') {
      const v = Math.max(0, Math.min(1, mouth));
      this.state.params.mouthOpen = v;
      this.state.mouth = null;
    } else if (typeof mouth === 'string' && this.model.mouths.includes(mouth)) {
      this.state.mouth = mouth;
    } else {
      this.#fail('unknown_mouth', `未知嘴型: ${mouth}`, { available: [...this.model.mouths, 'auto'] });
    }
    this.#changed('setMouth');
    return this.getState();
  }

  setParams(params = {}) {
    if (!params || typeof params !== 'object') this.#fail('bad_params', 'params 必须是对象');
    const unknown = Object.keys(params).filter((k) => !(k in PARAM_SPEC));
    if (unknown.length) this.#fail('unknown_param', `未知参数: ${unknown.join(', ')}`, { available: Object.keys(PARAM_SPEC) });
    for (const [k, v] of Object.entries(params)) {
      const n = Number(v);
      if (!Number.isFinite(n)) this.#fail('bad_params', `参数 ${k} 不是数字`);
      const s = PARAM_SPEC[k];
      this.state.params[k] = Math.max(s.min, Math.min(s.max, n));
    }
    this.#changed('setParams');
    return this.getState();
  }

  lookAt(x = 0, y = 0) { return this.setParams({ lookX: x, lookY: y }); }

  /** 整体图像实时位移/旋转：合并式设置 { x?, y?, rotation? }（画布宽高百分比、顺时针角度）。 */
  setTransform(input = {}) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      this.#fail('bad_transform', 'transform 必须是对象 { x?, y?, rotation? }', { available: Object.keys(TRANSFORM_SPEC) });
    }
    const allowed = Object.keys(TRANSFORM_SPEC);
    const unknown = Object.keys(input).filter((k) => !allowed.includes(k));
    if (unknown.length) {
      this.#fail('unknown_transform_field', `未知位移/旋转字段: ${unknown.join(', ')}`, { available: allowed });
    }
    const next = { ...this.state.transform };
    for (const k of allowed) {
      if (input[k] === undefined) continue;
      const n = Number(input[k]);
      if (!Number.isFinite(n)) this.#fail('bad_transform', `transform.${k} 不是数字`);
      next[k] = n;
    }
    this.state.transform = normalizeTransform(next);
    this.#changed('setTransform');
    return this.getState();
  }

  /** 相对位移/旋转：{ dx?, dy?, drotation? }（dx/dy 为画布宽高百分比增量，drotation 为角度增量）。 */
  nudgeTransform(input = {}) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      this.#fail('bad_transform', 'nudgeTransform 需要 { dx?, dy?, drotation? }');
    }
    const allowed = ['dx', 'dy', 'drotation', 'dRotation', 'deltaRotation'];
    const unknown = Object.keys(input).filter((k) => !allowed.includes(k));
    if (unknown.length) {
      this.#fail('unknown_transform_field', `未知位移/旋转字段: ${unknown.join(', ')}`, { available: allowed });
    }
    const pick = (keys) => {
      for (const k of keys) if (input[k] !== undefined) return Number(input[k]);
      return 0;
    };
    const dx = pick(['dx']), dy = pick(['dy']), dr = pick(['drotation', 'dRotation', 'deltaRotation']);
    for (const [k, v] of [['dx', dx], ['dy', dy], ['drotation', dr]]) {
      if (!Number.isFinite(v)) this.#fail('bad_transform', `nudgeTransform.${k} 不是数字`);
    }
    const cur = this.state.transform;
    return this.setTransform({ x: cur.x + dx, y: cur.y + dy, rotation: cur.rotation + dr });
  }

  resetTransform() {
    this.state.transform = { ...ZERO_TRANSFORM };
    this.#changed('resetTransform');
    return this.getState();
  }

  blink() {
    this.state.blinkAt = this.now();
    this.#changed('blink');
    return this.getState();
  }

  setAutoBlink(on) { this.state.autoBlink = !!on; this.#changed('setAutoBlink'); return this.getState(); }
  setIdle(on) { this.state.idle = !!on; this.#changed('setIdle'); return this.getState(); }
  setTalking(on) { this.state.talking = !!on; this.#changed('setTalking'); return this.getState(); }

  playMotion(name) {
    if (typeof name !== 'string' || !(name in this.model.motions)) {
      this.#fail('unknown_motion', `未知动作: ${name}`, { available: Object.keys(this.model.motions) });
    }
    this.sequence = null;
    if (name === 'idle') this.state.motion = null;
    else this.state.motion = { name, start: this.now(), duration: this.model.motions[name].duration };
    this.#changed('playMotion');
    return this.getState();
  }

  listSequences() {
    return Object.entries(this.model.sequences ?? {}).map(([id, clip]) => ({
      id, name: clip.name, duration: totalTime(clip), frames: clip.frames.length
    }));
  }

  playSequence(input) {
    const clip = playbackClip(input, this.model);
    this.state.motion = null;
    this.sequence = new PosePlayer(clip, () => this.now() * 1000);
    this.sequence.play();
    this.#changed('playSequence');
    return this.getState();
  }

  pauseSequence() {
    this.sequence?.pause();
    this.#changed('pauseSequence');
    return this.getState();
  }

  resumeSequence() {
    this.sequence?.play();
    this.#changed('resumeSequence');
    return this.getState();
  }

  seekSequence(ms) {
    if (!this.sequence) this.#fail('no_sequence', '请先播放姿态动作');
    this.sequence.seek(ms);
    this.#changed('seekSequence');
    return this.getState();
  }

  stopSequence() {
    this.sequence = null;
    this.#changed('stopSequence');
    return this.getState();
  }

  /** 统一入口：AI 控制 API 与 MCP 都调用它。 */
  invoke(method, args = {}) {
    const a = args ?? {};
    switch (method) {
      case 'getState': return this.getState();
      case 'listExpressions': return this.listExpressions();
      case 'listViews': return this.listViews();
      case 'listMotions': return this.listMotions();
      case 'listMouths': return this.listMouths();
      case 'listParams': return PARAM_SPEC;
      case 'setExpression': return this.setExpression(a.name ?? a.expression);
      case 'setView': return this.setView(a.name ?? a.view);
      case 'setMouth': return this.setMouth(a.mouth ?? a.value ?? a.open);
      case 'setParams': return this.setParams(a.params ?? a);
      case 'lookAt': return this.lookAt(a.x ?? 0, a.y ?? 0);
      case 'setTransform': return this.setTransform(a.transform ?? a);
      case 'nudgeTransform': return this.nudgeTransform(a.transform ?? a);
      case 'resetTransform': return this.resetTransform();
      case 'blink': return this.blink();
      case 'setAutoBlink': return this.setAutoBlink(a.enabled ?? a.on ?? true);
      case 'setIdle': return this.setIdle(a.enabled ?? a.on ?? true);
      case 'setTalking': return this.setTalking(a.enabled ?? a.on ?? true);
      case 'playMotion': return this.playMotion(a.name ?? a.motion);
      case 'listSequences': return this.listSequences();
      case 'playSequence': return this.playSequence(a);
      case 'pauseSequence': return this.pauseSequence();
      case 'resumeSequence': return this.resumeSequence();
      case 'seekSequence': return this.seekSequence(a.ms);
      case 'stopSequence': return this.stopSequence();
      case 'reset': return this.reset();
      default: this.#fail('unknown_method', `未知方法: ${method}`, { available: METHODS });
    }
  }
}

export const METHODS = ['getState', 'listExpressions', 'listViews', 'listMotions', 'listMouths', 'listParams', 'setExpression', 'setView', 'setMouth', 'setParams', 'lookAt', 'setTransform', 'nudgeTransform', 'resetTransform', 'blink', 'setAutoBlink', 'setIdle', 'setTalking', 'playMotion', 'listSequences', 'playSequence', 'pauseSequence', 'resumeSequence', 'seekSequence', 'stopSequence', 'reset'];
