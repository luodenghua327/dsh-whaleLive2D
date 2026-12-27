// 鲸鱼娘分层木偶渲染器（Canvas 2D + 可选 WebGL 2 局部形变）。非官方 Cubism 运行时。
import { drawPlacedPose, posePlacement, presetPadding } from '../src/pose-sequence.mjs';
import { HeadPress, squeeze } from './head-press.mjs';
import { PartGrip } from './grip.mjs';
import { WhaleController } from '../src/controller.mjs';

import { IdleRig } from './idle-rig.mjs';
import { idleBlink } from './idle-pose.mjs';

// 离线预览与在线加载使用同一张依赖清单。
export function puppetFiles(model) {
  const files = new Set();
  for (const l of [...model.layers, ...(model.idleLayers ?? [])]) if (l.file) files.add(l.file);
  for (const m of model.mouths) files.add(`expr/mouth_${m}.png`);
  const eyes = new Set(Object.values(model.expressions).map((expr) => expr.eyes));
  eyes.add('wink_r');
  for (const frame of model.blinkFrames) eyes.add(frame.eyes);
  for (const e of eyes) if (e) files.add(`expr/eyes_${e}.png`);
  for (const file of Object.values(model.eyeIris)) files.add(file);
  files.add('expr/blush_soft.png'); files.add('expr/blush_strong.png');
  for (const f of ['anger', 'sweat', 'tear']) files.add(`expr/fx_${f}.png`);
  for (const v of Object.values(model.views)) if (v.file) files.add(v.file);
  return [...files];
}

// 临时表情只在牵引期间参与合成。松手后直接显示当时控制器的最新表情和口型。
const gripFaces = {
  Ahoge: { eyes: null, mouth: 'open_wide', blush: 'soft', fx: ['sweat'] },
  Tail: { eyes: 'squinch', mouth: 'wavy', blush: 'strong', fx: [] },
};

function drawSquinch(ctx) {
  // 沿脸部本身的倾角画出两只紧紧眯起的眼睛，刘海照常在其上方绘制。
  for (const [x,y,side] of [[450,858,1],[644,831,-1]]) {
    ctx.save();
    ctx.translate(x,y);
    ctx.rotate(-.135);
    ctx.scale(side,1);
    ctx.strokeStyle='#0e0910';
    ctx.lineWidth=15;
    ctx.lineCap='round';
    ctx.lineJoin='round';
    ctx.beginPath();
    ctx.moveTo(-38,-33);
    ctx.quadraticCurveTo(-9,-25,39,0);
    ctx.quadraticCurveTo(-4,13,-40,31);
    ctx.moveTo(28,0);
    ctx.lineTo(-31,-1);
    ctx.stroke();
    ctx.restore();
  }
}

function mouthFrame(state, t) {
  if (state.mouthOverride) return state.mouthOverride;
  if (state.talking) {
    const v = (Math.sin(t * 14) + 1) / 2;
    return v > 0.66 ? 'open_wide' : v > 0.33 ? 'open_small' : 'closed';
  }
  if (state.params.mouthOpen > 0.05) return state.params.mouthOpen > 0.6 ? 'open_wide' : 'open_small';
  return state.mouth;
}

// 立姿与单图共用同一模型坐标系。每个视角自己的躯干支点落在正面的对应点，
// 避免把带有偏心尾巴的整张 PNG 居中时，角色在切换瞬间上下或左右跳动。
function idlePlacement(model, view, pose, W, H, unit) {
  const [ax, ay] = view.anchor;
  const [cx, cy] = model.views.front.anchor;
  const { width, height } = model.canvas;
  return {
    ax, ay,
    x: W / 2 + (cx - width / 2 + pose.x * width / 100) * unit,
    y: H / 2 + (cy - height / 2 + pose.y * height / 100) * unit,
    scale: unit * pose.scale, angle: pose.rotation * Math.PI / 180,
  };
}

export class WhalePuppet {
  #irisCanvas = null;
  #gripActive = false;

  constructor(canvas, baseUrl = '../') {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.baseUrl = baseUrl;
    this.rig = null;
    this.classic = false;
    this.press = new HeadPress();
    this.grip = new PartGrip();
    this.gripFrame = null;
    this.headFrame = null;
    this.images = new Map();
    this.manualTime = null; // 截图/测试时可固定时间
    this.padding = { x: 0, y: 0 };
  }

  // 保留逻辑画布尺寸，额外的像素只用来容纳伸出原窗口的部分。
  setPresetPadding(enabled, w = this.canvas.width - 2 * this.padding.x, h = this.canvas.height - 2 * this.padding.y) {
    const pad = enabled ? presetPadding(w, h) : { x: 0, y: 0 };
    // Canvas 的位图尺寸是整数。先对两边的留白取整，确保反复切换不丢像素。
    const x = Math.ceil(pad.x), y = Math.ceil(pad.y);
    const width = w + 2 * x, height = h + 2 * y;
    if (this.canvas.width === width && this.canvas.height === height &&
        this.padding.x === x && this.padding.y === y) return;
    this.padding = { x, y };
    this.canvas.width = width;
    this.canvas.height = height;
    this.draw();
  }

  async load(bundle) {
    this.loaded = false;
    this.press.dispose();
    this.grip.unbind?.();
    this.resetGrip();
    this.headFrame = null;
    const model = bundle?.model ?? await (await fetch(this.baseUrl + 'runtime/model.json')).json();
    this.model = model;
    this.images.clear();
    this.controller = new WhaleController(model);
    let complete = Boolean(model.idleLayers?.length);
    await Promise.all(puppetFiles(model).map((f) => new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => { this.images.set(f, img); res(); };
      img.onerror = () => {
        if (!f.startsWith('idle/')) { rej(new Error('加载失败 ' + f)); return; }
        complete = false;
        console.warn('补画素材缺失，改用原图层', f);
        res();
      };
      if (bundle && !bundle.images?.[f]) { img.onerror(); return; }
      img.src = bundle ? bundle.images[f] : this.baseUrl + 'assets/' + f;
    })));
    this.rig?.dispose();
    this.rig = null;
    if (complete) {
      try { this.rig = new IdleRig(model, this.images); }
      catch (err) { console.warn('补画素材不可用，改用原图层', err); }
    }
    if (this.canvas.addEventListener) {
      const animate = () => {
        // 拖动已通知外层扩窗时，切换视角可能抢在第一帧之前。必须成对通知收回。
        if (this.grip.state?.dragged) this.#gripActive = true;
        // 只手动绘制一帧的嵌入页面也可响应点击。已有渲染循环时直接共用。
        if (!this.raf && !this.pressRaf) {
          const update=()=>{
            this.pressRaf=null;
            if (!this.loaded || this.raf) return;
            this.draw();
            if (this.press.active || this.grip.state) this.pressRaf=requestAnimationFrame(update);
          };
          this.pressRaf=requestAnimationFrame(update);
        }
      };
      if (this.rig) this.grip.bind(this.canvas, (px,py) => this.pickGrip(px,py), animate,
        () => this.controller.state.transform?.rotation ?? 0, () => this.gripFrame, () => this.gripFloor?.());
      this.press.bind(this.canvas, () => this.grip.state?.held ? null : this.headFrame, animate);
    }
    this.loaded = true;
    return this;
  }

  time() { return this.manualTime ?? performance.now() / 1000; }

  start() {
    this.stop();
    const loop = () => { this.draw(); this.raf = requestAnimationFrame(loop); };
    loop();
  }
  stop() {
    cancelAnimationFrame(this.raf);
    cancelAnimationFrame(this.pressRaf);
    this.raf = this.pressRaf = null;
  }
  dispose() {
    this.stop();
    this.press.dispose();
    this.grip.unbind?.();
    this.resetGrip();
    this.headFrame = null;
    this.rig?.dispose();
    this.rig = null;
    this.images.clear();
    this.loaded = false;
  }

  pickGrip(px,py) {
    const m=this.headFrame?.matrix;
    if (!m || this.classic || this.currentView !== 'front' || !this.rig || this.controller.sequence ||
        this.lastDrawn?.renderer === 'classic' || this.controller.state.motion?.name === 'spin') return null;
    const det=m.a*m.d-m.b*m.c;
    if (!det) return null;
    const x=((px-m.e)*m.d-(py-m.f)*m.c)/det;
    const y=((py-m.f)*m.a-(px-m.e)*m.b)/det;
    return this.rig.pickGrip(x,y);
  }

  resetGrip() {
    this.grip.reset();
    this.#placeGrip(null,true);
  }

  #placeGrip(g,reset = false) {
    const wasDragging=this.#gripActive;
    const landing=reset || g?.dragged ? undefined : this.gripFrame?.landing;
    this.#gripActive=Boolean(g?.dragged);
    if (g?.dragged) {
      g.point=this.rig.gripPoint(g.hit);
      if (!g.pivot) g.anchor=g.anchor.map((value,i)=>g.point[i]+(value-g.point[i])*g.follow);
    }
    this.gripFrame=g;
    if (g?.dragged || wasDragging) this.onGripFrame?.(g?.dragged ? g : null,landing);
  }

  #blinkAmount(t, state) {
    // 新旧图层对比共用同一眨眼时刻。手动眨眼独立于自动节律。
    let closed = 0;
    if (state.autoBlink) closed = idleBlink(t);
    if (state.blinkElapsed != null) {
      closed = Math.max(closed, Math.sin((state.blinkElapsed / 0.2) * Math.PI));
    }
    closed = Math.max(closed, 1 - state.params.eyeOpen);
    return closed;
  }

  #motionOffsets(t, state) {
    const o = { headRot: 0, headX: 0, bodyY: 0, handR: 0, viewIndex: null, squash: 0 };
    const m = state.motion;
    if (!m) return o;
    const p = Math.min(1, m.elapsed / m.duration);
    switch (m.name) {
      case 'nod': o.headRot = Math.sin(p * Math.PI * 4) * 0.06 * (1 - p); o.headY = Math.abs(Math.sin(p * Math.PI * 4)) * 8; break;
      case 'shake': o.headX = Math.sin(p * Math.PI * 6) * 18 * (1 - p); o.headRot = Math.sin(p * Math.PI * 6) * 0.05 * (1 - p); break;
      case 'wave': o.handR = Math.sin(p * Math.PI * 8) * 0.25 * Math.sin(p * Math.PI); o.sleeveR = o.handR * 0.4; break;
      case 'jump': o.bodyY = -Math.sin(p * Math.PI) * 60; o.squash = Math.sin(p * Math.PI) * 0.02; break;
      case 'spin': {
        const seq = ['front', 'turn_three_quarter_left', 'turn_side_left', 'turn_back_three_quarter', 'turn_back', 'turn_side_right', 'turn_three_quarter_right', 'front'];
        o.viewIndex = seq[Math.min(seq.length - 1, Math.floor(p * seq.length))];
        break;
      }
    }
    return o;
  }

  draw() {
    if (!this.loaded) return;
    const amount=this.press.active ? this.press.sample(performance.now()) : 0;
    const ctx = this.ctx;
    const W = this.canvas.width, H = this.canvas.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const state = this.controller.getState();
    if ((this.grip.state || this.gripFrame) && (state.sequence || state.view !== 'front' ||
        state.motion?.name === 'spin' || this.classic || !this.rig)) this.resetGrip();
    const t = this.time();
    const model = this.model;
    const s = Math.min((W - 2 * this.padding.x) / model.canvas.width, (H - 2 * this.padding.y) / model.canvas.height);
    // 姿态序列始终直接绘制整图，包括 front.png。这里不叠加木偶、呼吸或嘴型。
    if (state.sequence) {
      const pose = state.sequence.sample;
      const view = model.views[pose.view];
      const placement = state.sequence.clip.idlePreset
        ? idlePlacement(model, view, pose, W, H, s)
        : posePlacement(view, pose, W, H);
      const { x, y, angle, scale, ay } = placement;
      const foot = (1733-ay)*scale;
      squeeze(ctx, amount, x-Math.sin(angle)*foot, y+Math.cos(angle)*foot, angle);
      this.headFrame={view:pose.view,matrix:ctx.getTransform?.(),placement,flip:pose.flip};
      drawPlacedPose(ctx, this.images.get(view.file), pose, placement);
      this.currentView = pose.view;
      this.lastDrawn = { view: pose.view, t, frame: pose.index, position: state.sequence.position };
      return;
    }
    const mo = this.#motionOffsets(t, state);
    const view = mo.viewIndex ?? state.view;
    this.currentView = view;

    // 适配画布：以模型 1152x2048 为坐标
    ctx.setTransform(s, 0, 0, s, (W - model.canvas.width * s) / 2, (H - model.canvas.height * s) / 2);

    const idle = state.idle;
    const breath = idle ? Math.sin(t * 1.6) * state.params.breath : 0;
    const sway = idle ? Math.sin(t * 0.9) : 0;

    if (view !== 'front') {
      const img = this.images.get(model.views[view].file);
      ctx.save();
      ctx.translate(0, breath * 4 + mo.bodyY);
      // 两张俯仰图的尾尖到右边界只有 18 像素，保持脚底固定并限制横向放大。
      const widen = view==='angle_look_up' || view==='angle_look_down' ? .025 : .05;
      squeeze(ctx, amount, model.views[view].anchor?.[0] ?? 576, 1733, 0, widen);
      this.headFrame={view,matrix:ctx.getTransform?.()};
      ctx.drawImage(img, 0, 0);
      ctx.restore();
      this.lastDrawn = { view, t };
      return;
    }

    // 先给整个人物设置同一个变换。头部只参与命中判断，所有部件沿脚底一起回弹。
    const p = state.params;
    // 摆尾调到 150% 时，尾尖比默认姿态更靠近画布右边。逐步留出约 6 px。
    const extraSwing = idle && this.rig && !this.classic ? Math.max(0, (p.tailSway ?? 1)*p.breath-1) : 0;
    squeeze(ctx, amount, 547, 1733+mo.bodyY, 0, .05-.02*extraSwing);
    const grip = this.grip.sample(performance.now());
    if (grip) mo.grip = grip;
    const reaction = grip?.reaction && gripFaces[grip.part];
    const lookX = reaction ? 0 : p.lookX, lookY = reaction ? 1 : p.lookY;
    const blink = reaction ? 0 : this.#blinkAmount(t, state);
    const expr = reaction || model.expressions[state.expression];
    // 固定眼型优先。眼睑、眼眶和虹膜总是从同一帧取，避免叠画默认黑边。
    const eyes = expr.eyes ?? model.blinkFrames.find((frame) => blink > frame.above)?.eyes;
    const openSide = eyes === 'wink_l' ? 'R' : eyes === 'wink_r' ? 'L' : null;

    const frame = { state, expr, eyes, openSide, lookX, lookY, t, mouth: reaction ? expr.mouth : mouthFrame(state, t) };
    if (this.rig && !this.classic) {
      // 只在素材或目光改变时刷新眼、口贴图，呼吸本身无需每帧重画静态表情。
      const keys = {
        Features: [eyes, expr.blush, lookX, lookY].join('|'),
        Accents: [frame.mouth, ...expr.fx].join('|')
      };
      const renderer = this.rig.draw(ctx, t, state, mo, keys, (target, plane) => {
        for (const layer of model.layers) {
          if (!layer.slot) continue;
          const accent = layer.slot === 'mouth' || layer.slot === 'fx';
          if (accent !== (plane === 'Accents')) continue;
          target.save();
          this.#drawLayer(layer, frame, target);
          target.restore();
        }
      });
      this.headFrame={view,matrix:ctx.getTransform?.(),head:this.rig.head};
      this.lastDrawn = { view, t, blink, eyes, mouth: frame.mouth, renderer };
      this.#placeGrip(grip);
      return;
    }
    const groupTransform = (g) => {
      const pv = model.pivots[g] ?? [0, 0];
      let rot = 0, dx = 0, dy = 0, sy = 1;
      const headRot = lookX * 0.05 + sway * 0.012 + mo.headRot + p.bodyX * 0.01;
      switch (g) {
        case 'head':
          rot = headRot; dx = lookX * 10 + mo.headX; dy = -lookY * 8 + (mo.headY ?? 0) + breath * 2; break;
        case 'ahoge':
          rot = headRot + Math.sin(t * 2.3) * 0.08 * (idle ? 1 : 0); dx = lookX * 10 + mo.headX; dy = -lookY * 8 + breath * 2; break;
        case 'hairSideL':
          rot = Math.sin(t * 1.3 + 0.5) * 0.025 * (idle ? 1 : 0) + lookX * 0.015; dx = lookX * 5; break;
        case 'hairSideR':
          rot = Math.sin(t * 1.3 + 2.0) * 0.025 * (idle ? 1 : 0) + lookX * 0.015; dx = lookX * 5; break;
        case 'finL':
          rot = Math.sin(t * 1.8) * 0.05 * (idle ? 1 : 0) + lookX * 0.02; dx = lookX * 8; dy = -lookY * 5; break;
        case 'finR':
          rot = -Math.sin(t * 1.8 + 1) * 0.05 * (idle ? 1 : 0) + lookX * 0.02; dx = lookX * 8; dy = -lookY * 5; break;
        case 'ribbonL':
          rot = Math.sin(t * 2.1) * 0.06 * (idle ? 1 : 0); dx = lookX * 9; dy = -lookY * 6; break;
        case 'ribbonR':
          rot = -Math.sin(t * 2.1 + 0.7) * 0.06 * (idle ? 1 : 0); dx = lookX * 9; dy = -lookY * 6; break;
        case 'tail':
          rot = Math.sin(t * 1.1) * 0.07 * (idle ? 1 : 0); break;
        case 'body':
          rot = p.bodyX * 0.025 + sway * 0.004; sy = 1 + breath * 0.006 + mo.squash; dy = breath * 1.5; break;
        case 'skirt':
          rot = p.bodyX * 0.02 + Math.sin(t * 1.2) * 0.008 * (idle ? 1 : 0); break;
        case 'sleeveL':
          rot = Math.sin(t * 1.6 + 0.3) * 0.015 * (idle ? 1 : 0); dy = breath * 2; break;
        case 'sleeveR':
          rot = -Math.sin(t * 1.6 + 0.3) * 0.015 * (idle ? 1 : 0) + (mo.sleeveR ?? 0); dy = breath * 2; break;
        case 'handL':
          dy = breath * 3; dx = Math.sin(t * 1.6) * 1.5 * (idle ? 1 : 0); break;
        case 'handR':
          dy = breath * 3; rot = mo.handR ?? 0; break;
        default: break;
      }
      ctx.translate(pv[0] + dx, pv[1] + dy);
      if (rot) ctx.rotate(rot);
      if (sy !== 1) ctx.scale(1, sy);
      ctx.translate(-pv[0], -pv[1]);
    };

    ctx.save();
    ctx.translate(0, mo.bodyY);
    for (const layer of model.layers) {
      ctx.save();
      groupTransform(layer.group);
      if (layer.id==='Face') this.headFrame={view,matrix:ctx.getTransform?.()};
      this.#drawLayer(layer, frame);
      ctx.restore();
    }
    ctx.restore();
    this.lastDrawn = { view, t, blink, eyes, mouth: frame.mouth, renderer: 'classic' };
  }

  #img(f) { return this.images.get(f); }

  #drawLayer(layer, c, ctx = this.ctx) {
    const { expr, eyes, openSide } = c;
    if (layer.file && !layer.slot) { ctx.drawImage(this.#img(layer.file), 0, 0); return; }
    switch (layer.slot) {
      case 'blush':
        if (expr.blush) ctx.drawImage(this.#img(`expr/blush_${expr.blush}.png`), 0, 0);
        break;
      case 'eyesOpen':
      case 'eyesBase':
      case 'eyesOrbit':
        if (eyes && !openSide) break;
        if (openSide) {
          ctx.beginPath();
          if (openSide === 'L') ctx.rect(0, 0, 547, 2048);
          else ctx.rect(547, 0, 605, 2048);
          ctx.clip();
        }
        if (layer.slot === 'eyesBase') this.#drawIris(layer.file, c, ctx);
        else ctx.drawImage(this.#img(layer.file), 0, 0);
        break;
      case 'lash':
        if (!eyes || layer.side === openSide) ctx.drawImage(this.#img(layer.file), 0, 0);
        break;
      case 'eyes':
        if (eyes === 'squinch') { drawSquinch(ctx); break; }
        if (eyes) {
          const iris = this.model.eyeIris[eyes];
          if (iris) this.#drawIris(iris, c, ctx);
          ctx.drawImage(this.#img(`expr/eyes_${eyes}.png`), 0, 0);
        }
        break;
      case 'mouth': {
        ctx.drawImage(this.#img(`expr/mouth_${c.mouth}.png`), 0, 0);
        break;
      }
      case 'fx':
        for (const f of expr.fx) ctx.drawImage(this.#img(`expr/fx_${f}.png`), 0, 0);
        break;
    }
  }

  #drawIris(file, { lookX, lookY }, target) {
    const img = this.#img(file);
    if (!lookX && !lookY) {
      target.drawImage(img, 0, 0);
      return;
    }
    // 让蓝色与高光在固定轮廓内移动，防止极限视线在眼眶内侧露出脸底。
    // 缓冲区仅覆盖两眼，避免逐帧清空整张 1152 × 2048 画布。
    const x = 390, y = 760, w = 320, h = 170;
    if (!this.#irisCanvas) {
      this.#irisCanvas = document.createElement('canvas');
      this.#irisCanvas.width = w;
      this.#irisCanvas.height = h;
    }
    const ctx = this.#irisCanvas.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(img, -x, -y);
    ctx.globalCompositeOperation = 'source-atop';
    ctx.drawImage(img, -x + lookX * 4, -y - lookY * 3);
    ctx.globalCompositeOperation = 'source-over';
    target.drawImage(this.#irisCanvas, x, y);
  }
}
