import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { alphaRegion, bindDesktopPointer } from '../desktop/input-region.mjs';
import { attachMouseRouting } from '../desktop/mouse-routing.mjs';

function gestures() {
  const calls=[],captured=new Set(),keys=new Set();
  const doc=Object.assign(new EventTarget(),{defaultView:new EventTarget()});
  const canvas=Object.assign(new EventTarget(),{
    ownerDocument:doc,classList:{add:name=>keys.add(name),remove:name=>keys.delete(name)},
    setPointerCapture:id=>captured.add(id),releasePointerCapture:id=>captured.delete(id),
  });
  const puppet={canvas,dockPose:{phase:'perch'},dockHeadHits:new WeakSet(),grip:{state:null},
    tapDockHead:()=>calls.push('tap'),resetGrip(){this.grip.state=null;}};
  const pointer=bindDesktopPointer(puppet, {
    dragStart:info=>calls.push(info.part??info.axis),dragEnd:cancel=>calls.push(cancel?'cancel':'done'),
  },{hold:value=>calls.push(value)});
  const fire=(type,extra={})=>{
    const e=Object.assign(new Event(type),{pointerId:1,button:0,screenX:30,screenY:20,...extra});
    if (type==='pointerdown') puppet.dockHeadHits.add(e);
    canvas.dispatchEvent(e);
  };
  return {fire,doc,keys,calls,puppet,captured,pointer};
}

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
