// 头部轻点。全部时间均为毫秒，独立于待机、口型和单图动作的时钟。
//
// 出处说明
// 本文件“头部按压挤压 + 回弹”的动作与手感参考自本机安装的 dsh-whale-widget
// v0.4.2（作者 MeteorNOX，https://github.com/MeteorNOX/DeepSeek-Balance-Whale-Widget ，
// MIT License；本机参考路径 %USERPROFILE%\.dsh\profiles\desktop\node_modules\dsh-whale-widget）：
//   - 下压比例：高度 0.88、宽度 1.05（以脚底/底部为支点）；
//   - 回弹：0.22 秒、cubic-bezier(.34, 1.56, .64, 1) 的带超调曲线；本文件用
//     rebound() 解析复现该曲线（a=.34、b=.64，超调 1.56）。
// 本插件为独立的 Canvas 2D 实现（点按触发：按下即完整播放 68ms 下压 + 220ms 回弹，
// 松手不影响），未引入参考项目的图片、声音或程序文件；dsh-whale-widget 的交互是
// “按住保持压扁、松开回弹”，与本插件的点按行为不同。完整说明见 README「致谢与出处」。
export const PRESS_IN_MS = 68;
export const PRESS_OUT_MS = 220;
export const PRESS_MS = PRESS_IN_MS + PRESS_OUT_MS;

// 每张图的头部中心、横纵半径和下巴下界。外接椭圆只用于初筛，点击时再查实际透明度。
// 头顶的呆毛也可以点。长发垂到肩部以下的部分、尾巴及侧鳍不属于头部。
export const HEAD_AREAS = {
  front: [547, 738, 286, 274, 996],
  angle_look_up: [544, 653, 259, 211, 834],
  angle_look_down: [517, 774, 297, 322, 1074],
  angle_turn_left_face_viewer: [514, 716, 281, 255, 955],
  angle_turn_right_face_viewer: [698, 716, 277, 255, 955],
  turn_three_quarter_left: [505, 714, 282, 266, 968],
  turn_three_quarter_right: [699, 716, 283, 260, 971],
  turn_side_left: [474, 722, 276, 259, 951],
  turn_side_right: [719, 722, 277, 259, 951],
  turn_back_three_quarter: [662, 727, 278, 282, 1000],
  turn_back: [624, 727, 280, 285, 1000]
};

// 松手后略微越过原位一次，然后落稳。求出缓动曲线对应的参数，避免依赖浏览器动画状态。
function rebound(fraction) {
  const curve = (a,b,u) => 3*u*(1-u)*((1-u)*a+u*b)+u*u*u;
  let u = fraction;
  for (let i=0;i<3;i++) {
    const slope = 3*(.34*(1-u)**2+.6*u*(1-u)+.36*u*u);
    u -= (curve(.34,.64,u)-fraction)/slope;
  }
  return 1-curve(1.56,1,u);
}

export function pressureAt(ms, from=0) {
  if (ms<0 || ms>=PRESS_MS) return 0;
  if (ms<PRESS_IN_MS) return 1-(1-from)*(1-ms/PRESS_IN_MS)**2;
  return rebound((ms-PRESS_IN_MS)/PRESS_OUT_MS);
}

// 以脚底为支点。图像自身已转动时沿人物的局部轴压缩，不改帧位置、旋转或计时。
export function squeeze(ctx, amount, x, y, angle=0, widen=.05) {
  if (!amount) return;
  ctx.translate(x,y);
  if (angle) ctx.rotate(angle);
  ctx.scale(1+widen*amount,1-.12*amount);
  if (angle) ctx.rotate(-angle);
  ctx.translate(-x,-y);
}

// 两个预览页均用 object-fit: contain。先扣掉 CSS 留白，再换算到绘制像素。
export function canvasPixel(canvas, clientX, clientY) {
  const r=canvas.getBoundingClientRect();
  const w=canvas.width, h=canvas.height;
  if (!(w>0 && h>0 && r.width>0 && r.height>0)) return null;
  // CSS 变换后的包围框中心就是画布中心，即使 transform-origin 设在头部也成立。
  // 先逆转外层旋转，再扣除 object-fit 的留白。兼容未挂到 DOM 的单测画布。
  const style=canvas.ownerDocument?.defaultView?.getComputedStyle(canvas);
  const matrix=style && style.transform!=='none' ? new DOMMatrixReadOnly(style.transform) : null;
  const dx=clientX-r.left-r.width/2, dy=clientY-r.top-r.height/2;
  const scale=style ? Math.min(parseFloat(style.width)/w,parseFloat(style.height)/h) : Math.min(r.width/w,r.height/h);
  const det=matrix ? matrix.a*matrix.d-matrix.b*matrix.c : 1;
  const x=(matrix ? (matrix.d*dx-matrix.c*dy)/det : dx)/scale+w/2;
  const y=(matrix ? (matrix.a*dy-matrix.b*dx)/det : dy)/scale+h/2;
  return x>=0 && y>=0 && x<w && y<h ? [x,y] : null;
}

// 反算屏幕上实际显示的那一帧，包括当前的回弹、镜像、跳跃、转头和裁切。
export function onHead(frame, px, py) {
  if (!frame?.matrix || !HEAD_AREAS[frame.view]) return false;
  const {a,b,c,d,e,f}=frame.matrix;
  const det=a*d-b*c;
  if (!det) return false;
  let x=(d*(px-e)-c*(py-f))/det;
  let y=(a*(py-f)-b*(px-e))/det;
  const p=frame.placement;
  if (p) {
    const u=(x-p.x)/p.scale, v=(y-p.y)/p.scale;
    const co=Math.cos(p.angle), si=Math.sin(p.angle);
    x=p.ax+(frame.flip?-1:1)*(co*u+si*v);
    y=p.ay-si*u+co*v;
  } else if (frame.head) {
    const {dx,dy,angle}=frame.head;
    const u=x-547-dx, v=y-1000-dy;
    const co=Math.cos(angle), si=Math.sin(angle);
    x=547+co*u+si*v;
    y=1000-si*u+co*v;
  }
  const [cx,cy,rx,ry,chin]=HEAD_AREAS[frame.view];
  if (y>chin || y<363) return false;
  return ((x-cx)/rx)**2+((y-cy)/ry)**2<=1 ||
    (y<cy && Math.abs(x-cx)<=137);
}

export class HeadPress {
  constructor() {
    this.bindings=new Map();
    this.reset();
  }

  get active() { return this.start!==null; }

  reset() { this.start=null; this.from=0; }

  sample(now) {
    if (!this.active) return 0;
    const age=now-this.start;
    if (age>=PRESS_MS) { this.reset(); return 0; }
    return pressureAt(age,this.from);
  }

  trigger(now) {
    // 连点从当前形变量继续。没有计时器队列，挤压力度也不会逐次相乘。
    this.from=this.sample(now);
    this.start=now;
  }

  bind(canvas, readFrame, onStart, defer) {
    this.bindings.get(canvas)?.();
    let probe;
    const alphaAt=(x,y)=>{
      // 将落点复制到 1×1 临时画布。反复读取主画布会让部分浏览器切换渲染路径。
      if (!probe) {
        const sample=canvas.ownerDocument.createElement('canvas');
        sample.width=sample.height=1;
        probe=sample.getContext('2d',{willReadFrequently:true});
      }
      probe.clearRect(0,0,1,1);
      probe.drawImage(canvas,Math.floor(x),Math.floor(y),1,1,0,0,1,1);
      return probe.getImageData(0,0,1,1).data[3];
    };
    const press=event=>{
      if (event.button!==0 || event.isPrimary===false) return;
      const frame=readFrame();
      if (!frame) return;
      const xy=canvasPixel(canvas,event.clientX,event.clientY);
      if (!xy) return;
      const [x,y]=xy;
      if (!onHead(frame,x+(frame.cropX??0),y+(frame.cropY??0))) return;
      // 只在按下时读一个像素，避免逐帧读回显卡纹理。
      if (alphaAt(x,y)<32) return;
      if (defer?.(event)) return;
      this.trigger(performance.now());
      onStart?.();
    };
    // 按下便开始一次短动画。即使同一帧松手或指针离开页面也会自动恢复。
    canvas.addEventListener('pointerdown',press);
    const unbind=()=>{
      canvas.removeEventListener('pointerdown',press);
      if(this.bindings.get(canvas)===unbind) this.bindings.delete(canvas);
    };
    this.bindings.set(canvas,unbind);
    return unbind;
  }

  dispose() {
    for(const off of this.bindings.values()) off();
    this.reset();
  }
}
