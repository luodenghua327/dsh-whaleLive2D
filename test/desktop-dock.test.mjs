import test from 'node:test';
import assert from 'node:assert/strict';
import { TUFT, CROWN, WAIST, dockSeam, dockCut, tugReturnCut, dragCut, dockAxis, perchPosition, slideRatio, windowEdge,
  visibleCut, returnWeight, RETURN_MS, flightFrame, FLIGHT } from '../desktop/window-dock.mjs';
import { createDockSession } from '../desktop/dock-session.mjs';
import { parseWindowSample } from '../desktop/windows-focus.mjs';
import { FRONT_HEAD_BOX } from '../demo/page-drag.mjs';

const home = Object.freeze({ x: 126, y: 91, width: 360, height: 640 });
const display = {
  bounds: { x: 0, y: 0, width: 1920, height: 1080 },
  workArea: { x: 0, y: 0, width: 1920, height: 1040 },
  scaleFactor: 1,
};
const normal = parseWindowSample('1 270 504 1270 816 0 0 1920 1080 0');

test('Windows 前台信息只需整数边界、屏幕和状态，不接收标题或无效窗口', () => {
  assert.equal(normal.kind, 'window');
  assert.equal(normal.id, 1);
  assert.equal(normal.moving, false);
  assert.equal(parseWindowSample('self').kind, 'self');
  assert.equal(parseWindowSample('none').kind, 'none');
  for (const [flags,key] of [[1,'moving'], [2,'maximized'], [4,'fullscreen']]) {
    assert.equal(parseWindowSample('2 -1500 20 -100 850 -1920 0 0 1080 ' + flags)[key], true);
  }
  for (const bad of ['1 1 2', 'window', '0 0 0 2 2 0 0 200 400 0', '1 1 0 1 1 0 0 100 100 0',
    '2 0 0 20 80 0 0 5 5 8', '8 1 2 3 4 5 6 a 8 0']) assert.equal(parseWindowSample(bad), undefined);
});

test('跨屏、负坐标与不同 DPI 统一按目标显示器的原点和缩放投影', () => {
  const other = { bounds: {x:-1280,y:-160,width:1280,height:720},
    workArea: {x:-1280,y:-120,width:1280,height:680},scaleFactor:1.5 };
  const sample = { ...normal, left:-1320, right:180, top:510, mx:-1920, my:-240 };
  const edge = windowEdge(sample,other);
  assert.deepEqual([edge.left, edge.right, edge.top], [-880,120,340]);
  assert.deepEqual(perchPosition(home,edge,.5),{ x:-553,y:-26,clearance:446,needsRoom:false });
  const right = perchPosition(home,edge,1);
  assert.ok(right.x + FRONT_HEAD_BOX.right*home.width <= 0);
});

test('三档尺寸和四档 DPI 只申请必要的纵向净空，留出呆毛和顶部任务栏', () => {
  for (const width of [280,360,450]) for (const scaleFactor of [1,1.25,1.5,2]) {
    const base = { width, height: Math.round(width*16/9) };
    const target = { ...display, scaleFactor, workArea: { ...display.workArea, y:46 } };
    const sample = { ...normal, top:12 };
    const p = perchPosition(base,windowEdge(sample,target),.25);
    assert.equal(p.needsRoom,true);
    const moved = { ...sample, top:p.clearance };
    const q = perchPosition(base,windowEdge(moved,target),.25);
    assert.equal(q.needsRoom,false);
    assert.equal(p.x,q.x);
    assert.ok(Math.abs(q.y+dockSeam(base.height)-moved.top/scaleFactor)<=.5);
    assert.ok(q.y+base.height*FRONT_HEAD_BOX.top >= 46+8);
    assert.deepEqual(sample,{ ...normal, top:12 });
  }
});

test('滑动比例能反算并随窗口宽度变化，极窄的窗口和越界值也有确定落点', () => {
  for (const edge of [windowEdge(normal,display), { left:80,right:210,top:436,display },
    { left:-800,right:130,top:370,display }, { left:1800,right:2780,top:750,display }]) {
    const first=perchPosition(home,edge,0), last=perchPosition(home,edge,1);
    for (const ratio of [-1,0,.03,.125,.43,.5,1,2,NaN]) {
      const {x,y}=perchPosition(home,edge,ratio);
      assert.ok(x>=first.x && x<=last.x);
      const next=slideRatio(home,edge,x,.5);
      assert.deepEqual(perchPosition(home,edge,next),{ ...first,x,y });
      assert.equal(y,first.y);
    }
  }
});

function setup(cut,hideOnMaximize=false) {
  let now = 0, done = 0;
  const frames = [], requests = [], events = new Map();
  const add = (fn,ms,period) => { events.set(fn,{at:now+ms,period}); return fn; };
  const clock = {
    performance: {now:()=>now},
    setTimeout: (fn,ms)=>add(fn,ms,0), clearTimeout: fn=>events.delete(fn),
    setInterval: (fn,ms)=>add(fn,ms,ms), clearInterval: fn=>events.delete(fn),
  };
  const session = createDockSession({ home, ratio:.5, cut, hideOnMaximize, clock,
    screen:{screenToDipPoint:p=>p, getDisplayNearestPoint:()=>display, getDisplayMatching:()=>display},
    present:frame=>frames.push(frame), requestSpace:(...args)=>requests.push(args), complete:()=>done++ });
  return {
    session, frames, requests, get done(){return done;}, get pending(){return events.size;},
    step(ms) {
      const stop=now+ms;
      while (events.size) {
        const [fn,e]=[...events].sort((a,b)=>a[1].at-b[1].at)[0];
        if (e.at>stop) break;
        now=e.at;
        if (!e.period) events.delete(fn);
        else e.at+=e.period;
        fn();
      }
      now=stop;
    },
  };
}
test('拖动窗口时不抢位置，旧焦点延迟请求作废，拒绝移动时不循环重试', () => {
  const a=setup();
  const high={...normal,top:0};
  a.session.receive(normal);
  a.session.receive({...high,moving:true,id:2});
  a.step(500);
  a.session.receive({...high,id:3});
  a.step(50);
  a.session.receive({...normal,id:4});
  a.step(500);
  assert.deepEqual(a.requests,[]);
  a.session.receive({...high,id:5});
  a.step(120);
  assert.deepEqual(a.requests,[[5,41]]);
  a.step(2000);
  assert.equal(a.session.frame.phase,'waiting');
  a.session.refresh();
  a.step(3000);
  assert.equal(a.requests.length,1);
  a.session.receive({...normal,id:6,top:257});
  assert.equal(a.session.frame.phase,'perch');
  assert.equal(a.session.frame.y+dockSeam(home.height),257);
});

test('点击自己、短暂失焦和无可用窗口，均不会错把桌宠当成目标', () => {
  const a=setup(),s=a.session;
  assert.equal(s.beginSlide(0),false);
  s.receive(normal);
  const first=s.frame;
  s.receive({kind:'self'});
  a.step(800);
  assert.equal(s.frame,first);
  s.receive({kind:'none'});
  a.step(140);
  s.receive(normal);
  a.step(400);
  assert.equal(s.frame,first);
  s.receive({kind:'none'});
  a.step(300);
  assert.deepEqual(s.frame,{phase:'waiting',x:home.x,y:home.y});
  assert.deepEqual(a.requests,[]);
});

test('桌面等待时可以自由拖动，原位置更新后继续吸附，水平比例和露出高度独立保存',()=>{
  const a=setup(900,true),s=a.session;
  s.receive(normal);
  s.setRatio(.27);
  assert.equal(s.beginHomeDrag(),false);
  s.receive({kind:'none'});
  a.step(300);
  assert.equal(s.frame.phase,'waiting');
  assert.ok(s.beginHomeDrag());
  assert.equal(s.resize(home),false);
  const next={...home,x:home.x+42,y:home.y+18};
  s.endHomeDrag(next);
  assert.deepEqual(s.frame,{phase:'waiting',x:next.x,y:next.y});
  s.receive({...normal,id:2});
  assert.equal(s.frame.phase,'perch');
  assert.equal(s.frame.cut,900);
  assert.equal(s.ratio,.27);
  s.receive({kind:'none'});
  a.step(400);
  assert.deepEqual(s.frame,{phase:'waiting',x:next.x,y:next.y});
  assert.equal(a.pending,0);
});

test('桌面拖动期间不抢鼠标，松手跟随最后一个应用，不能把旧的净空请求带过去',()=>{
  const a=setup(850,true),s=a.session;
  s.receive({kind:'none'});
  assert.ok(s.beginHomeDrag());
  s.receive({...normal,id:2,top:4});
  a.step(600);
  s.receive({...normal,id:3,top:710});
  a.step(700);
  assert.equal(s.frame.phase,'waiting');
  const next={...home,x:73,y:61};
  s.endHomeDrag(next);
  a.step(500);
  assert.equal(s.frame.phase,'perch');
  assert.equal(s.frame.y+dockSeam(home.height,850),710);
  assert.deepEqual(a.requests,[]);
  s.receive({kind:'none'});
  a.step(240);
  assert.equal(s.frame.x,73);
  assert.equal(s.frame.y,61);
});

test('等待时拖动遇到全屏，松手后暂藏并在还原后接受新的窗沿操作',()=>{
  const a=setup(810,true),s=a.session;
  assert.ok(s.beginHomeDrag());
  s.receive({...normal,id:2,fullscreen:true,top:0});
  a.step(800);
  assert.equal(s.frame.phase,'waiting');
  s.endHomeDrag({...home,x:62});
  a.step(900);
  assert.equal(s.frame.phase,'hidden');
  assert.equal(s.beginHomeDrag(),false);
  s.receive({...normal,id:3});
  a.step(750);
  assert.ok(s.beginSlide(30,0));
  s.endSlide();
  assert.equal(s.frame.phase,'perch');
  s.stop();
  assert.equal(s.beginHomeDrag(),false);
  assert.equal(a.pending,0);
});

test('按身体滑动时只改变横坐标，松手后再接管最新焦点', () => {
  const a=setup(),s=a.session;
  s.receive(normal);
  const {x,y}=s.frame;
  assert.ok(s.beginSlide(x+82));
  s.moveSlide(x+82-70);
  assert.deepEqual(s.frame,{phase:'perch',x:x-70,y,cut:WAIST});
  s.receive({...normal,id:2,top:700});
  a.step(800);
  assert.equal(s.frame.y,y);
  s.endSlide();
  assert.equal(s.frame.y+dockSeam(home.height),700);
  assert.equal(s.frame.x,x-70);
  s.setRatio(.5);
  assert.equal(s.frame.x,x);
});

for (const state of ['maximized','fullscreen']) test(state+' 一次性顶飞，切换展开时离屏，落地回到原屏坐标', () => {
  const a=setup(),s=a.session;
  s.receive(normal);
  const trigger={...normal,top:0,[state]:true,id:2};
  s.receive(trigger);
  a.step(80);
  assert.equal(s.frame.phase,'push');
  assert.equal(s.beginSlide(0),false);
  s.receive(normal);
  a.step(FLIGHT.gone+2);
  assert.ok(s.frame.y + dockSeam(home.height) < 0);
  a.step(130);
  assert.equal(s.frame.phase,'fall');
  assert.equal(s.frame.x,home.x);
  assert.ok(s.frame.y+home.height*.855 < 0);
  s.receive(trigger);
  a.step(2000);
  assert.equal(a.done,1);
  assert.equal(a.pending,0);
  assert.deepEqual(a.requests,[]);
  assert.ok(a.frames.some(f=>f.phase==='land' && f.y < home.y));
  assert.deepEqual(flightFrame(FLIGHT.end,s.frame,home,-1080,0),{phase:'done',x:home.x,y:home.y});
});

for (const state of ['maximized','fullscreen']) test(state+' 暂时隐藏只上冲，恢复普通窗口后在原高度继续跟随', () => {
  const a=setup(760,true),s=a.session;
  s.receive(normal);
  s.setRatio(.22);
  const anchor=s.frame;
  s.receive({...normal,top:0,[state]:true,id:2});
  a.step(120);
  assert.equal(s.frame.phase,'push');
  a.step(3100);
  assert.equal(s.frame.phase,'hidden');
  assert.equal(s.flying,false);
  assert.equal(s.beginSlide(0,0,'height'),false);
  assert.equal(s.frame.y+dockSeam(home.height,760),-4);
  assert.equal(a.pending,0);
  for (const value of [{kind:'self'},{kind:'none'},{...normal,id:9,maximized:true},{...normal,id:10,fullscreen:true}]) {
    s.receive(value);
    a.step(600);
    assert.equal(s.frame.phase,'hidden');
  }
  s.receive({...normal,id:11});
  a.step(160);
  assert.equal(s.frame.phase,'perch');
  assert.equal(s.frame.y+dockSeam(home.height,s.frame.cut),normal.top);
  a.step(700);
  assert.deepEqual(s.frame,anchor);
  assert.equal(s.ratio,.22);
  assert.equal(a.done,0);
  assert.equal(a.pending,0);
  assert.deepEqual(a.requests,[]);
  assert.ok(a.frames.every(f=>!['fall','land','waiting'].includes(f.phase)));
  s.receive({...normal,id:12,top:720});
  assert.equal(s.frame.y+dockSeam(home.height,s.cut),720);
});

test('上冲中换焦点会记住最新普通窗口，不重复顶飞，临时普通帧不会误触发恢复', () => {
  const a=setup(CROWN),s=a.session;
  assert.equal(s.hideOnMaximize,false);
  s.setHideOnMaximize(true);
  const full={...normal,fullscreen:true,top:0};
  s.receive(normal);
  s.receive(full);
  a.step(220);
  s.receive({...normal,id:3,top:120});
  s.receive({...normal,id:4,top:703});
  a.step(1200);
  assert.equal(s.frame.phase,'perch');
  assert.equal(s.frame.y+dockSeam(home.height,CROWN),703);
  s.receive(full);
  a.step(700);
  s.receive({...normal,id:5,top:2});
  a.step(55);
  s.receive({...full,id:6});
  a.step(400);
  assert.equal(s.frame.phase,'hidden');
  assert.deepEqual(a.requests,[]);
  assert.equal(a.frames.filter(f=>f.phase==='hidden').length,2);
  s.receive(normal);
  a.step(700);
  s.setHideOnMaximize(false);
  s.receive(full);
  a.step(2000);
  assert.equal(a.done,1);
});

test('隐藏后按新应用的可用空间决定何时探头，旧移窗请求与退出时钟能回收', () => {
  for (const stop of [false,true]) {
    const a=setup(860,true),s=a.session;
    s.receive({...normal,maximized:true,top:0});
    a.step(850);
    assert.equal(s.frame.phase,'hidden');
    s.receive({...normal,id:2,top:20,moving:true});
    a.step(500);
    assert.deepEqual(a.requests,[]);
    s.receive({...normal,id:3,top:20});
    a.step(145);
    s.receive({...normal,id:4,top:30});
    if (stop) s.stop();
    a.step(220);
    assert.equal(s.frame.phase,'hidden');
    if (!stop) {
      const need=perchPosition(home,windowEdge(normal,display),.5,TUFT).clearance;
      assert.deepEqual(a.requests,[[4,need]]);
      s.receive({...normal,id:5,top:need});
      a.step(1300);
      assert.equal(s.frame.phase,'perch');
      assert.equal(s.frame.cut,TUFT);
      assert.equal(s.cut,860);
      s.receive({...normal,id:6});
      assert.equal(s.frame.cut,860);
    } else assert.deepEqual(a.requests,[]);
    assert.equal(a.pending,0);
  }
});

test('按头可选择纵向，横向仍可滑动，身体不调高度', () => {
  assert.equal(dockAxis(true,1,-8),'height');
  assert.equal(dockAxis(true,0,10),'height');
  assert.equal(dockAxis(true,-22,3),'slide');
  assert.equal(dockAxis(true,5,-5),'slide');
  assert.equal(dockAxis(false,0,64),'slide');
});

test('系统刚切到最大化或全屏时迟到的拖动请求不会取消暂藏计时，恢复后可重新按下',()=>{
  for (const state of ['maximized','fullscreen']) {
    const a=setup(WAIST,true),s=a.session;
    s.receive(normal);
    s.receive({...normal,id:2,top:0,[state]:true});
    a.step(45);
    assert.equal(s.beginSlide(51,82,'height'),false);
    a.step(700);
    assert.equal(s.frame.phase,'hidden');
    s.receive({...normal,id:3,top:145});
    a.step(120);
    assert.ok(s.beginSlide(51,82,'slide'));
    const left=s.frame.x;
    s.moveSlide(81,82);
    s.endSlide();
    a.step(800);
    assert.equal(s.frame.x,left+30);
    assert.equal(a.pending,0);
    assert.deepEqual(a.requests,[]);
  }
});

test('拖动途中被最大化打断，恢复后保留上次确认的高度与水平位置并可再次拖动',()=>{
  for(const kind of ['height','slide','tug']){
    const a=setup(WAIST,true),s=a.session;
    s.receive({...normal,top:120});
    const before=s.frame;
    s.beginSlide(20,40,kind);
    s.moveSlide(93,93);
    s.endSlide(true);
    assert.deepEqual(s.frame,before);
    assert.equal(s.cut,WAIST);
    assert.equal(s.ratio,.5);
    s.receive({...normal,id:2,top:0,maximized:true});
    a.step(900);
    s.receive({...normal,id:3,top:120});
    a.step(1100);
    assert.deepEqual(s.frame,before);
    assert.ok(s.beginSlide(20,40,'height'));
    s.moveSlide(20,60);
    s.endSlide();
    assert.equal(s.frame.y,before.y+20);
    assert.deepEqual(a.requests,[]);
  }
});

test('拖动应用只跟随上沿，松手按可用空间正确降低和恢复，横拖不改变用户偏好', () => {
  for (const preferred of [WAIST, 930, CROWN, TUFT]) {
    const a=setup(preferred),s=a.session;
    s.receive(normal);
    for (let top=500;top>=80;top-=7) {
      s.receive({...normal,top,id:501-top,moving:true});
      a.step(16);
      assert.equal(s.frame.cut,preferred);
      assert.equal(s.frame.y+dockSeam(home.height,preferred),top);
    }
    a.step(900);
    const before=a.frames.length;
    s.receive({...normal,id:510,top:80});
    const actual=visibleCut(home,windowEdge({...normal,top:80},display),preferred);
    assert.equal(s.frame.cut,actual);
    assert.equal(s.frame.y+dockSeam(home.height,actual),80);
    assert.equal(s.cut,preferred);
    a.step(1200);
    assert.ok(a.frames.length<=before+1);
    s.beginSlide(250,80,'slide');
    s.moveSlide(310,90);
    s.endSlide();
    assert.equal(s.frame.cut,actual);
    const prev=s.frame.x;
    s.receive({...normal,id:511});
    a.step(800);
    assert.equal(s.frame.x,prev);
    assert.equal(s.frame.cut,preferred);
    assert.deepEqual(a.requests,[]);
    assert.equal(a.pending,0);
  }
});

test('接近屏幕顶边只申请呆毛所需的差值，换窗、缩放和还原均不写回临时高度', () => {
  const a=setup(WAIST,true),s=a.session;
  s.receive({...normal,top:6});
  a.step(130);
  assert.deepEqual(a.requests,[[1,41]]);
  s.receive({...normal,id:2,top:41});
  a.step(800);
  assert.equal(s.frame.cut,TUFT);
  s.receive({...normal,id:3,top:120});
  assert.ok(s.frame.cut>TUFT && s.frame.cut<WAIST);
  const old=s.frame;
  s.resize({...home,width:450,height:800});
  assert.ok(s.frame.cut<old.cut);
  s.resize(home);
  assert.deepEqual(s.frame,old);
  s.receive({...normal,id:4,maximized:true});
  a.step(850);
  s.receive({...normal,id:5,top:120});
  a.step(1300);
  assert.deepEqual(s.frame,old);
  assert.equal(s.cut,WAIST);
  s.receive({...normal,id:6,top:282});
  assert.equal(s.frame.cut,WAIST);
  assert.deepEqual(a.requests,[[1,41]]);
});

test('自动降低后从屏幕上的实际高度开始按头，取消移窗或手动复原都不会跳回旧裁线', () => {
  const a=setup(),s=a.session;
  s.receive({...normal,top:155});
  const before=s.frame.cut;
  assert.ok(before<WAIST);
  s.beginSlide(100,150,'height');
  s.moveSlide(100,173);
  s.endSlide();
  assert.equal(s.cut,dragCut(before,23,home.height));
  assert.equal(s.cut,s.frame.cut);
  a.step(500);
  assert.deepEqual(a.requests,[]);
  s.restoreHeight();
  a.step(780);
  assert.deepEqual(a.requests,[[1,257]]);
  // 拒绝显式移窗时保留可用的窗沿和可操作的头部。
  assert.equal(s.frame.phase,'perch');
  assert.equal(s.frame.cut,before);
  s.receive({...normal,id:2});
  assert.equal(s.frame.cut,WAIST);
});

test('屏顶自动降低后按头纵拖又回到起点，松手不移窗也不覆写原先偏好',()=>{
  for (const dy of [-38,36]){
    const a=setup(1024),s=a.session;
    s.receive({...normal,top:110});
    const clipped=s.frame;
    assert.ok(clipped.cut<s.cut);
    s.beginSlide(100,95,'height');
    s.moveSlide(100,95+dy);
    s.moveSlide(100,95);
    s.endSlide();
    a.step(800);
    assert.equal(s.cut,1024);
    assert.deepEqual(s.frame,clipped);
    s.receive({...normal,id:2});
    assert.equal(s.frame.cut,1024);
    assert.deepEqual(a.requests,[]);
  }
});

test('自动缩到呆毛后揪毛回弹只要求能按住头顶，不直接要求半身', () => {
  const a=setup(),s=a.session;
  s.receive({...normal,top:41});
  assert.equal(s.frame.cut,TUFT);
  s.beginSlide(110,34,'tug');
  s.moveSlide(148,-40);
  s.endSlide();
  a.step(RETURN_MS+155);
  assert.deepEqual(a.requests,[[1,91]]);
  s.receive({...normal,id:2,top:91});
  a.step(800);
  assert.ok(s.frame.cut>=CROWN);
  assert.equal(s.cut,WAIST);
  assert.equal(s.frame.y+dockSeam(home.height,s.frame.cut),91);
  s.receive({...normal,id:3});
  assert.equal(s.frame.cut,WAIST);
});

test('不同 DPI、屏幕原点、顶部任务栏和五种大小下自动露出高度不多移一行', () => {
  for (const w of [180,280,360,450,640]) for (const dpi of [1,1.25,1.5,1.75,2]) {
    const base={...home,width:w,height:Math.round(w*16/9)};
    const monitor={bounds:{x:-1380,y:-300,width:1380,height:1050},
      workArea:{x:-1380,y:-258,width:1380,height:1008},scaleFactor:dpi};
    const edge={left:-1300,right:-180,top:0,display:monitor};
    const required=perchPosition(base,edge,.5,TUFT).clearance;
    const minY=monitor.workArea.y-Math.floor(base.height*FRONT_HEAD_BOX.top)+8;
    for (let i=required;i<=(monitor.bounds.height-48)*dpi;i+=3) {
      edge.top=monitor.bounds.y+i/dpi;
      const fitted=visibleCut(base,edge,WAIST);
      const pos=perchPosition(base,edge,.5,fitted);
      assert.equal(pos.needsRoom,false);
      assert.ok(pos.y>=minY);
      assert.equal(pos.y+dockSeam(base.height,fitted),Math.round(edge.top) || 0);
      if (i===required) assert.equal(fitted,TUFT);
      if (fitted===TUFT) {
        assert.ok(pos.y>=minY && pos.y<=minY+1);
      } else if (fitted!==WAIST) assert.equal(pos.y,minY);
    }
  }
});

test('默认宽度在 125% 缩放下，申请到的 52 个物理像素只显示呆毛',()=>{
  const a={...display,scaleFactor:1.25};
  const edge=windowEdge({...normal,top:52},a);
  assert.equal(edge.top,41.6);
  assert.equal(perchPosition(home,edge,.5,TUFT).clearance,52);
  assert.equal(visibleCut(home,edge,WAIST),TUFT);
  assert.ok(visibleCut(home,windowEdge({...normal,top:53},a),WAIST)>TUFT);
});

test('始终按原画部位记忆高度，旧配置和异常值安全回退', () => {
  for (const invalid of [undefined, null, NaN, Infinity, '600', false, {}]) assert.equal(dockCut(invalid),WAIST);
  assert.equal(dockCut(-1),TUFT);
  assert.equal(dockCut(9999),WAIST);
  assert.equal(dockCut(810.4),810);
  for (const height of [498,640,800]) {
    assert.equal(dragCut(WAIST,height,height),TUFT);
    assert.equal(dragCut(TUFT,-height,height),WAIST);
    for (const cut of [TUFT,620,784,812,WAIST]) {
      assert.equal(dragCut(WAIST,(WAIST-cut)*height/2048,height),cut);
      const base={...home,height,width:height*9/16};
      for(const scaleFactor of [1,1.25,1.5,2]){
        const edge=windowEdge({...normal,top:0},{...display,scaleFactor});
        const need=perchPosition(base,edge,.5,cut);
        assert.ok(need.needsRoom);
        const enough={...edge,top:need.clearance/scaleFactor};
        assert.equal(perchPosition(base,enough,.5,cut).needsRoom,false);
        assert.equal(visibleCut(base,enough,cut),cut);
        if (cut===TUFT) {
          // 物理像素向上取整可能多给出一个逻辑像素，另测恰好放下呆毛的边界。
          const exact={...edge,top:Math.floor(enough.top)};
          assert.equal(visibleCut(base,exact,WAIST),TUFT);
        }
        assert.ok(dockSeam(height,visibleCut(base,enough,WAIST))<=dockSeam(height,cut)+1);
      }
    }
  }
});

test('上下拖头只改高度，越界到呆毛，反向可拉起，换窗口时留住同一部位', () => {
  const a=setup(),s=a.session;
  s.receive(normal);
  const initial=s.frame;
  assert.ok(s.beginSlide(80,10,'height'));
  s.moveSlide(540,110);
  assert.deepEqual(s.frame,{...initial,y:initial.y+100,cut:850});
  s.moveSlide(-80,600);
  assert.deepEqual(s.frame,{...initial,y:normal.top-dockSeam(home.height,TUFT),cut:TUFT});
  s.moveSlide(120,110);
  s.endSlide();
  assert.equal(s.cut,850);
  assert.equal(s.ratio,.5);
  s.receive({...normal,id:3,top:630});
  assert.equal(s.frame.y+dockSeam(home.height,850),630);
  s.beginSlide(0,0);
  s.moveSlide(92,-340);
  s.endSlide();
  assert.equal(s.frame.x,initial.x+92);
  assert.equal(s.cut,850);
  s.restoreHeight();
  assert.equal(s.frame.cut,WAIST);
  assert.equal(s.frame.x,initial.x+92);
  assert.deepEqual(a.requests,[]);
});

test('上方不足只在松手后请求所需纵向净空，拖回时无需移动应用', () => {
  const a=setup(650),s=a.session;
  s.receive({...normal,top:130});
  const start=s.frame;
  s.beginSlide(0,100,'height');
  s.moveSlide(0,0);
  assert.ok(s.frame.cut < s.cut && s.frame.cut > start.cut);
  assert.equal(s.frame.y+dockSeam(home.height,s.frame.cut),130);
  a.step(1000);
  s.moveSlide(0,100);
  s.endSlide();
  a.step(500);
  assert.deepEqual(a.requests,[]);
  s.beginSlide(0,100,'height');
  s.moveSlide(0,0);
  a.step(1000);
  assert.deepEqual(a.requests,[]);
  s.endSlide();
  a.step(130);
  assert.deepEqual(a.requests,[[1,perchPosition(home,windowEdge(normal,display),.5,970).clearance]]);
  s.receive({...normal,id:2,top:a.requests[0][1]});
  a.step(1000);
  assert.equal(s.frame.cut,970);
  assert.equal(s.frame.x,start.x);
  assert.equal(a.pending,0);
});

test('只露呆毛的存档原样恢复，也能重置为半身或从呆毛高度顶飞', () => {
  const a=setup(TUFT),s=a.session;
  s.receive({...normal,top:110});
  assert.equal(s.frame.cut,TUFT);
  s.restoreHeight();
  a.step(140);
  assert.deepEqual(a.requests,[[1,257]]);
  s.receive({...normal,id:2,top:257});
  assert.equal(s.frame.cut,WAIST);
  const b=setup(TUFT);
  b.session.receive(normal);
  b.session.receive({...normal,maximized:true});
  b.step(80);
  assert.equal(b.session.frame.cut,TUFT);
  b.step(FLIGHT.gone+16); // 跨过离屏后的首个 16 ms 采样点。
  assert.equal(b.session.frame.y,-dockSeam(home.height,TUFT)-4);
  b.step(2000);
  assert.equal(b.done,1);
});

test('开启继续跟随时，从实际停住的位置弹回，极大拖距不改变存档或触发移窗', () => {
  assert.equal(returnWeight(0),1);
  assert.ok(Math.abs(returnWeight(RETURN_MS)) < 1e-8);
  for (const saved of [WAIST,820,CROWN]) {
    const a=setup(saved),s=a.session;
    s.receive(normal);
    const anchor=s.frame;
    s.beginSlide(10,10,'tug');
    s.moveSlide(10000,saved===WAIST?3000:-3000);
    const end=s.frame;
    const released=a.frames.length;
    assert.equal(end.cut,saved===WAIST?TUFT:WAIST);
    assert.ok(end.x>anchor.x);
    s.endSlide();
    a.step(80);
    assert.ok(s.frame.x<end.x && s.frame.x>anchor.x);
    assert.equal(s.cut,saved);
    assert.equal(s.ratio,.5);
    a.step(RETURN_MS);
    assert.deepEqual(s.frame,anchor);
    if (end.cut>=CROWN) assert.ok(a.frames.slice(released).every(f=>f.cut>=CROWN));
    assert.deepEqual(a.requests,[]);
    assert.equal(a.pending,0);
  }
});

test('按头松手停留在选定的低位，横拖、焦点变化和切换开关不唤起头顶', () => {
  for (const dy of [171,203,450,5000]) {
    const a=setup(),s=a.session;
    s.receive(normal);
    s.beginSlide(111,200,'height');
    s.moveSlide(105,200+dy);
    const hidden=s.frame;
    assert.ok(hidden.cut<CROWN);
    if (dy>220) assert.equal(hidden.cut,TUFT);
    s.endSlide();
    assert.equal(s.cut,hidden.cut);
    a.step(3000);
    assert.deepEqual(s.frame,hidden);
    assert.equal(a.pending,0);
    s.setRatio(.18);
    s.setHideOnMaximize(true);
    s.beginSlide(0,0,'slide');
    s.moveSlide(14,100);
    s.endSlide();
    s.receive({kind:'self'});
    s.receive({kind:'none'});
    a.step(340);
    s.receive({...normal,id:2,top:710});
    a.step(3000);
    assert.equal(s.cut,hidden.cut);
    assert.equal(s.frame.cut,hidden.cut);
    assert.equal(s.frame.y+dockSeam(home.height,hidden.cut),710);
    assert.deepEqual(a.requests,[]);
    assert.equal(a.pending,0);
  }
});

test('继续跟随时，仅揪毛松手才弹到可再次按住的头顶，然后能拉高或再藏好', () => {
  assert.equal(tugReturnCut(undefined),WAIST);
  assert.equal(tugReturnCut(-1),CROWN);
  assert.equal(tugReturnCut(TUFT),CROWN);
  assert.equal(tugReturnCut(637),CROWN);
  assert.equal(tugReturnCut(784),784);
  for (const before of [TUFT,520,637]) for (const dy of [-1000,-14,0,510]) {
    const a=setup(before),s=a.session;
    s.receive(normal);
    const hidden=s.frame;
    s.beginSlide(120,200,'tug');
    s.moveSlide(180,200+dy);
    assert.equal(s.cut,before);
    const start=s.frame;
    s.endSlide();
    assert.equal(s.cut,CROWN);
    a.step(75);
    assert.ok(s.frame.x<start.x && s.frame.x>hidden.x);
    a.step(RETURN_MS);
    assert.equal(s.frame.cut,CROWN);
    assert.equal(s.frame.x,hidden.x);
    assert.equal(s.frame.y,normal.top-dockSeam(home.height,CROWN));
    s.beginSlide(187,455,'height');
    s.moveSlide(170,350);
    s.endSlide();
    assert.equal(s.cut,dragCut(CROWN,-105,home.height));
    assert.equal(s.frame.x,hidden.x);
    assert.equal(s.frame.phase,'perch');
    s.beginSlide(90,123,'height');
    s.moveSlide(94,730);
    s.endSlide();
    a.step(1000);
    assert.deepEqual(s.frame,{...hidden,cut:TUFT,y:normal.top-dockSeam(home.height,TUFT)});
    assert.deepEqual(a.requests,[]);
    assert.equal(a.pending,0);
  }
});

test('揪毛时立即换窗口、在回弹中按头再拖或退出，回弹不会覆盖后来的手势', () => {
  for (const action of ['during','after','grab','leave']) {
    const a=setup(),s=a.session;
    s.receive(normal);
    s.beginSlide(100,300,'height');
    s.moveSlide(100,700);
    s.endSlide();
    assert.equal(s.frame.cut,TUFT);
    s.beginSlide(100,300,'tug');
    s.moveSlide(100,150);
    const next={...normal,id:9,top:607};
    if (action==='during') s.receive(next);
    s.endSlide();
    a.step(106);
    let expected=CROWN;
    if (action==='after') s.receive(next);
    if (action==='grab') {
      expected=dragCut(s.frame.cut,-60,home.height);
      s.beginSlide(100,350,'height');
      s.moveSlide(100,290);
      s.endSlide();
    }
    if (action==='leave') s.stop();
    a.step(1000);
    assert.equal(s.cut,expected);
    if (action!=='leave') assert.equal(s.frame.cut,expected);
    if (action==='during'||action==='after') assert.equal(s.frame.y+dockSeam(home.height,CROWN),607);
    assert.equal(a.pending,0);
  }
});

test('隐藏期间保留呆毛高度，最大化或全屏还原、跨窗口恢复均不会临时冒出头顶', () => {
  for (const state of ['maximized','fullscreen']) for (const other of [false,true]) {
    const a=setup(TUFT,true),s=a.session;
    s.receive(normal);
    s.setRatio(.12);
    s.receive({...normal,id:2,top:0,[state]:true});
    a.step(800);
    assert.equal(s.frame.phase,'hidden');
    const index=a.frames.length;
    const next=other?{...normal,id:5,top:620,left:400}:normal;
    s.receive(next);
    a.step(3000);
    assert.equal(s.frame.phase,'perch');
    assert.equal(s.frame.y+dockSeam(home.height,TUFT),next.top);
    assert.ok(a.frames.slice(index).every(f=>f.cut===TUFT));
    assert.equal(s.ratio,.12);
    assert.equal(s.cut,TUFT);
    assert.equal(a.pending,0);
  }
});

test('屏幕顶端只够露呆毛时，等揪毛松手再为头顶申请净空，且只申请一次', () => {
  const a=setup(TUFT),s=a.session;
  const top=perchPosition(home,windowEdge(normal,display),.5,TUFT).clearance;
  s.receive({...normal,top});
  s.beginSlide(200,top,'tug');
  s.moveSlide(208,top-180);
  a.step(2000);
  assert.equal(s.frame.cut,TUFT);
  assert.deepEqual(a.requests,[]);
  s.endSlide();
  a.step(RETURN_MS+130);
  const need=perchPosition(home,windowEdge(normal,display),.5,CROWN).clearance;
  assert.deepEqual(a.requests,[[1,need]]);
  s.receive({...normal,id:2,top:need});
  a.step(2000);
  assert.equal(s.frame.cut,CROWN);
  assert.equal(s.frame.y+dockSeam(home.height,CROWN),need);
  assert.equal(a.pending,0);
  assert.equal(a.requests.length,1);
});

test('靠近左右窗角时为耳鳍预留窗沿，极窄窗口优先居中且不改窗口', () => {
  for (const width of [280,360,400,450]) {
    const base={width,height:Math.round(width*16/9)};
    const edge={left:92,right:596,top:389,display};
    for (const r of [0,.01,.12,.5,.88,.99,1]) {
      const p=perchPosition(base,edge,r,850);
      assert.ok(p.x+width*FRONT_HEAD_BOX.left>=edge.left+14);
      assert.ok(p.x+width*FRONT_HEAD_BOX.right<=edge.right-14);
      assert.equal(perchPosition(base,edge,r,CROWN).x,p.x);
    }
    const narrow={...edge,left:300,right:442};
    assert.equal(perchPosition(base,narrow,0).x,perchPosition(base,narrow,1).x);
    assert.equal(slideRatio(base,narrow,800,.72),.72);
  }
});

test('揪毛期间和回弹中切换焦点、再次按头、停止跟随均取消旧的回弹', () => {
  for (const when of ['held','spring','again','stop','full']) {
    const a=setup(800),s=a.session;
    s.receive(normal);
    s.beginSlide(0,0,'tug');
    s.moveSlide(-70,50);
    const next={...normal,id:2,top:725};
    if (when==='held') s.receive(next);
    s.endSlide();
    a.step(80);
    if (when==='spring') s.receive(next);
    if (when==='again') {
      const line=s.frame.cut;
      s.beginSlide(100,100,'height');
      s.moveSlide(100,124);
      s.endSlide();
      assert.equal(s.cut,dragCut(line,24,home.height));
    }
    if (when==='full') s.receive({...normal,id:4,fullscreen:true});
    if (when==='stop') s.stop();
    const count=a.frames.length;
    a.step(2400);
    if (when==='spring'||when==='held') assert.equal(s.frame.y+dockSeam(home.height,s.cut),725);
    if (when==='full') assert.equal(a.done,1);
    else assert.equal(a.frames.length,count);
    assert.equal(a.pending,0);
  }
});

test('全屏时不串屏，先在吸附屏上冲、再在原显示器上方加速落下', () => {
  const sample=ms=>flightFrame(ms,{x:-758,y:-600},home,-1080,0);
  assert.deepEqual(sample(0),{phase:'push',x:-758,y:-600});
  assert.ok(sample(FLIGHT.gone).y+dockSeam(home.height)<-1080);
  assert.equal(sample(FLIGHT.drop).x,home.x);
  let speed=0;
  for(let ms=FLIGHT.drop+25; ms<FLIGHT.land;ms+=25){
    const dy=sample(ms).y-sample(ms-25).y;
    assert.ok(dy>=speed-1);
    speed=dy;
  }
  assert.equal(sample(FLIGHT.land).y,home.y);
});

test('快速切换焦点、揪毛或退出时取消待执行的移窗和动画', () => {
  for(const ms of [0,50,200,850]){
    const a=setup();
    a.session.receive({...normal, fullscreen:true});
    a.step(ms);
    a.session.stop();
    a.step(3000);
    assert.equal(a.done,0);
    assert.equal(a.pending,0);
  }
  const a=setup();
  a.session.receive({...normal,top:1});
  a.session.stop();
  a.step(500);
  assert.deepEqual(a.requests,[]);
});

