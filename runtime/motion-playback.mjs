// 木偶短动作的纯时间映射：progress 由单次调用自己的 duration 归一化，
// 因此任意毫秒时长都会完整走完同一套曲线，结束后严格回到静止待机。
export const MOTION_VIEW_SEQUENCE = Object.freeze([
  'front', 'turn_three_quarter_left', 'turn_side_left', 'turn_back_three_quarter',
  'turn_back', 'turn_side_right', 'turn_three_quarter_right', 'front',
]);

export function motionProgress(motion) {
  const duration = Number.isFinite(motion?.duration) && motion.duration > 0 ? motion.duration : 0;
  const elapsed = Number.isFinite(motion?.elapsed) ? motion.elapsed : 0;
  if (!duration) return 0;
  return Math.min(1, Math.max(0, elapsed / duration));
}

export function motionOffsets(motion) {
  const o = { headRot: 0, headX: 0, bodyY: 0, handR: 0, viewIndex: null, squash: 0 };
  if (!motion || typeof motion.name !== 'string') return o;
  const p = motionProgress(motion);
  // 起点与终点直接返回零偏移，避免浮点残值让待机姿态抖动一帧。
  if (p <= 0 || p >= 1) { if (motion.name === 'spin') o.viewIndex = 'front'; return o; }
  switch (motion.name) {
    case 'nod':
      o.headRot = Math.sin(p * Math.PI * 4) * 0.06 * (1 - p);
      o.headY = Math.abs(Math.sin(p * Math.PI * 4)) * 8;
      break;
    case 'shake':
      o.headX = Math.sin(p * Math.PI * 6) * 18 * (1 - p);
      o.headRot = Math.sin(p * Math.PI * 6) * 0.05 * (1 - p);
      break;
    case 'wave':
      o.handR = Math.sin(p * Math.PI * 8) * 0.25 * Math.sin(p * Math.PI);
      o.sleeveR = o.handR * 0.4;
      break;
    case 'jump':
      o.bodyY = -Math.sin(p * Math.PI) * 60;
      o.squash = Math.sin(p * Math.PI) * 0.02;
      break;
    case 'spin':
      o.viewIndex = MOTION_VIEW_SEQUENCE[Math.min(MOTION_VIEW_SEQUENCE.length - 1, Math.floor(p * MOTION_VIEW_SEQUENCE.length))];
      break;
  }
  return o;
}