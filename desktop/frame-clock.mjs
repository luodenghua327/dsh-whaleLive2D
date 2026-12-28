// 只改变采样频率。控制器、弹簧、口型与预设仍按实际经过的时间推进。
import { untilIdleBlink } from '../runtime/idle-pose.mjs';

function continuous(s) {
  return (s.idle && s.params.breath > 0) || (s.view === 'front' && s.talking && !s.mouth);
}

export function desktopRate(puppet) {
  if (puppet.dockPose?.phase === 'hidden') return 0;
  const { controller: ctl, press, grip, gripFrame } = puppet;
  const g = grip.state;
  if (puppet.dockPose?.flying || press.active || gripFrame || (g && (g.dragged || !g.held))) return 60;
  if (ctl.sequence) return ctl.sequence.start !== null ? 60 : 0;
  const s = ctl.state;
  const age = s.blinkAt == null ? Infinity : ctl.now() - s.blinkAt;
  if (s.motion || (age >= 0 && age < .2)) return 60;
  if (continuous(s)) return 30;
  const canBlink = s.view === 'front' && s.params.eyeOpen > 0 && !ctl.model.expressions[s.expression].eyes;
  return canBlink && s.autoBlink ? 30 : 0;
}

export function createFrameClock(puppet, afterDraw, clock = globalThis) {
  let live = false, frame = null, timer = null, off;
  let next = 0, previousRate = 0, dirty = false;
  function request() {
    if (live && frame === null) frame = clock.requestAnimationFrame(tick);
  }
  function wake() {
    if (!live || puppet.dockPose?.phase === 'hidden') return;
    dirty = true;
    if (timer !== null) { clock.clearTimeout(timer); timer = null; }
    request();
  }
  function tick(now) {
    frame = null;
    if (!live || puppet.dockPose?.phase === 'hidden') return;
    const rate = desktopRate(puppet);
    const faster = rate > previousRate;
    if (!faster && now + .6 < next) { request(); return; }
    // 末帧也必须画，才能清除回弹、收回牵引舞台并停在预设终点。
    dirty = false;
    puppet.draw();
    afterDraw();
    if (!live) return;
    if (!rate) { next = previousRate = 0; return; }
    const period = 1000 / rate;
    // 按累计时钟对齐高刷屏，掉帧、休眠和变速后不补画已经错过的帧。
    if (rate !== previousRate || now - next >= period) next = now;
    previousRate = rate;
    next += period;
    let delay = next - clock.performance.now() - 16;
    if (rate === 30 && !continuous(puppet.controller.state)) {
      delay = Math.max(delay, untilIdleBlink(puppet.lastDrawn.t) * 1000);
    }
    if (delay > 3 && !dirty) {
      timer = clock.setTimeout(() => { timer = null; request(); }, delay);
    } else request();
  }
  return {
    start() {
      if (live) return;
      live = true;
      off = puppet.controller.onChange(wake);
      wake();
    },
    wake,
    stop() {
      live = false;
      off?.();
      off = null;
      if (timer !== null) clock.clearTimeout(timer);
      if (frame !== null) clock.cancelAnimationFrame(frame);
      timer = frame = null;
      next = previousRate = 0;
    },
  };
}
