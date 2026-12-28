// 正面木偶的局部形变。所有坐标都在原画的 1152 × 2048 空间中。
// 仅依赖给定的时间和控制量，暂停、跳转和离线采样不会依赖上一帧或帧率。
const { sin, cos, PI } = Math;
const clamp = x => Math.min(1, Math.max(0, x));
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
function turn(x, y, cx, cy, r) {
  const u = x - cx, v = y - cy, c = cos(r), s = sin(r);
  return [cx + u*c - v*s, cy + u*s + v*c];
}

// 18 秒中含四次长短、深浅略有差别的呼吸，重心转移比呼吸慢。
// 正值表示吸气。身体先动，衣物与头发依次滞后，呼气占用稍长时间。
export const IDLE_PERIOD = 18;
// 四次呼吸配合五次眨眼。上下眼睑依次经过三档半睁，睁开比合上略慢。
const BLINKS = [0, 3.6, 7.94, 11.15, 15.43];
const BLINK_DURATION = .244;
// 仅有自动眨眼的静止桌宠可直接等到下次合眼。正在眨眼时返回零。
export function untilIdleBlink(t) {
  const phase = ((t % IDLE_PERIOD) + IDLE_PERIOD) % IDLE_PERIOD;
  for (const at of BLINKS) {
    if (phase < at) return at - phase;
    if (phase <= at + BLINK_DURATION) return 0;
  }
  return IDLE_PERIOD - phase;
}

export function idleBlink(t) {
  const phase = ((t % IDLE_PERIOD) + IDLE_PERIOD) % IDLE_PERIOD;
  for (const at of BLINKS) {
    const d = phase - at;
    if (d < 0 || d > BLINK_DURATION) continue;
    if (d < .061) return .55 * d/.061;
    if (d < .091) return .55 + .45 * (d-.061)/.03;
    if (d < .112) return 1;
    if (d < .142) return 1 - .45 * (d-.112)/.03;
    return .55 * (1-(d-.142)/.102);
  }
  return 0;
}

export function breathAt(t) {
  const w = (t % IDLE_PERIOD) * 2 * PI / IDLE_PERIOD;
  const a = w * 4 + .22*sin(w-.5) + .08*sin(w*2+.7);
  return (sin(a) + .098*sin(2*a+.7)) * (.92 + .08*sin(w+.3));
}

export function makePose(t, state, motion = {}) {
  const p = state.params;
  const gain = state.idle ? p.breath : 0;
  const hair = p.hairSway ?? 1;
  // 鼠标牵引和待机呼吸的时钟独立。只让松散的发束跟随，发根始终贴住头部。
  const mid = motion.grip?.hairMid ?? 0, tip = motion.grip?.hairTip ?? 0;
  const torso = motion.grip?.torso ?? 0;
  const skirt = motion.grip?.skirt ?? 0, hem = motion.grip?.hem ?? 0;
  const feet = motion.grip?.feet ?? 0;
  const sway = Math.min(1.16,hair);
  const hands = p.handSway ?? 1;
  const tailGain = p.tailSway ?? 1;
  const liftOff = motion.lift ?? 0;
  const time = (t % IDLE_PERIOD) * 2 * PI / IDLE_PERIOD;
  const wave = (n, d=0) => gain * sin(time*n+d);
  const inhale = delay => gain * breathAt(t - delay);
  const breath = inhale(0);
  const lift = inhale(.105);
  const tilt = p.bodyX * .026 + wave(2,.7)*.0065 + wave(1,1.8)*.0025;
  const shift = 4.2*wave(2,.7) + 1.2*wave(3,1.8);
  const chestX = shift + 485*tilt;
  const stretch = motion.squash ?? 0;
  const bob = motion.bodyY ?? 0;
  const root = (x,y) => {
    const w = 1 - smooth(1170,1570,y);
    const [rx,ry] = turn(x,y,547,1530,tilt*w);
    const u = rx + shift*w, v = ry + bob + (y-1530)*stretch*w;
    // 肩颈为支点。上衣、手袖、裙腰及围裙共用这一变换。
    return torso ? turn(u,v,547,1010+bob,-.046*torso) : [u,v];
  };

  const headAngle = p.lookX*.05 + tilt*.56 + wave(2,-.36)*.012 +
                    wave(3,1.8)*.004 + (motion.headRot ?? 0);
  const dx = chestX + p.lookX*10 + (motion.headX ?? 0);
  const dy = bob - 10.3*lift - p.lookY*8 + (motion.headY ?? 0) - 530*stretch;
  const head = (x,y) => {
    const [u,v] = turn(x,y,547,1000,headAngle);
    return [u+dx,v+dy];
  };
  const loose = 13*wave(2,-1.24) + 5*wave(3,.4) + 4*wave(5,.7);
  const tail = 25*wave(3,.45) + 9*wave(5,-.24);
  const tuft = 10*wave(4,-1.36) + 4.2*wave(7,1) + 3*wave(2,.5);
  const cloth = 6*wave(2,-.47) + 2.8*wave(4,-1.3);
  const ribbon = wave(5,-1.24);
  const handWave = motion.handR ?? 0;
  const hairLift = inhale(.34), elbowLift = inhale(.31), sleeveLift = inhale(.24);
  const flareLift = inhale(.32), finLift = inhale(.25);
  const sides = [-1,1].map(s => ({
    bend: s*(9*hairLift + 3*wave(4,.7*s)),
    curl: 12*wave(4,s), tip: 2.4*wave(3,s),
    lock: 4.8*wave(4,-1.1+s*.27)+3.7*wave(2,-1),
    fin: 7.2*finLift+5*wave(5,s*.45) + 2.6*wave(2,s)
  }));
  const arms = [-1,1].map(side => {
    const right = side > 0;
    const b = inhale(right ? .22 : .16);
    const drift = wave(3, right ? 1.4 : -.36);
    const pivotX = right ? 644 : 439;
    const pivotY = right ? 1128 : 1131;
    return {
      b, pivotX, pivotY,
      rot: hands*side*(.058*b + .023*drift) + (right ? handWave : 0),
      handX: side*(2.6*breath + hands*(3.3*b + 1.6*drift - 2.6*breath)) + (right ? 24*handWave : 0),
      handY: -8*breath + hands*(8*breath - 11.3*b - 1.4*drift) - (right ? 23*Math.abs(handWave) : 0),
    };
  });

  function point(id,x,y,flat=false) {
    const side = id.endsWith('_R') ? 1 : -1;
    const follow = sides[side>0 ? 1 : 0];
    // 原图的脸、两张动态表情面板和后发共用同一组头部变换。
    switch (id) {
      case 'Face': case 'Features': case 'Accents': case 'Hair_Back':
        return head(x,y);
      case 'Hair_Side_L': case 'Hair_Side_R': {
        const w = smooth(891,1395,y);
        const length = clamp((y-890)/500);
        const [u,v] = head(x,y);
        // 发梢跟随幅度较小，转头时不会跟着头顶硬转。两束的外轮廓略早于内侧回摆。
        const pull = clamp(.5 + side*(x-(side>0 ? 799 : 301))/285);
        const lag = (motion.headX ?? 0)*.61 + p.lookX*3.5;
        const bend = hair*(loose + follow.bend) - lag;
        const drag = w*(.82 + .26*pull);
        const end = smooth(.28,1,length);
        const swing = sway*(mid*(1-end) + tip*end);
        // 以内外缘各自的弧线带出长度差。横向弯曲时稍稍收起发尾，避免拉长贴图。
        const trail = w*swing*(86+13*pull);
        const tx = u + drag*bend + length*(1-length)*hair*follow.curl + headAngle*(y-1000)*w*.68 + trail + side*w*liftOff*39;
        // 大幅甩动叠加侧身时，左发梢在最后 36 像素内逐渐收住，避免切断或挤平边缘网格。
        return [tx < 36 ? 36*Math.exp((tx-36)/36) : tx,
                v + w*(hair*(5.3*lift + follow.tip) + headAngle*(547-x)*.65 - bob*.09)
                  - trail*(swing*.13+side*.075) - w*liftOff*52];
      }
      case 'Lock_L': case 'Lock_R': {
        const w = smooth(side>0 ? 916 : 930,side>0 ? 1036 : 1055,y);
        return head(x + w*(hair*follow.lock + sway*mid*16), y + w*hair*2*lift);
      }
      case 'Fringe': case 'Fringe_Shadow': {
        const v = id==='Fringe_Shadow' ? y-8 : y;
        const w = hair*smooth(628,880,v);
        const part = (x-536)/251;
        // 发根不动，额发中间、左右两端的末梢形变不同。投影沿用刘海的位移。
        const swing = 3.5*wave(2,-.62) + 2.3*wave(4,-1.3+part*.9) + .85*wave(6,part);
        return head(x+w*(swing + mid*8), y+w*(2.2*lift + 1.2*wave(4,part+.2)));
      }
      case 'Ahoge': {
        const w = hair*smooth(525,415,y);
        const tip = smooth(507,631,x);
        const grip = motion.grip?.tap?.part === id ? motion.grip.tap : motion.grip;
        if (grip?.part === id) {
          const weight = smooth(532,410,y);
          // 发根与头皮固定，靠近尖端的弧段弯得更多。向上拉时舒展原有弧度。
          const radius = Math.hypot(x-508,y-529);
          const [u,v] = turn(x,y,508,529,grip.twist*.56*smooth(24,164,radius));
          return head(u + w*(tuft*.78+tip*2.4*lift) + weight*grip.pull*8,
                      v + w*(tip*tuft*.85-3.1*lift) - weight*grip.pull*38);
        }
        return head(x + w*(tuft*.78+tip*2.4*lift-mid*14), y+w*(tip*tuft*.85-3.1*lift-mid*tip*10));
      }
      case 'Ribbon_L': case 'Ribbon_R': {
        const w = hair*smooth(side>0 ? 688 : 729, side>0 ? 767 : 810, y);
        return head(x+w*(side*5*ribbon+2.1*wave(4,.5)+mid*7), y+w*(1.7*lift+.9*side*ribbon));
      }
      case 'Fin_L': case 'Fin_R': {
        const w = smooth(198,401,side*(x-549));
        const flick = follow.fin;
        return head(x+side*w*(flick*.33), y-w*flick);
      }
      case 'Shoes': case 'Legs': {
        // 双鞋与脚踝刚性连接。大腿上端藏在裙内跟随腰部，脚落地后只允许上端继续动。
        const [u,v] = feet ? turn(x,y,550,1495,-.13*feet) : [x,y];
        const thigh = !flat && id==='Legs' ? 17*torso*(1-smooth(1500,1610,y)) : 0;
        return [u+thigh,v+bob];
      }
      case 'Tail': {
        const w = smooth(704,1081,x);
        const curl = smooth(1320,1080,y);
        // 尾根接在腰侧，外端继续由原来的牵引和尾鳍动作控制。
        if (torso) [x,y] = turn(x,y,547,1010,-.046*torso*(1-smooth(704,889,x)));
        const grip = motion.grip?.tap?.part === id ? motion.grip.tap : motion.grip;
        if (grip?.part === id) {
          const [u,v] = turn(x,y,701,1300,w*(grip.twist*.25-grip.pull*.13));
          // 尾柄带动两片尾鳍，鳍尖有更大的弯曲量。向右保留一点贴图余量。
          return [u + w*(tailGain*(4.5*wave(3,-.84)+curl*tail*.33) + grip.pull*14 - Math.abs(grip.twist)*40*curl),
                  v + bob + w*(tailGain*(tail+curl*6*wave(5,.3))-bob*.14 + grip.twist*curl*18)];
        }
        return [x + w*tailGain*(4.5*wave(3,-.84)+curl*tail*.33), y+bob+w*(tailGain*(tail+curl*6*wave(5,.3))-bob*.14-liftOff*65)];
      }
      case 'Skirt': case 'Apron': {
        const [u,v] = root(x,y);
        const w = smooth(1215,1580,y);
        const flare = (x-547)/315;
        // 从腰缝起整条裙子都随动。上段由裙身带动，朝花边逐渐混入下摆的延迟。
        // 围裙同一位置使用相同权重，腰结不从裙面滑开。
        // Canvas 每层只能做一次仿射变换。裙子和围裙共用腰部支点及同一摆角，
        // 避免按两张贴图各自的尺寸拟合弯曲时，腰缝跟着两层的中心滑动。
        const edgeWeight = flat ? .55 : .85*smooth(1280,1590,y);
        const bend = .105*(skirt + (hem-skirt)*edgeWeight);
        const trail = (flat ? y-1200 : Math.max(0,y-1200))*bend;
        const rise = (x-547)*bend*.65*(flat ? 1 : smooth(1200,1360,y)) + .5*bend*trail;
        return [u+w*(cloth+4.3*flare*flareLift)+trail,
                v-1.6*breath + w*(2.5*flare*cloth/6+1.4*lift-38*liftOff*flare*flare)-rise];
      }
      case 'Bodice': case 'Bow': {
        const [u,v] = root(x,y);
        const w = 1-smooth(1035,1250,y);
        if (id==='Bow') {
          const tip = smooth(1030,1100,y);
          return [u+tip*(1.8*wave(3,-1)+.018*(x-548)*lift),
                  v-9.1*lift+tip*2.4*wave(4,-1)];
        }
        const shoulder = smooth(1240,1080,y);
        return [u+(x-547)*.029*breath*shoulder, v-(1.6+8.1*w)*breath];
      }
      case 'Sleeve_L': case 'Sleeve_R': case 'Hand_L': case 'Hand_R': {
        const a = arms[side>0 ? 1 : 0];
        const isHand = id.startsWith('Hand');
        // 手背与袖口共享腕骨。袖子在肩头固定，袖肘比手掌晚回落。
        const cuff = isHand ? 1 : smooth(125,36,Math.hypot(x-a.pivotX,y-a.pivotY+25));
        const arm = isHand ? 1 : smooth(1016,1086,y);
        const weight = cuff*arm;
        const rot = a.rot * (isHand ? 1 : weight*.68);
        const [rx,ry] = turn(x,y,a.pivotX,a.pivotY,rot);
        const [u,v] = root(rx,ry);
        const slide = 1-smooth(1052,1250,y);
        const swell = side*(2.6*breath+hands*2.7*sleeveLift*(1-slide));
        const elbow = -(4.6*(breath+hands*(elbowLift-breath))+5.1*breath*slide);
        const tip = isHand ? hands*smooth(1126,1040,y) : 0;
        return [u + (1-weight)*swell + weight*a.handX + tip*(x-a.pivotX)*a.b*.014,
                v + (1-weight)*elbow + weight*a.handY - tip*1.3*a.b];
      }
      default: throw new Error('未知待机图层 ' + id);
    }
  }
  return { point, breath, head: { dx, dy, angle: headAngle } };
}
