// 指针速度按模型像素/秒表示。局部弯曲和全身牵引共用抓点，动画时钟独立于 MCP。
import { canvasPixel } from './head-press.mjs';

export const GRIP_DISTANCE = 4;
export const SWING_DEGREES = Object.freeze({ Ahoge: 54, Tail: 108 });
export const SWING_SECONDS = 2.8;
// 正面贴图上躯干与头部之间的重心，和两只鞋底之间的支点。
export const BODY_CENTER = Object.freeze([550, 1020]);
export const FOOT_CENTER = Object.freeze([550, 1733]);
const limitGrip = (v, max) => Math.min(max, Math.max(-max, v));
const toRad = Math.PI / 180;
const gripAngle = (x, y, a) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
function easeGrip(t) {
  t = Math.min(1, Math.max(0, t));
  return t*t*(3-2*t);
}

// 桌面会为保留完整头部把画面推回工作区。用显示出来的抓点计算离手和换抓，
// 否则边缘的这段偏移会在回正时消失，导致脚滑向原本的鼠标位置。
function visibleAnchor(frame, unit, rotation) {
  if (!frame.screenOffset) return frame.anchor;
  const [dx,dy] = gripAngle(...frame.screenOffset,-rotation);
  return [frame.anchor[0]+dx/unit, frame.anchor[1]+dy/unit];
}

// 只有松开尾巴才会改变最终站立位置。先求离手一瞬间重心实际在哪里，
// 再算短暂滑行和下落。后续的摆角、尾鳍形变都不参与决定落点。
function releaseTail(s, point, floor, cancelled) {
  const [cx,cy] = BODY_CENTER;
  const [rx,ry] = gripAngle(cx-point[0], cy-point[1], s.angle);
  const from = [s.anchor[0]+rx-cx, s.anchor[1]+ry-cy];
  const [vx,vy] = gripAngle(s.vx,s.vy,-s.rotation);
  const strength = cancelled ? 0 : Math.min(1, Math.hypot(s.angle,s.speed*.06)*2);
  const slide = strength*56*Math.tanh((vx-ry*s.speed)*.00072);
  const drop = strength*(60+42*Math.tanh((vy+rx*s.speed)*.00055));
  // 直立时若下方空间不足，只收掉本次提尾巴新增的下移量。保留用户原本的贴边拖放。
  const maxDrop = Math.abs(Math.sin(s.rotation/2)) < 1e-6 ? Math.max(0,floor/s.unit) : Infinity;
  return { from, to:[from[0]+slide, Math.min(maxDrop,from[1]+drop)] };
}

export function landingOffset(landing, width, rotation) {
  if (!landing) return { x:0, y:0 };
  const [x,y] = gripAngle(...landing,rotation*toRad);
  return { x:x*width/1152, y:y*width/1152 };
}

// 两只鞋底略有高低差。用原图鞋底轮廓拟合倾斜时最低点，避免左右换脚时穿地。
function soleLift(angle) {
  const roll = Math.abs(Math.sin(angle));
  return Math.max(0,60*roll+50*roll*roll-(angle<0 ? 3 : 0));
}

// 脚站稳后若头部即将碰到边缘，单独收住朝墙一侧的摆幅，避免每次摆动都把脚推走。
// 复用网页和桌面的实际头部边界。连直立都放不下时，仍交给原有的头部夹取逻辑。
export function fitLandingSwing(g, fits) {
  if (!g?.plant || !g.angle) return;
  const y = g.anchor[1]+g.plant*soleLift(g.angle);
  const pose = scale => {
    const angle = g.angle*scale;
    return { ...g, angle, anchor:[g.anchor[0],y-g.plant*soleLift(angle)] };
  };
  if (fits(pose(1.25)) || !fits(pose(0))) return;
  let low=0, high=1.25;
  for (let i=0;i<11;i++) {
    const mid=(low+high)/2;
    if (fits(pose(mid))) low=mid;
    else high=mid;
  }
  // 使用最后 20% 的角度余量减速，避免抵达极限时突然停住。
  const k=low ? low*(.8+.2*Math.tanh((1/low-.8)/.2)) : 0;
  const adjusted=pose(1-g.plant*(1-k));
  g.angle=adjusted.angle;
  g.anchor=adjusted.anchor;
}

// 从当前抓点反算转动后的平移，让形变、呼吸和全身摆动都不会把指针从呆毛/尾巴甩开。
// origin 为 CSS 旋转中心在模型中的位置，rotation 为外部旋转。返回屏幕坐标系的额外位移。
export function gripTransform(g, origin, width, rotation) {
  if (!g?.dragged) return { x: 0, y: 0, rotation: 0 };
  const point = g.pivot ?? g.point;
  const [u,v] = gripAngle(point[0]-origin.x, point[1]-origin.y, g.angle);
  const [dx,dy] = gripAngle(g.anchor[0]-origin.x-u, g.anchor[1]-origin.y-v, rotation * toRad);
  const unit = width/1152;
  return { x: (dx + g.driftX) * unit, y: (dy + g.driftY) * unit, rotation: g.angle/toRad };
}

export class PartGrip {
  // 局部运动是本地显示偏好，复位和换抓都保留选择。
  layeredInertia = false;

  reset() {
    this.state = null;
    // 外部中断手势（例如窗口隐藏）时可能收不到 pointerup，一并清除绑定中的指针。
    this.releasePointer?.();
  }

  down(hit, x, y, unit, now, rotation = 0, frame) {
    // 回摆途中再次抓取时，初始位置包含上一帧的旋转和滑行，不能用裸贴图坐标。
    const prior = frame?.dragged ? frame : null;
    const anchor = [hit.x, hit.y];
    if (prior) {
      const point = prior.pivot ?? prior.point;
      const [u,v] = gripAngle(hit.x-point[0], hit.y-point[1], prior.angle);
      const [dx,dy] = gripAngle(prior.driftX, prior.driftY, -rotation*toRad);
      const [ax,ay] = visibleAnchor(prior,unit,rotation*toRad);
      anchor[0] = ax+u+dx;
      anchor[1] = ay+v+dy;
    }
    this.state = {
      part: hit.id, hit, anchor, rotation: rotation * toRad,
      returning: this.state?.dragged && !this.state.held ? this.state : this.state?.returning ?? null,
      startX: x, startY: y, x, y, unit: Math.max(.02, unit),
      lastMove: now, lastTick: now, vx: 0, vy: 0, angle: prior?.angle ?? 0, speed: 0,
      held: true, dragged: false, pull: prior?.part === hit.id ? prior.pull : 0, tension: 0, release: null,
      mid: 0, midSpeed: 0, tip: 0, tipSpeed: 0,
      torso: 0, torsoSpeed: 0, skirt: 0, skirtSpeed: 0, hem: 0, hemSpeed: 0, feet: 0, feetSpeed: 0,
      mix: this.layeredInertia ? 1 : 0, airborne: 1,
    };
  }

  move(x, y, now) {
    const s = this.state;
    if (!s?.held) return;
    if (!s.dragged && Math.hypot(x - s.startX, y - s.startY) <= GRIP_DISTANCE) return;
    if (x === s.x && y === s.y) return;
    // 按事件时间推进，低帧率下也不会用最后一次鼠标速度代替整帧的轨迹。
    if (s.dragged) this.#advance(s,now);
    // 只过滤摆动的驱动力，抓点仍跟着真实指针。慢拖保持线性，斜甩和横甩共用同一上限。
    const elapsed = Math.max(1,now-s.lastMove);
    const dt = Math.min(90,elapsed);
    const dx = x-s.x, dy = y-s.y, distance = Math.hypot(dx,dy);
    const raw = 1000*distance/dt/s.unit;
    const rate = raw < 520 ? raw : 520+690*Math.tanh((raw-520)/690);
    // 停住再起步时丢掉已经衰减的旧速度，也不把一条突跳事件当成持续加速。
    const weight = 1-Math.exp(-Math.min(dt,32)/40);
    const keep = (1-weight)*Math.exp(-Math.max(0,elapsed-40)/55);
    s.vx = s.vx*keep + weight*rate*dx/distance;
    s.vy = s.vy*keep + weight*rate*dy/distance;
    s.x = x; s.y = y; s.lastMove = now;
    if (!s.dragged) {
      if (s.returning) {
        for (const key of ['angle','speed','mid','midSpeed','tip','tipSpeed','torso','torsoSpeed',
          'skirt','skirtSpeed','hem','hemSpeed','feet','feetSpeed','mix','airborne']) s[key] = s.returning[key];
        if (s.part === s.returning.part) s.pull = s.returning.pull;
        s.returning = null;
      }
      s.dragged = true;
      s.started = now;
      s.lastTick = now;
    }
  }

  up(now, cancelled = false, frame, floor = Infinity) {
    const s = this.state;
    if (!s?.held) return;
    if (cancelled && !s.dragged) { this.state = s.returning; return; }
    if (s.dragged) this.sample(now);
    s.held = false;
    s.release = now;
    const energy = cancelled ? 0 : Math.exp(-Math.max(0, now-s.lastMove)/65);
    s.vx *= energy; s.vy *= energy;
    if (!s.dragged) return;
    if (s.part === 'Tail') {
      const held = frame?.part === 'Tail' && frame.held && frame.hit === s.hit;
      const point = held && frame.point ? frame.point : [s.hit.x,s.hit.y];
      if (held) s.anchor = visibleAnchor(frame,s.unit,s.rotation);
      s.landing = releaseTail(s,point,floor,cancelled);
    } else if (!cancelled) {
      // 短促甩动在第一帧前松手也有惯性。静止悬挂时，发根松开会有一次较轻的回弹。
      const [vx] = gripAngle(s.vx,s.vy,-s.rotation);
      const impulse = 1.35*Math.tanh(vx*.00092);
      const recoil = Math.max(0,1-Math.hypot(s.angle,s.speed*.12,impulse*.2)*3);
      const direction = Math.sign(s.angle+.12*(s.speed+impulse) || 1);
      s.speed = limitGrip(s.speed + impulse + direction*recoil*2.2,8.6);
    }
  }

  sample(now) {
    const s = this.state;
    if (!s) return null;
    // 回摆中又轻点时，局部扭动叠在原来的运动上，避免松开时身体突然跳回正面。
    if (s.returning) {
      const frame = this.#sampleState(s.returning, now);
      if (frame) {
        const tap = this.#sampleState(s, now);
        if (tap?.part === frame.part) frame.twist = limitGrip(frame.twist + tap.twist, 1);
        else if (tap) frame.tap = tap;
        return frame;
      }
      s.returning = null;
      s.angle = s.pull = 0;
      // 按着新部位等旧摆动完全停下后，画布已经接管落点，不再叠加上次离手偏移。
      s.anchor = [s.hit.x,s.hit.y];
    }
    const frame = this.#sampleState(s, now);
    if (!frame && !s.held) this.reset();
    return frame;
  }

  #advance(s,now) {
    const hair = s.part === 'Ahoge';
    const rest = hair ? limitGrip(Math.atan2(551-s.hit.x, 1070-s.hit.y), .19) : -76*toRad;
    const max = SWING_DEGREES[s.part]*toRad;
    // 弹簧按秒积分。长时间切到后台时只补最近一段，避免恢复窗口时追算全部历史。
    let dt = Math.min(SWING_SECONDS,Math.max(0,now-s.lastTick)/1000);
    s.lastTick = now;
    const [ux,uy] = gripAngle(s.vx,s.vy,-s.rotation);
    while (dt > 0) {
      const h = Math.min(1/180,dt);
      const t = now - (dt-h*.5)*1000;
      const decay = s.held ? Math.exp(-Math.max(0,t-s.lastMove)/95) : 0;
      const vx = ux*decay, vy = uy*decay;
      const drive = hair ? vx*.00036 : vx*.00019 + vy*.00016;
      const target = s.held ? rest + drive : 0;
      // 尾巴刚提起和首次落脚时吸收一部分冲击，其余时间保留多次往返的动量。
      const elapsed = (t-(s.held ? s.started : s.release))*.001;
      const damping = (s.held ? 2.65 : 3) + (hair ? 0 : (s.held ? 2.3 : 3.4)*(1-easeGrip((elapsed-.17)/.2)));
      const k = hair ? 81 : 68;
      // 接近极限时渐进刹车。换抓呆毛时允许继承尾巴的大倾角，再连续摆回正常范围。
      const edge = hair ? .55 : .74;
      const brake = s.angle*s.speed>0 ? 28*easeGrip((Math.abs(s.angle)/max-edge)/(1-edge)) : 0;
      // 连续大幅反向拖动会给摆动反复加速。仅在高速区额外耗散动量，不改变小幅回摆的节奏。
      const drag = 9*easeGrip((Math.abs(s.speed)-(hair ? 4 : 6.2))/2.5);
      s.speed = limitGrip(s.speed+h*(k*(target-s.angle)-(damping+brake+drag)*s.speed),8.6);
      const limit = Math.max(max,Math.abs(s.angle));
      const next = s.angle + h*s.speed;
      s.angle = limitGrip(next,limit);
      if (s.angle !== next) s.speed = 0;
      s.tension += h*(320*((s.held ? 1 : 0)-s.pull) - 21*s.tension);
      s.pull += h*s.tension;
      // 发束保留自己的绝对角度。重力把头发往下带，横移时发束逆着移动方向拖曳。
      // 发梢只跟随中段，不直接追身体，因而可以在身体已经折返时继续沿原方向移动。
      const lateral = vx*Math.cos(s.angle)+vy*Math.sin(s.angle);
      const flow = s.angle-.22*Math.sin(s.angle)+limitGrip(.00008*lateral,.26);
      s.midSpeed += h*(520*(flow-s.mid)-28*s.midSpeed);
      s.mid += h*s.midSpeed;
      s.tipSpeed += h*(245*(s.mid-s.tip)-16*s.tipSpeed);
      s.tip += h*s.tipSpeed;
      // 躯干先跟随整体倾角。裙身带动裙边，腿脚从躯干独立跟随，不由布料拉着走。
      // 始终保留运动相位，途中切换显示或换抓时只需平滑改变权重。
      const gravity = Math.sin(s.angle);
      s.torsoSpeed += h*(1080*(s.angle-.025*gravity+.000024*lateral-s.torso)-43*s.torsoSpeed);
      s.torso += h*s.torsoSpeed;
      s.skirtSpeed += h*(488*(s.torso-.05*gravity+.000046*lateral-s.skirt)-25*s.skirtSpeed);
      s.skirt += h*s.skirtSpeed;
      s.hemSpeed += h*(210*(s.skirt-.06*gravity+.00005*lateral-s.hem)-14*s.hemSpeed);
      s.hem += h*s.hemSpeed;
      s.feetSpeed += h*(175*(s.torso-.07*gravity+.00003*lateral-s.feet)-17*s.feetSpeed);
      s.feet += h*s.feetSpeed;
      s.mix = Math.max(0,Math.min(1,s.mix+(this.layeredInertia ? h : -h)/.14));
      if (s.held) s.airborne = Math.min(1,s.airborne+h/.14);
      else if (s.landing) s.airborne = Math.min(s.airborne,1-easeGrip((elapsed-.10)/.18));
      dt -= h;
    }
  }

  #sampleState(s, now) {
    const hair = s.part === 'Ahoge';
    const age = s.held ? 0 : Math.max(0, (now-s.release)/1000);
    if (!s.dragged) {
      if (s.held) return null;
      if (age >= (hair ? .54 : .68)) return null;
      // 轻点只弯曲当前部位。先蓄力，再反向越过原位，衰减停稳。
      const wave = Math.sin(age*(hair ? 27 : 21)) * Math.exp(-age*(hair ? 9 : 7)) * 1.62;
      return { part: s.part, twist: wave, pull: 0, dragged: false };
    }
    if (age >= SWING_SECONDS) return null;
    this.#advance(s,now);
    const decay = Math.exp(-Math.max(0, now-s.lastMove)/85);
    const [vx,vy] = gripAngle(s.vx*decay, s.vy*decay, -s.rotation);
    const fade = easeGrip((SWING_SECONDS-age)/.58);
    const coast = hair ? Math.sin(age*11)*Math.exp(-age*6.8)*.048 : 0;
    const blend = easeGrip(s.mix)*fade;
    const frame = {
      part: s.part, dragged: true, held: s.held, reaction: s.held || age < .32,
      anchor: s.anchor, hit: s.hit, follow: 1-easeGrip(age/.45),
      angle: s.angle*fade, driftX: s.vx*coast, driftY: s.vy*coast, pull: s.pull,
      hairMid: Math.tanh(2.9*(s.angle-s.mid))*fade, hairTip: Math.tanh(2.5*(s.angle-s.tip))*fade,
      torso: Math.tanh(5*(s.angle-s.torso))*blend,
      skirt: Math.tanh(3.8*(s.torso-s.skirt))*blend,
      hem: Math.tanh(2*(s.torso-s.hem))*blend,
      feet: Math.tanh(2.35*(s.torso-s.feet))*blend*s.airborne,
      twist: limitGrip((hair ? vx : vy)*.0002, .65)*s.pull,
    };
    if (s.landing) {
      const {from,to} = s.landing;
      const plant = easeGrip((age-.16)/.16);
      const progress = [1-(1-Math.min(1,age/.34))**3,easeGrip(age/.26)];
      frame.pivot = BODY_CENTER.map((v,i)=>v+(FOOT_CENTER[i]-v)*plant);
      frame.anchor = frame.pivot.map((v,i)=>v+from[i]+(to[i]-from[i])*progress[i]);
      frame.plant = plant;
      frame.anchor[1] -= plant*soleLift(frame.angle);
      frame.landing = to;
    }
    return frame;
  }

  bind(canvas, pick, animate, getRotation, getFrame, getFloor) {
    this.unbind?.();
    let pointer = null;
    const release = this.releasePointer = () => {
      if (pointer == null) return;
      const id = pointer;
      pointer = null;
      try { canvas.releasePointerCapture(id); } catch {}
    };
    const point = e => [e.screenX ?? e.clientX, e.screenY ?? e.clientY];
    const down = e => {
      if (e.button !== 0 || e.isPrimary === false || pointer != null) return;
      const xy = canvasPixel(canvas, e.clientX, e.clientY);
      const hit = xy && pick(...xy);
      if (!hit) return;
      const style = getComputedStyle(canvas);
      const unit = Math.min(parseFloat(style.width)/1152, parseFloat(style.height)/2048);
      pointer = e.pointerId;
      this.down(hit, ...point(e), unit, performance.now(), getRotation(), getFrame?.());
      try { canvas.setPointerCapture(pointer); } catch {}
    };
    const move = e => {
      if (pointer == null || pointer !== e.pointerId) return;
      this.move(...point(e), performance.now());
      if (this.state?.dragged) animate();
    };
    const up = e => {
      if (pointer == null || (e.pointerId != null && e.pointerId !== pointer)) return;
      this.up(performance.now(), e.type !== 'pointerup',getFrame?.(),getFloor?.());
      release();
      animate();
    };
    const events = { pointerdown:down, pointermove:move, pointerup:up, pointercancel:up, lostpointercapture:up };
    for (const [type, fn] of Object.entries(events)) canvas.addEventListener(type, fn);
    globalThis.addEventListener('blur', up);
    this.unbind = () => {
      for (const [type, fn] of Object.entries(events)) canvas.removeEventListener(type, fn);
      globalThis.removeEventListener('blur', up);
      this.reset();
      this.releasePointer = null;
    };
  }
}
