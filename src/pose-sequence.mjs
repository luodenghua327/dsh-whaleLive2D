// Shared by the canvas renderer, pose editor and Node controller. All times are ms.
export const EASES = Object.freeze({
  smooth: '平滑缓动', linear: '匀速', in: '加速', out: '减速', step: '定住后切换'
});
export const PLAYBACK_SPEED_SPEC = Object.freeze({ min: 0.1, max: 8 });

function fail(message, code = 'bad_sequence') {
  throw Object.assign(new Error(message), { code });
}

function checkNumber(value, label, min, max) {
  if (!Number.isFinite(value) || value < min || value > max) {
    fail(`${label} 应在 ${min} 到 ${max} 之间`);
  }
  return value;
}

function flag(value, label) {
  if (typeof value !== 'boolean') fail(label + ' 必须为布尔值');
  return value;
}

// Each key is the starting transform for exactly one pose. Its duration describes
// the interval leading TO the next key. Image identity never interpolates.
export function normalizeSequence(input, model) {
  if (typeof input === 'string') input = { preset: input };
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('请提供一个动作或预设名称');
  let source = input;
  if (input.preset !== undefined) {
    if (input.frames !== undefined) fail('预设与自定义帧只能选一种');
    if (typeof input.preset !== 'string' || !Object.hasOwn(model.sequences ?? {}, input.preset)) {
      fail('未找到该动作预设', 'unknown_sequence');
    }
    source = model.sequences[input.preset];
  }
  if (!Array.isArray(source.frames) || !source.frames.length || source.frames.length > 240) {
    fail('每个动作需要 1 到 240 帧');
  }
  if (source.name !== undefined && typeof source.name !== 'string') fail('动作名必须是文本');
  const name = source.name?.trim().slice(0, 48) || '未命名动作';
  const frames = Array.from(source.frames, (frame, i) => {
    const prefix = `第 ${i + 1} 帧的`;
    if (!frame || typeof frame.view !== 'string' || !Object.hasOwn(model.views, frame.view)) {
      fail(prefix + '姿态不存在', 'unknown_view');
    }
    const ease = frame.ease ?? 'smooth';
    if (typeof ease !== 'string' || !Object.hasOwn(EASES, ease)) fail(prefix + '过渡方式不存在');
    const duration = checkNumber(frame.duration ?? 350, prefix + '时长（毫秒）', 16, 60000);
    if (!Number.isInteger(duration)) fail(prefix + '毫秒数必须为整数');
    return Object.freeze({
      view: frame.view, duration, ease,
      x: checkNumber(frame.x ?? 0, prefix + '水平位置（%）', -150, 150),
      y: checkNumber(frame.y ?? 0, prefix + '垂直位置（%）', -150, 150),
      scale: checkNumber(frame.scale ?? 1, prefix + '缩放倍率', .05, 5),
      rotation: checkNumber(frame.rotation ?? 0, prefix + '旋转角度', -3600, 3600),
      arc: checkNumber(frame.arc ?? 0, prefix + '弧高（%）', -100, 100),
      teleport: flag(frame.teleport ?? false, prefix + '瞬移'),
      flip: flag(frame.flip ?? false, prefix + '水平翻转')
    });
  });
  const total = frames.reduce((sum, frame) => sum + frame.duration, 0);
  const rawDuration = input.duration ?? input.durationMs;
  const hasSpeed = input.speed !== undefined;
  let speed;
  if (rawDuration !== undefined && rawDuration !== null) {
    if (hasSpeed) fail('播放速度 speed 与总时长 duration 只能选一种', 'bad_duration');
    const durationMs = typeof rawDuration === 'number' && Number.isFinite(rawDuration) ? Math.round(rawDuration) : NaN;
    const minMs = Math.ceil(total / PLAYBACK_SPEED_SPEC.max), maxMs = Math.floor(total / PLAYBACK_SPEED_SPEC.min);
    if (!Number.isFinite(durationMs) || durationMs < minMs || durationMs > maxMs) {
      fail(`总时长 duration 需在 ${minMs}–${maxMs} 毫秒之间`, 'bad_duration');
    }
    speed = total / durationMs;
  } else {
    speed = checkNumber(input.speed ?? source.speed ?? 1, '播放速度', PLAYBACK_SPEED_SPEC.min, PLAYBACK_SPEED_SPEC.max);
  }
  const loop = flag(input.loop ?? source.loop ?? false, '循环播放');
  return Object.freeze({ name, loop, speed, frames: Object.freeze(frames) });
}

// Preserve the new segment's rotation deltas but avoid an accidental extra
// revolution between, for example, a 360° landing and a 0° starting pose.
export function appendSequence(first, next, model) {
  const origin = first.frames.at(-1).rotation;
  const turns = Math.round((origin - next.frames[0].rotation) / 360) * 360;
  const incoming = next.frames.map(f => ({ ...f, rotation: f.rotation + turns }));
  return normalizeSequence({ ...first, frames: [...first.frames, ...incoming] }, model);
}

export function totalTime(clip) {
  return clip.frames.reduce((sum, frame) => sum + frame.duration, 0);
}

export function frameTime(clip, index) {
  return clip.frames.slice(0, index).reduce((sum, frame) => sum + frame.duration, 0);
}

function tween(ease, t) {
  switch (ease) {
    case 'step': return 0;
    case 'linear': return t;
    case 'in': return t * t;
    case 'out': return t * (2 - t);
    default: return t * t * (3 - 2 * t);
  }
}

export function sampleSequence(clip, ms) {
  const frames = clip.frames;
  let i = 0, t = Math.max(0, ms);
  while (i + 1 < frames.length && t >= frames[i].duration) t -= frames[i++].duration;
  const a = frames[i];
  const b = frames[i + 1] ?? (clip.loop ? frames[0] : a);
  const u = tween(a.ease, Math.min(1, t / a.duration));
  const move = a.teleport || a === b ? 0 : u;
  // A loop reset is implicit. Rejoin the first pose by the nearest equivalent
  // angle, with no synthetic frame to flash when appending a third segment.
  // Explicit keys retain their full signed rotation, even across multiple turns.
  let delta = b.rotation - a.rotation;
  if (clip.loop && i === frames.length - 1 && Math.abs(delta) > 180) {
    delta -= 360 * Math.round(delta / 360);
  }
  return {
    index: i, view: a.view, flip: a.flip,
    x: a.x + (b.x - a.x) * move,
    y: a.y + (b.y - a.y) * move - 4 * a.arc * move * (1 - move),
    scale: a.scale + (b.scale - a.scale) * u,
    rotation: a.rotation + delta * u
  };
}

// One clock and no timer per frame. Pausing, seeking and tab throttling all
// sample the same curve, even when a single render skips several short poses.
export class PosePlayer {
  constructor(clip, now = () => performance.now()) {
    this.clip = clip;
    this.duration = totalTime(clip);
    this.now = now;
    this.offset = 0;
    this.start = null;
  }

  read() {
    let position = this.offset;
    if (this.start !== null) {
      position += Math.max(0, this.now() - this.start) * this.clip.speed;
      if (this.clip.loop) position %= this.duration;
      else if (position >= this.duration) {
        this.start = null;
        this.offset = position = this.duration;
      }
    }
    return { position, playing: this.start !== null, duration: this.duration,
      sample: sampleSequence(this.clip, position), clip: this.clip };
  }

  play() {
    if (this.start !== null) return;
    if (this.offset >= this.duration) this.offset = 0;
    this.start = this.now();
  }

  pause() {
    this.offset = this.read().position;
    this.start = null;
  }

  seek(ms) {
    if (!Number.isFinite(ms)) fail('播放位置必须是毫秒数');
    this.offset = Math.max(0, Math.min(ms, this.duration));
    if (this.start !== null) this.start = this.now();
  }
}

// 预设的透明留白只供横移、翻转和靠近镜头使用，不参与待机倍率和位移的计算。
export function presetPadding(width, height) {
  return { x: width / 3, y: height / 16 };
}

// Anchor is on the visible body rather than the entire PNG (including its tail).
export function posePlacement(view, pose, width, height) {
  const [ax, ay] = view.anchor ?? [576, 1066];
  const unit = Math.min(height * .72, width * .9) / 1333;
  return { ax, ay, x: width * (.5 + pose.x / 100), y: height * (.5 + pose.y / 100),
    scale: unit * pose.scale, angle: pose.rotation * Math.PI / 180 };
}

export function drawPose(ctx, image, view, pose, width, height) {
  drawPlacedPose(ctx, image, pose, posePlacement(view, pose, width, height));
}

export function drawPlacedPose(ctx, image, pose, p) {
  ctx.save();
  ctx.translate(p.x, p.y);
  if (p.angle) ctx.rotate(p.angle);
  ctx.scale(pose.flip ? -p.scale : p.scale, p.scale);
  ctx.drawImage(image, -p.ax, -p.ay);
  ctx.restore();
}
