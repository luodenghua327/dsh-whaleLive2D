import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { alphaRegion, bindDesktopPointer, createInputRegion } from '../desktop/input-region.mjs';
import { attachDockPress, attachMouseRouting } from '../desktop/mouse-routing.mjs';

function gestures(acceptsRecovered) {
  const calls=[],captured=new Set(),keys=new Set();
  const doc=Object.assign(new EventTarget(),{defaultView:new EventTarget()});
  const canvas=Object.assign(new EventTarget(),{
    ownerDocument:doc,classList:{add:name=>keys.add(name),remove:name=>keys.delete(name)},
    setPointerCapture:id=>captured.add(id),releasePointerCapture:id=>captured.delete(id),
  });
  const puppet={canvas,dockPose:{phase:'perch'},dockHeadHits:new WeakSet(),grip:{state:null},
    tapDockHead:()=>calls.push('tap'),resetGrip(){this.grip.state=null;}};
  doc.defaultView.PointerEvent=class extends Event {
    constructor(name,{bubbles,cancelable,...fields}) { super(name,{bubbles,cancelable});Object.assign(this,fields); }
  };
  let recovered;
  const pointer=bindDesktopPointer(puppet, {
    onDockPointer:fn=>{recovered=fn;},
    dragStart:info=>calls.push(info.part??info.axis),dragEnd:cancel=>calls.push(cancel?'cancel':'done'),
  },{hold:value=>calls.push(value),acceptsRecovered});
  const fire=(type,extra={})=>{
    const e=Object.assign(new Event(type),{pointerId:1,button:0,screenX:30,screenY:20,...extra});
    if (type==='pointerdown') puppet.dockHeadHits.add(e);
    canvas.dispatchEvent(e);
  };
  return {fire,doc,keys,calls,puppet,captured,pointer,recovered};
}

test('补到的按下只触发一次，原生迟到、过期松键和普通模式不生成额外拖动',()=>{
  const {recovered,fire,calls,keys,puppet}=gestures();
  recovered('down',5,3,4,10,20);
  fire('pointerdown');
  fire('pointerup');
  recovered('move',5,21,4,28,20);
  recovered('up',4,21,4,28,20);
  assert.ok(keys.has('dragging'));
  recovered('up',5,21,4,28,20);
  recovered('up',5,21,4,28,20);
  puppet.dockPose=null;
  recovered('down',8,0,0,0,0);
  recovered('up',8,0,0,0,0);
  assert.deepEqual(calls,[true,'slide','done',false]);
});

test('迟到的原生松键不会重复送给角色，也不会取消下一次拖动',()=>{
  const {fire,puppet,calls,recovered}=gestures();
  const delivered=[];
  puppet.canvas.addEventListener('pointerup',e=>delivered.push(e.pointerId));
  recovered('down',13,10,10,80,70);
  fire('pointerup');
  recovered('up',13,10,10,80,70);
  fire('pointerup');
  fire('pointerdown');
  fire('pointerup',{pointerId:10});
  fire('pointerup');
  assert.deepEqual(delivered,[0x40000000,1]);
  assert.deepEqual(calls,[true,false,true,'tap',false]);
});

test('用当前像素复核动态命中，点到透明处和窗沿以下都不产生补按',()=>{
  let px;
  const ctx={clearRect(){},drawImage(_c,x){px=x;},getImageData(){return {data:[1,1,1,px<40?255:0]};}};
  const canvas={width:100,height:200,getBoundingClientRect:()=>({left:0,top:0,width:100,height:200}),
    ownerDocument:{createElement:()=>({getContext:()=>ctx})}};
  const bridge={nativeRegion:false,onCursor(){},inputRegion(){}};
  const puppet={canvas,dockPose:{tucked:true},controller:{state:{params:{}}},press:{}};
  const input=createInputRegion(puppet,bridge,()=>({baseHeight:200,dockCut:1024}));
  input.refresh();
  const {recovered,calls}=gestures(input.acceptsRecovered);
  for(const x of [40,-1,10,39]){
    const y=x===10?100:99;
    recovered('down',1,x,y,x,y);
    recovered('up',1,x,y,x,y);
  }
  assert.deepEqual(calls,[true,false]);
});

test('在等待和窗沿之间切换时中断补偿手势，迟到的松键不影响下一次真实按头',()=>{
  for(const phase of ['waiting','perch']){
    const {recovered,fire,calls,keys,pointer,puppet}=gestures();
    puppet.dockPose={phase};
    recovered('down',8,3,4,10,20);
    recovered('move',8,21,4,28,20);
    assert.ok(keys.has('dragging'));
    pointer.stageChanged(phase,phase==='perch'?'waiting':'perch');
    fire('pointerdown');
    recovered('up',8,21,4,28,20);
    fire('pointerup');
    assert.deepEqual(calls,[true,'slide','cancel',false,true,'tap',false]);
  }
});

test('暂藏前未收到松键，恢复后的第一次左键就能点头，右键和过期松键不触发回弹',()=>{
  for(const button of [0,2]){
    const {fire,calls,puppet,captured,pointer}=gestures();
    fire('pointerdown',{button,pointerId:12});
    puppet.grip.state={held:true};
    pointer.stageChanged('perch','push');
    pointer.stageChanged('push','hidden');
    puppet.dockPose={phase:'hidden'};
    fire('pointerdown');
    assert.equal(puppet.grip.state,null);
    assert.equal(captured.size,0);
    pointer.stageChanged('hidden','perch');
    puppet.dockPose={phase:'perch'};
    fire('pointerdown');
    fire('pointerup',{pointerId:12});
    fire('pointerup');
    fire('pointerdown',{button:2});fire('pointerup',{button:2});
    assert.deepEqual(calls,[true,false,true,'tap',false,true,false]);
  }
});

test('窗口失焦、隐藏、菜单、空键移动和下一次按下均可终止残留拖动，且只终止一次',()=>{
  for(const reason of ['blur','hidden','menu','move','next','flight']){
    const {fire,doc,keys,calls,pointer,captured}=gestures();
    fire('pointerdown');fire('pointermove',{screenY:33});
    assert.ok(keys.has('dragging'));
    if(reason==='blur') doc.defaultView.dispatchEvent(new Event('blur'));
    if(reason==='hidden'){doc.hidden=true;doc.dispatchEvent(new Event('visibilitychange'));}
    if(reason==='menu') pointer.cancel();
    if(reason==='move') fire('pointermove',{pointerType:'mouse',buttons:0});
    if(reason==='flight') pointer.stageChanged('perch','push');
    fire('pointerdown');fire('pointerup');fire('lostpointercapture');
    assert.deepEqual(calls,[true,'height','cancel',false,true,'tap',false]);
    assert.equal(keys.size,0);
    assert.equal(captured.size,0);
  }
});

test('改吸附高度和通过呆毛直接拉出时保持捕获直到真实松手',()=>{
  for(const pull of [false,true]){
    const {fire,calls,puppet,captured,pointer}=gestures();
    fire('pointerdown');
    if(pull)puppet.grip.state={held:true,dragged:true,part:'Ahoge',hit:{x:510,y:401},anchor:[510,401]};
    fire('pointermove',{screenY:6});
    pointer.stageChanged('perch',pull?undefined:'perch');
    assert.equal(captured.size,1);
    fire('pointerup');
    assert.deepEqual(calls,[true,pull?'Ahoge':'height','done',false]);
  }
});

test('按列合并相邻行，保留透明洞和独立的细线', () => {
  const lines = ['.##..#', '.##..#', '.....#', '......', '..#...'];
  const rgba = Uint8Array.from(lines.join('').split('').flatMap(p => [255,255,255,p === '#' ? 1 : 0]));
  assert.deepEqual(alphaRegion(rgba,6,5), [
    {x:1,y:0,width:2,height:2}, {x:5,y:0,width:1,height:3}, {x:2,y:4,width:1,height:1},
  ]);
  assert.deepEqual(alphaRegion(new Uint8Array(6*5*4),6,5),[]);
});

test('不规则轮廓和变化的摆动余量与逐像素投影一致，边界不会超出窗口', () => {
  let seed = 17;
  const random = () => (seed = (Math.imul(seed,1664525)+1013904223) >>> 0);
  for (let trial=0;trial<50;trial++) {
    const w=1+random()%34, h=1+random()%25;
    const rgba = new Uint8Array(w*h*4);
    const margin = (x,y) => y < h/2 ? (x+y+trial)%4 : 0;
    const expected = new Uint8Array(w*h), received = new Uint8Array(w*h);
    for (let y=0;y<h;y++) for (let x=0;x<w;x++) {
      if (random()%5 > 1) continue;
      rgba[4*(y*w+x)+3]=255;
      const m=margin(x,y);
      for (let v=Math.max(y-m,0);v<=Math.min(y+m,h-1);v++)
        for (let u=Math.max(x-m,0);u<=Math.min(x+m,w-1);u++) expected[v*w+u]=1;
    }
    for (const r of alphaRegion(rgba,w,h,margin)) {
      assert.ok(r.width>0 && r.height>0 && r.x>=0 && r.y>=0 && r.x+r.width<=w && r.y+r.height<=h);
      for (let y=r.y;y<r.y+r.height;y++) received.fill(1,y*w+r.x,y*w+r.x+r.width);
    }
    assert.deepEqual(received,expected);
  }
});

function windowsPress() {
  const hooks=new Map(),messages=[],input=[],delays=new Set(),timers=new Set();
  const win=new EventEmitter(),ipc=new EventEmitter();
  const wc=win.webContents={ipc,send:(...args)=>messages.push(args),isDestroyed:()=>false};
  let visible=true,available=true,position={x:120,y:340},ended=0;
  win.getContentBounds=()=>({x:90,y:260,width:200,height:300});
  win.isVisible=()=>visible;
  win.isDestroyed=()=>false;
  win.hookWindowMessage=(msg,fn)=>hooks.set(msg,fn);
  const clock={
    setTimeout(fn){delays.add(fn);return fn;},clearTimeout:fn=>delays.delete(fn),
    setInterval(fn){timers.add(fn);return fn;},clearInterval:fn=>timers.delete(fn),
  };
  const worker={watchRelease(ticket){input.push(ticket);return true;},stop(){ended++;}};
  const route={accepts:(x,y)=>x===30&&y===80};
  const mouse=attachDockPress(win,{getCursorScreenPoint:()=>position},route,()=>available?worker:null,clock);
  function activate(button=0x201,part=1){
    const l=Buffer.alloc(8);
    l.writeUInt16LE(part,0);l.writeUInt16LE(button,2);
    hooks.get(0x21)(null,l);
  }
  return {activate,mouse,win,worker,wc,hooks,ipc,input,messages,get ended(){return ended;},
    get events(){return messages.map(m=>m[1]);},
    move(x,y){position={x,y};for(const fn of timers)fn();},
    hide(){visible=false;},leave(){available=false;},
    dispatch(){for (const fn of [...delays]) {delays.delete(fn);fn();}},
    idle(){assert.equal(delays.size+timers.size,0);}};
}

test('Windows 仅在无焦点客户端左键未下达时补按，真实按键到达会撤销计划',()=>{
  for (const reason of ['system','double','delivered','not-client','right','hover','hidden','other','cancel','transparent']){
    const a=windowsPress();
    if(reason==='transparent')a.move(116,340);
    a.activate(reason==='right'?0x204:reason==='hover'?0x200:0x201,reason==='not-client'?2:1);
    if(reason==='system')a.hooks.get(0x201)();
    if(reason==='double')a.hooks.get(0x203)();
    if(reason==='delivered')a.ipc.emit('pet:input-region',{},12,'held');
    if(reason==='hidden')a.hide();
    if(reason==='other')a.leave();
    if(reason==='cancel')a.mouse.cancel();
    a.dispatch();
    assert.deepEqual(a.messages,[],reason);
    assert.deepEqual(a.input,[],reason);
    a.idle();
  }
});

test('Windows 首击被吃掉后完整补回，移动和窗口外松手沿用最初的指针，过期回执无效',()=>{
  const a=windowsPress();
  a.activate();
  a.dispatch();
  assert.deepEqual(a.messages[0],['pet:dock-pointer','down',1,30,80,120,340]);
  a.move(495,-53);
  a.move(495,-53);
  a.mouse.release(9);
  assert.deepEqual(a.events,['down','move']);
  a.mouse.release(1);
  assert.deepEqual(a.messages.at(-1),['pet:dock-pointer','up',1,405,-313,495,-53]);
  a.hooks.get(0x202)();
  assert.deepEqual(a.events,['down','move','up']);
  assert.deepEqual(a.input,[1,0]);
  a.idle();
});

test('快速轻点和连续双击不丢首击，取消未完成的手势后没有计时器残留',()=>{
  const a=windowsPress();
  a.activate();a.hooks.get(0x202)();
  a.activate(0x203);a.dispatch();
  a.mouse.release(1);
  a.hooks.get(0x202)();
  a.activate();a.dispatch();a.mouse.cancel();
  assert.deepEqual(a.events,['down','up','down','up','down','cancel']);
  assert.deepEqual(a.input,[1,0,2,0,3,0]);
  a.idle();
});

test('组件无法接管松键时只完成本次轻点，不遗留任何移动采样',()=>{
  const a=windowsPress();
  a.worker.watchRelease=()=>false;
  a.activate();
  a.dispatch();
  a.move(300,200);
  a.hooks.get(0x202)();
  assert.deepEqual(a.events,['down','up']);
  a.idle();
});

test('揪呆毛脱离保留至窗口外松手，普通退出、关闭和跟随进程中断均回收补偿',()=>{
  for (const mode of ['pull','stop','lost','closed']) {
    const a=windowsPress();
    a.activate();a.dispatch();
    if(mode==='pull'){
      a.mouse.retire(a.worker,true);a.leave();
      assert.equal(a.ended,0);
      a.move(208,124);
      a.mouse.release(1);
      assert.deepEqual(a.events,['down','move','up']);
      assert.equal(a.ended,1);
    } else {
      if(mode==='stop')a.mouse.retire(a.worker,false);
      if(mode==='lost')a.mouse.watcherClosed(a.worker);
      if(mode==='closed')a.win.emit('closed');
      assert.deepEqual(a.events,['down','cancel']);
    }
    a.idle();
  }
});

const box = {x:20,y:30,width:10,height:80};
function setup() {
  const stage = {revision:1,stageWidth:360,stageHeight:640};
  const shapes=[], ignores=[], probes=[];
  let time=0;
  const timers=new Map();
  const clock = {
    performance:{now:()=>time},
    setTimeout(fn,delay) { timers.set(fn,delay); return fn; },
    clearTimeout(fn) { timers.delete(fn); },
  };
  const win = new EventEmitter(), ipc = new EventEmitter();
  win.getContentBounds=()=>({x:-500,y:100,width:360,height:640});
  win.setIgnoreMouseEvents=(...args)=>{ assert.equal(args.length,1); ignores.push(args[0]); };
  win.setShape=rects=>shapes.push(rects);
  win.isDestroyed=()=>false;
  win.webContents = { ipc,isDestroyed:()=>false,send:(...args)=>probes.push(args) };
  const cursor={x:-420,y:260};
  const router=attachMouseRouting(win,{getCursorScreenPoint:()=>cursor},()=>stage,clock);
  return { win,stage,cursor,router,shapes,ignores,probes,
    region:(mode,rects,revision=stage.revision)=>ipc.emit('pet:input-region',{},revision,mode,rects),
    hit:(id,hit)=>ipc.emit('pet:cursor-hit',{},id,hit),
    step() {
      assert.equal(timers.size,1);
      const [[fn,delay]] = timers;
      timers.delete(fn);
      time+=delay;
      fn();
    },
    idle() { assert.equal(timers.size,0); },
  };
}

test('加载时穿透，原生轮廓只接受有效布局，重复轮廓不会引起重绘或轮询', () => {
  const a=setup();
  a.region('shape',[box],0);
  for (const invalid of [[],null,[null],[{...box,x:-1}],[{...box,width:.5}],
    [{...box,height:0}],[{...box,y:630}],Array(4097).fill(box)]) a.region('shape',invalid);
  assert.deepEqual(a.shapes,[]);
  assert.deepEqual(a.ignores,[true]);
  a.region('shape',[box]);
  a.region('shape',[{...box}]);
  assert.deepEqual(a.ignores,[true,false]);
  assert.deepEqual(a.shapes,[[box]]);
  a.router.reset();
  a.stage.revision++;
  a.region('probe',undefined,1);
  a.region('shape',[box]);
  assert.deepEqual(a.shapes,[[box],[],[box]]);
  a.idle();
});

test('激活请求仅允许可命中的桌宠区域，透明空白、飞行和拖动期间不能发起补按',()=>{
  const a=setup();
  assert.equal(a.router.accepts(20,30),false);
  a.region('shape',[box]);
  assert.ok(a.router.accepts(20,30));
  for (const xy of [[19,30],[30,30],[20,29],[29,110]]) assert.equal(a.router.accepts(...xy),false);
  a.region('held');
  assert.equal(a.router.accepts(20,30),false);
  a.region('probe');
  a.hit(1,true);
  assert.ok(a.router.accepts(20,30));
  a.step();a.hit(2,false);
  assert.equal(a.router.accepts(20,30),false);
  a.router.flight();
  assert.equal(a.router.accepts(20,30),false);
  a.idle();
});

test('下层不转发鼠标移动时，动态探测仍能重新命中，越界、过期与重复结果失效', () => {
  const a=setup();
  a.region('probe');
  assert.deepEqual(a.probes,[['pet:cursor',1,80,160]]);
  a.region('probe');
  for (let i=0;i<6;i++) a.step();
  assert.equal(a.probes.length,1);
  a.step();
  a.hit(1,false);
  assert.equal(a.ignores.at(-1),false);
  a.hit(2,false);
  a.hit(undefined,true);
  assert.equal(a.ignores.at(-1),true);
  a.step();
  a.stage.revision++;
  a.hit(3,true);
  assert.equal(a.ignores.at(-1),true);
  a.step();
  a.hit(4,true);
  assert.equal(a.ignores.at(-1),false);
  a.step();
  a.cursor.x=-140;
  a.step();
  a.hit(5,true);
  assert.equal(a.ignores.at(-1),true);
  a.cursor.x=-499;
  a.step();
  a.hit(6,true);
  assert.equal(a.ignores.at(-1),false);
  a.win.emit('closed');
  a.idle();
});

test('按住期间暂停穿透和轮询，松开恢复轮廓，迟到的探测不会抢走拖动', () => {
  const a=setup();
  a.region('shape',[box]);
  a.region('probe');
  a.hit(1,false);
  a.step();
  a.region('held');
  a.region('held');
  a.hit(2,false);
  assert.equal(a.ignores.at(-1),false);
  a.idle();
  a.region('shape',[box]);
  assert.deepEqual(a.shapes,[[box],[],[box]]);
  a.idle();
});

test('原生区域不可用时自动改用坐标探测，窗口销毁后无残留计时', () => {
  const a=setup();
  a.region('shape',[box]);
  a.win.setShape=()=>{ throw Error('unavailable'); };
  a.region('shape',[{...box,x:0}]);
  assert.deepEqual(a.probes,[['pet:cursor',null],['pet:cursor',1,80,160]]);
  a.hit(1,false);
  a.step();
  a.hit(2,true);
  assert.equal(a.ignores.at(-1),false);
  a.win.emit('closed');
  a.idle();
});

test('动作结束时设置原生区域失败，正在运行的指针探测不会停掉', () => {
  const a=setup();
  a.region('probe');
  a.hit(1,false);
  a.win.setShape=()=>{ throw Error('unavailable'); };
  a.region('shape',[box]);
  a.region('probe');
  a.step();
  a.hit(2,true);
  assert.equal(a.ignores.at(-1),false);
  a.win.emit('closed');
  a.idle();
});
