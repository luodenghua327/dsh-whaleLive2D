import test from 'node:test';
import assert from 'node:assert/strict';
import { PartGrip, gripTransform, landingOffset, SWING_DEGREES, SWING_SECONDS, BODY_CENTER, FOOT_CENTER } from '../runtime/grip.mjs';
import { gridFor, meshHit, IdleRig } from '../runtime/idle-rig.mjs';
import { makePose } from '../runtime/idle-pose.mjs';
import { createWhaleLive2d } from '../src/index.mjs';
import { computeTransformStage, expandGripStage, gripLayout } from '../desktop/stage.mjs';
import { rotatePoint } from '../src/transform-bounds.mjs';

const api = createWhaleLive2d();
const state = api.getState();
const parts = [{id:'Ahoge',x:532,y:435},{id:'Tail',x:1001,y:1186}];

test('隐藏导致抓取中断后重置释放指针，下一次按下仍能抓住呆毛或尾巴', t => {
  const listeners=new Map(), releases=[];
  const canvas={
    width:1152,height:2048,
    getBoundingClientRect:()=>({left:0,top:0,width:1152,height:2048}),
    addEventListener:(k,fn)=>listeners.set(k,fn),
    removeEventListener:k=>listeners.delete(k),
    setPointerCapture:()=>{},
    releasePointerCapture:id=>releases.push(id),
  };
  for (const [key,value] of Object.entries({
    getComputedStyle:()=>({width:'1152px',height:'2048px'}),
    addEventListener:()=>{},removeEventListener:()=>{},
  })) {
    const was=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{value,configurable:true});
    t.after(()=>{ if (was) Object.defineProperty(globalThis,key,was); else delete globalThis[key]; });
  }
  let hit=parts[0];
  const grip=new PartGrip();
  grip.bind(canvas,()=>hit,()=>{},()=>0);
  const down=id=>listeners.get('pointerdown')({button:0,pointerId:id,clientX:hit.x,clientY:hit.y});
  down(6);
  assert.equal(grip.state.part,'Ahoge');
  grip.reset();
  assert.equal(grip.state,null);
  down(7);
  assert.equal(grip.state.part,'Ahoge');
  listeners.get('lostpointercapture')({pointerId:6});
  assert.equal(grip.state.held,true);
  grip.reset();
  hit=parts[1];down(7);
  assert.equal(grip.state.part,'Tail');
  grip.unbind();
  assert.deepEqual(releases,[6,7,7]);
  assert.equal(listeners.size,0);
});
const near = (a,b,tol=.0001) => assert.ok(Math.abs(a-b)<tol,`${a} != ${b}`);
const deg = a => a*180/Math.PI;
const screenPoint = (g,point,width=1152,rotation=0,origin={x:552.5,y:728.5}) => {
  const t=gripTransform(g,origin,width,rotation);
  const p=rotatePoint(...point,origin.x,origin.y,rotation+t.rotation);
  return [p.x*width/1152+t.x,p.y*width/1152+t.y];
};

test('呆毛与尾巴轻点只变形自身，根部不脱开，按住不动不触发全身，取消不回放',()=>{
  for (const hit of parts) {
    const g=new PartGrip();
    g.down(hit,40,10,.32,0);
    g.move(44,10,500);
    assert.equal(g.sample(1000),null);
    g.up(1000);
    const grip=g.sample(1060);
    assert.equal(grip.dragged,false);
    const base=makePose(.4,state), pose=makePose(.4,state,{grip});
    for(const l of api.model.idleLayers) {
      if(l.id!==hit.id) assert.deepEqual(pose.point(l.id,...l.at),base.point(l.id,...l.at));
    }
    const root=hit.id==='Ahoge' ? [510,535] : [698,1300];
    assert.deepEqual(pose.point(hit.id,...root),base.point(hit.id,...root));
    const tip=hit.id==='Ahoge' ? [608,425] : [1030,1145];
    assert.ok(Math.hypot(...pose.point(hit.id,...tip).map((v,i)=>v-base.point(hit.id,...tip)[i]))>24);
    assert.ok(g.sample(1180).twist<0);
    assert.equal(g.sample(1750),null);
    g.down(hit,0,0,1,2000); g.up(2010,true);
    assert.equal(g.sample(2020),null);
  }
});

test('横向甩动带动呆毛悬摆，尾巴牵引侧倾，松手仍有速度并在有限时间内回正',()=>{
  for (const hit of parts) for (const step of [8,16,33,70]) {
    const g=new PartGrip();
    g.down(hit,40,10,.32,0);
    let peak=0;
    for(let t=step;t<=220;t+=step) {
      g.move(40+t*.7,10+t*.2,t);
      const s=g.sample(t);
      assert.ok(s.reaction);
      peak=Math.max(peak,Math.abs(s.angle));
    }
    assert.ok(peak>.1);
    if (hit.id==='Tail') assert.ok(g.state.angle<-.32);
    g.up(224);
    const after=g.sample(306);
    assert.ok(Math.abs(after.angle)>.02);
    if(hit.id==='Ahoge') assert.ok(Math.abs(after.driftX)>1);
    else assert.ok(after.landing[1]>100);
    assert.equal(g.sample(600).reaction,false);
    assert.ok(g.sample(1420).dragged);
    assert.equal(g.sample(224+1000*SWING_SECONDS),null);
    assert.equal(g.state,null);
  }
});

test('短甩后多次左右换向且幅度依次变小，15 帧到 120 帧的节奏和收尾一致',()=>{
  for(const hit of parts) {
    const results=[];
    for(const fps of [15,30,60,120]) {
      const g=new PartGrip();
      g.down(hit,0,0,.32,0);
      // 各帧率使用完全相同的指针事件，绘制采样的时间不同。
      let next=1000/fps;
      for(let t=10;t<=240;t+=10) {
        while(next<t){g.sample(next);next+=1000/fps}
        g.move(t*.56,-t*.21,t);
      }
      g.up(240);
      const peaks=[];
      for(let i=0;i<SWING_SECONDS*fps;i++) {
        const f=g.sample(240+i*1000/fps);
        const a=deg(f.angle);
        assert.ok(Math.abs(a)<=SWING_DEGREES[hit.id]+1e-6);
        if(!peaks.length || a*peaks.at(-1)<0) peaks.push(a);
        else if(Math.abs(a)>Math.abs(peaks.at(-1))) peaks[peaks.length-1]=a;
      }
      assert.ok(peaks.length>=7);
      const [low,high] = hit.id==='Tail' ? [66,80] : [28,36];
      assert.ok(Math.abs(peaks[0])>low && Math.abs(peaks[0])<high);
      for (let i=1;i<6;i++) {
        assert.ok(Math.abs(peaks[i])>2 && Math.abs(peaks[i])<Math.abs(peaks[i-1]));
        if (results.length) near(peaks[i],results[0][i],1.6);
      }
      results.push(peaks);
      const end=g.sample(240+SWING_SECONDS*1000-1);
      assert.ok(Math.max(Math.abs(end.angle),Math.abs(end.hairMid),Math.abs(end.hairTip))<.00001);
      assert.equal(g.sample(240+SWING_SECONDS*1000),null);
    }
  }
});

test('快甩和急加速有上限，慢拖仍有反应，水平、斜向和旋转后的滑行共用速度预算',()=>{
  for(const fps of [15,30,60,120]) {
    const simulate=(path,rotation=0)=>{
      const g=new PartGrip();
      g.down(parts[0],0,0,.3125,0,rotation);
      for(let t=10;t<=240;t+=10) {
        g.move(...path(t),t);
        assert.ok(Math.hypot(g.state.vx,g.state.vy)<=1210);
      }
      g.up(240);
      let peak=0,slide=0;
      for(let i=0;i<fps;i++){
        const f=g.sample(240+i*1000/fps);
        peak=Math.max(peak,Math.abs(deg(f.angle)));
        slide=Math.max(slide,Math.hypot(f.driftX,f.driftY)*.3125);
      }
      assert.ok(slide<=8.3);
      return peak;
    };
    const slow=simulate(t=>[.125*t,0]);
    const medium=simulate(t=>[.3*t,0]);
    const fast=simulate(t=>[1.5*t,0]);
    assert.ok(slow>13 && slow<18 && medium>23 && medium<29 && fast>30 && fast<36);
    near(simulate(t=>[0,1.5*t],90),fast);
    near(simulate(t=>[15*t,0]),fast,.1);
    assert.ok(simulate(t=>[-1.25*t,-1.25*t])<24);
    assert.ok(simulate(t=>[.12*Math.min(150,t)+1.8*Math.max(t-150,0),0])<23);
    assert.ok(simulate(t=>[.12*t+(t===240?90:0),0])<18);
    assert.ok(simulate(t=>[1.5*(120-Math.abs(120-t)),0])<18);
  }
});

test('第一帧前松手也按甩出方向回弹，停顿后单个突跳不会沿用此前的速度',()=>{
  for(const time of [5,10,33,70,180])for(const dir of [-1,1]){
    const g=new PartGrip();
    g.down(parts[0],0,0,.32,0);
    g.move(180*dir,0,time);
    g.up(time);
    const f=g.sample(time+120);
    assert.ok(dir*f.angle>0 && dir*f.driftX>0 && Math.abs(deg(f.angle))<12);
    g.down(parts[0],0,0,.32,500);
    for(let t=510;t<=710;t+=10)g.move(-dir*(t-500),0,t);
    g.move(0,0,1500);
    assert.ok(g.state.vx*dir>0 && g.state.vx*dir<670);
    g.up(2000);
    assert.ok(Math.abs(g.sample(2100).driftX)<.05);
  }
});

test('连续加速和反向时抑制共振，提尾仍能越过水平并回到原来悬挂角',()=>{
  for(const hit of parts) {
    const g=new PartGrip();
    g.down(hit,0,0,.3125,0);
    let peak=0, speed=0;
    for(let t=10;t<=4000;t+=10) {
      g.move(120*Math.sin(t*.009),0,t);
      peak=Math.max(peak,Math.abs(deg(g.sample(t).angle)));
      speed=Math.max(speed,Math.abs(g.state.speed));
    }
    if(hit.id==='Ahoge')assert.ok(peak>30 && peak<44 && speed<6.7);
    else {
      assert.ok(peak>90 && peak<104 && speed<7.6);
      for(let t=4010;t<=10000;t+=10)g.sample(t);
      near(deg(g.state.angle),-76,.1);
    }
  }
});

test('按住时也会多次往返，尾巴越过水平后稳定悬挂，暂停待机时仍有独立发梢惯性',()=>{
  const frozen={...state,idle:false};
  const base=makePose(0,frozen);
  for(const hit of parts){
    const g=new PartGrip();
    g.down(hit,0,0,.32,0);
    const rest=hit.id==='Tail' ? -76 : deg(Math.atan2(551-hit.x,1070-hit.y));
    const trace=[];
    for(let t=10;t<=5000;t+=10){
      if(t<=240) g.move(t*.56,-t*.21,t);
      const f=g.sample(t);
      const pose=makePose(0,frozen,{grip:f});
      const off=makePose(0,{...frozen,params:{...state.params,hairSway:0}},{grip:f});
      for(const id of ['Hair_Side_L','Hair_Side_R']){
        const x=id.endsWith('L')?250:815;
        assert.deepEqual(pose.point(id,x,862),base.point(id,x,862));
        assert.deepEqual(off.point(id,x,1350),base.point(id,x,1350));
      }
      const p=pose.point('Hair_Side_L',250,1350);
      const tip=p[0]-250;
      const localAngle=Math.atan2(p[0]-250,p[1]-890);
      trace.push({t,angle:deg(f.angle),tip,mid:g.state.mid,end:g.state.tip,apparent:deg(f.angle-localAngle)});
    }
    const crossings=trace.filter((q,i)=>i&&q.t>250&&(q.angle-rest)*(trace[i-1].angle-rest)<0);
    assert.ok(crossings.length>=5);
    near(trace.at(-1).angle,rest,.2);
    if(hit.id==='Tail')assert.ok(Math.min(...trace.map(q=>q.angle))<-90);
    assert.ok(Math.max(...trace.map(q=>Math.abs(q.tip)))>60);
    // 以同一个可见拐点检查身体、发束关节和变形后发梢，避免只加粗或缩放同相波形。
    const extreme=key=>trace.slice(20,66).reduce((a,b)=>
      (hit.id==='Tail'? a[key]<b[key]:a[key]>b[key]) ? a:b).t;
    assert.ok(extreme('angle')<extreme('mid') && extreme('mid')<extreme('end'));
    assert.ok(extreme('apparent')>extreme('angle'));
  }
});

test('松尾连续交给重心，接近直立才落脚，尾鳍继续扭动不再拖着脚绕圈',()=>{
  const hit=parts[1], point=[1013,1141];
  for(const angle of [0,90,-135,270]) for(const width of [280,360,450]){
    const g=new PartGrip();
    g.down(hit,0,0,width/1152,0,angle);
    g.move(-32,-115,20);
    for(let t=40;t<6000;t+=20)g.sample(t);
    const held={...g.sample(6000),point};
    const center=screenPoint(held,BODY_CENTER,width,angle);
    g.up(6000,false,held);
    const release=g.sample(6000);
    assert.deepEqual(release.pivot,BODY_CENTER);
    for(const p of [FOOT_CENTER,BODY_CENTER,point,[407,745]]) {
      const before=screenPoint(held,p,width,angle);
      screenPoint(release,p,width,angle).forEach((q,i)=>near(q,before[i]));
    }
    const offset=landingOffset(release.landing,width,angle);
    const idle=screenPoint(null,FOOT_CENTER,width,angle);
    const goal=[idle[0]+offset.x,idle[1]+offset.y];
    if(!angle) {
      near(goal[0],center[0],.08);
      near(goal[1]-center[1],(FOOT_CENTER[1]-BODY_CENTER[1]+60)*width/1152,.1);
    }
    for(let t=340;t<2700;t+=20) {
      const f=g.sample(6000+t);
      assert.deepEqual(f.pivot,FOOT_CENTER);
      const [x,y]=screenPoint(f,FOOT_CENTER,width,angle);
      const v=rotatePoint(x,y,...goal,-angle);
      near(v.x,goal[0]);
      assert.ok(v.y<=goal[1]+1e-5 && v.y>goal[1]-22);
      f.point=[1100+t,960-t];
      assert.deepEqual(screenPoint(f,FOOT_CENTER,width,angle),[x,y]);
    }
  }
});

test('尾巴甩出时保留有限的横向滑行，屏幕底部只限制新增下落量',()=>{
  for(const dir of [-1,1])for(const room of [115,16,0,-42]){
    const g=new PartGrip();
    g.down(parts[1],0,0,.32,0);
    g.move(10,-40,20);g.sample(3000);
    for(let t=3010;t<=3080;t+=10)g.move(10+(t-3000)*dir,-40,t);
    const held={...g.sample(3080),point:[990,1174]};
    g.up(3080,false,held,room);
    const f=g.sample(3080);
    const dx=f.landing[0]-(f.anchor[0]-BODY_CENTER[0]);
    assert.ok(Math.abs(dx)<=56.00001 && dx*dir>1);
    near(f.landing[1]*.32,Math.max(0,room));
  }
});

test('按三角网格坐标取点，旋转和局部形变后指针仍在原贴图位置',()=>{
  const origin={x:552.5,y:728.5};
  for(const hit of parts) {
    const grid=gridFor(api.model.idleLayers.find(l=>l.id===hit.id));
    grid.out=grid.vertices.slice();
    const picked=meshHit(grid,hit.x,hit.y);
    assert.ok(!meshHit(grid,10,10));
    near(picked.source[0],hit.x); near(picked.source[1],hit.y);
    const pose=makePose(1,state,{grip:{part:hit.id,pull:.95,twist:.4}});
    for(let i=0;i<grid.out.length;i+=4) grid.out.set(pose.point(hit.id,grid.vertices[i],grid.vertices[i+1]),i);
    const point=picked.position(grid.out);
    const grip={point,anchor:[hit.x,hit.y],angle:hit.id==='Tail'?-.68:.41,dragged:true,driftX:0,driftY:0};
    for(const width of [280,360,450]) for(const a of [0,90,-135,240]) {
      const t=gripTransform(grip,origin,width,a);
      const p=rotatePoint(...point,origin.x,origin.y,a+t.rotation);
      const at=rotatePoint(hit.x,hit.y,origin.x,origin.y,a);
      near(p.x+t.x*1152/width,at.x); near(p.y+t.y*1152/width,at.y);
    }
  }
});

test('回摆未停时换抓另一处，任意外部角度下抓点都沿用按下时的屏幕位置',()=>{
  const origin={x:552.5,y:728.5};
  for (const rotation of [0,-135,90]) for(const prev of parts) for(const hit of parts) {
    const g=new PartGrip();
    g.down(prev,80,40,.3125,0,rotation);
    for(let at=16;at<=256;at+=16) {
      g.move(80+at*.5,40-at*.2,at); g.sample(at);
    }
    g.up(258);
    const f=g.sample(299);
    f.point=[prev.x+11,prev.y-23];
    const old=gripTransform(f,origin,1152,rotation);
    const before=rotatePoint(hit.x,hit.y,origin.x,origin.y,rotation+old.rotation);
    g.down(hit,90,80,.3125,300,rotation,f);
    assert.equal(g.sample(319).part,prev.id);
    g.move(108,72,338);
    const active=g.sample(410);
    assert.equal(active.part,hit.id);
    active.point=[hit.x+18,hit.y-10];
    const t=gripTransform(active,origin,1152,rotation);
    const actual=rotatePoint(...active.point,origin.x,origin.y,rotation+t.rotation);
    near(actual.x+t.x,before.x+old.x);
    near(actual.y+t.y,before.y+old.y);
    g.up(430,true);
    assert.equal(g.sample(430+1000*SWING_SECONDS),null);
  }
});

test('尾巴松手回摆时再点呆毛，保留原先的回摆并叠加局部扭动',()=>{
  const g=new PartGrip();
  g.down(parts[1],0,0,.32,0);
  g.move(-35,15,32);
  g.sample(150);
  g.up(160);
  const release=g.sample(180);
  release.point=[1000,1180];
  g.down(parts[0],10,10,.32,180,0,release);
  g.up(205);
  const frame=g.sample(255);
  assert.equal(frame.part,'Tail');
  assert.ok(frame.dragged && !frame.held && Math.abs(frame.angle)>.1);
  assert.ok(frame.tap.twist>.5);
  const pose=makePose(.4,state,{grip:frame});
  const tap=makePose(.4,state,{grip:frame.tap});
  assert.deepEqual(pose.point('Ahoge',601,425),tap.point('Ahoge',601,425));
  assert.equal(g.sample(160+1000*SWING_SECONDS),null);
});

test('桌宠牵引只扩大透明余量，三档尺寸和外部旋转都不改变原有锚点与倍率',()=>{
  for(const hit of parts) for(const width of [280,360,450]) for(const rotation of [0,45,90,135,180,270]) {
    const base={width,height:Math.round(width*16/9),x:500,y:140};
    const stage=computeTransformStage(base,{rotation});
    const extended=expandGripStage(stage,{...hit,part:hit.id});
    assert.equal(extended.desiredX+extended.canvasLeft,base.x);
    assert.equal(extended.desiredY+extended.canvasTop,base.y);
    assert.equal(extended.baseWidth,width);
    for (const delta of [-108,-65,0,54,108]) {
      const area={x:200,y:200,width:780,height:630};
      const at=gripLayout(extended,{x:-500,y:600,rotation:delta},area);
      assert.ok(at.head.left>=area.x-.01 && at.head.right<=area.x+area.width+.01);
      assert.ok(at.head.top>=area.y-.01 && at.head.bottom<=area.y+area.height+.01);
    }
  }
});

function checkGrid(layer) {
  const {vertices:v,indices}=gridFor(layer);
  const out=new Float64Array(v.length);
  return pose=>{
    for(let i=0;i<v.length;i+=4) {
      const [x,y]=pose.point(layer.id,v[i],v[i+1]);
      if (!(x>0&&x<1152&&y>0&&y<2048)) assert.fail(`${layer.id} ${x},${y}`);
      out[i]=x;out[i+1]=y;
    }
    for(let i=0;i<indices.length;i+=3) {
      const a=4*indices[i],b=4*indices[i+1],c=4*indices[i+2];
      const d=q=>(q[b]-q[a])*(q[c+1]-q[a+1])-(q[b+1]-q[a+1])*(q[c]-q[a]);
      const ratio=d(out)/d(v);
      if (!(ratio>.23)) assert.fail(`${layer.id} area ratio ${ratio}`);
    }
  };
}

test('最强牵引及点击下的两片网格没有翻面和画布截断',()=>{
  for(const {id} of parts) {
    const verify=checkGrid(api.model.idleLayers.find(l=>l.id===id));
    for (const [pull,twist] of [[0,1.04],[0,-.4],[1.12,.73],[1.12,-.73],[1,0]]) for(let j=0;j<72;j++){
      verify(makePose(j/4,{...state,params:{...state.params,tailSway:1.5,hairSway:1.5}},{grip:{part:id,pull,twist}}));
    }
  }
});

const localParts=['torso','skirt','hem','feet'];
test('分层默认关闭，轻点和待机不受影响，拖动中平滑开关，整体角度、发梢与落点保持一致',()=>{
  for (const hit of parts) {
    const base=new PartGrip(),extra=new PartGrip();
    assert.equal(extra.layeredInertia,false);
    extra.layeredInertia=true;
    extra.down(hit,0,0,.32,0);extra.up(10);
    assert.equal(extra.sample(60).dragged,false);
    for(const g of [base,extra]){
      g.reset();
      g.down(hit,0,0,.32,0);
      for(let t=10;t<=240;t+=10) g.move(.56*t,-.21*t,t);
    }
    assert.equal(extra.layeredInertia,true);
    const reference=base.sample(240),active=extra.sample(240);
    assert.ok(localParts.every(k=>reference[k]===0 && Math.abs(active[k])>.15));
    extra.layeredInertia=false;
    assert.deepEqual(extra.sample(240),active);
    for(const g of [base,extra])g.up(240);
    for(let t=250;t<1400;t+=10){
      const a=base.sample(t),b=extra.sample(t);
      for(const k of ['angle','anchor','landing','hairMid','hairTip','driftX','driftY'])assert.deepEqual(a[k],b[k]);
      assert.ok(localParts.every(k=>a[k]===0));
      if(t>=390&&t<=550)assert.ok(localParts.every(k=>b[k]===0));
      if(t===550)extra.layeredInertia=true;
      if(t===750)assert.ok(Math.abs(b.hem)>.05);
    }
    const final=extra.sample(240+SWING_SECONDS*1000-1);
    assert.ok(localParts.every(k=>Math.abs(final[k])<.00001));
  }
});

test('裙腰随衣身，裙子上段、整片围裙、花边和鞋分别响应，脚踝对齐',()=>{
  const frozen={...state,idle:false};
  for(const fps of [30,60,120]){
    const g=new PartGrip();
    g.layeredInertia=true;
    g.down(parts[0],0,0,.3125,0);
    for(let t=10;t<=240;t+=10)g.move(.56*t,-.21*t,t);
    g.up(240);
    const trace=[];
    for(let n=0;n<fps;n++){
      const ms=n*1000/fps,grip=g.sample(240+ms),pose=makePose(0,frozen,{grip});
      const at=(id,y)=>pose.point(id,550,y)[0]-550;
      const noSkirt=makePose(0,frozen,{grip:{...grip,skirt:0,hem:0}});
      assert.deepEqual(pose.point('Bodice',547,1010),[547,1010]);
      for (const x of [424,547,637]) {
        assert.deepEqual(pose.point('Bodice',x,1200),pose.point('Skirt',x,1200));
        for(const y of [1200,1260,1325,1470]) assert.deepEqual(pose.point('Skirt',x,y),pose.point('Apron',x,y));
        for(const y of [1640,1670]) assert.deepEqual(pose.point('Legs',x,y),pose.point('Shoes',x,y));
      }
      trace.push({ms,waist:at('Skirt',1200),upper:at('Skirt',1290),panel:at('Apron',1380),
        independent:at('Skirt',1290)-(noSkirt.point('Skirt',550,1290)[0]-550),
        hem:at('Skirt',1590),foot:at('Shoes',1733)});
    }
    const peak=k=>trace.filter(q=>q.ms<450).reduce((a,b)=>a[k]<b[k]?a:b);
    assert.ok(peak('independent').independent< -4);
    for(const [k,lo,hi] of [['waist',4,7],['upper',10,17],['panel',18,26],['hem',36,50],['foot',16,26]]) {
      assert.ok(-peak(k)[k]>lo&&-peak(k)[k]<hi);
    }
    assert.ok(peak('waist').ms<peak('panel').ms && peak('panel').ms<=peak('hem').ms &&
      peak('hem').ms<peak('foot').ms);
  }
});

test('Canvas 用相同腰部支点带动整裙和围裙，腿鞋不分离',()=>{
  const idleLayers=api.model.idleLayers.filter(l=>['Skirt','Apron','Bodice','Shoes','Legs'].includes(l.id))
    .map(({id,at,size})=>({id,at,size,file:id}));
  const images=new Map(idleLayers.map(({id,size:[width,height]})=>[id,{width,height}]));
  const rig=new IdleRig({idleLayers},images);
  rig.mode='canvas';
  const ctx={save(){},restore(){},transform(){},drawImage(){}};
  const at=(id,x,y)=>{
    const {at:[left,top],size:[w,h],affine:[a,b,c,d,e,f]}=rig.layers.find(l=>l.id===id);
    x-=left+w/2; y-=top+h/2;
    return [a*x+c*y+e,b*x+d*y+f];
  };
  for(const torso of [-1,.35,1])for(const skirt of [-1,1])for(const hem of [-1,.5,1]){
    const grip={torso,skirt,hem,feet:-torso};
    assert.equal(rig.draw(ctx,0,{...state,idle:false},{grip}),'canvas');
    const seam=(one,two,x,y)=>at(one,x,y).forEach((v,i)=>near(v,at(two,x,y)[i]));
    seam('Bodice','Skirt',547,1200);
    for(const x of [440,547,635]){
      for(const y of [1200,1290,1440])seam('Skirt','Apron',x,y);
      seam('Legs','Shoes',x,1660);
    }
    if(skirt===hem && skirt===torso)assert.ok(Math.abs(at('Skirt',547,1290)[0]-547)>12);
  }
});

test('提尾离手不跳，鞋底先于裙子停稳，换抓呆毛时保持原来的分层相位',()=>{
  for(const at of [45,230,500]) {
    const g=new PartGrip();
    g.layeredInertia=true;
    g.down(parts[1],0,0,.32,0);
    for(let t=10;t<=240;t+=10)g.move(-.65*t,.28*t,t);
    const held=g.sample(240);
    g.up(240,false,held);
    const first=g.sample(240);
    for (const k of localParts)near(held[k],first[k]);
    const release=g.sample(240+at);
    if(at>=320){
      const pose=makePose(0,{...state,idle:false},{grip:release});
      assert.equal(release.feet,0);
      assert.deepEqual(pose.point('Shoes',...FOOT_CENTER),FOOT_CENTER);
      assert.ok(Math.abs(release.hem)>.05);
    }
    g.down(parts[0],0,0,.32,240+at,0,release);
    g.move(30,0,250+at);
    const next=g.sample(250+at);
    for(const k of localParts)near(next[k],release[k]);
  }
});

test('躯干与整裙相反运动时腰部、裙边、腿鞋、尾根网格均不越界或翻面',()=>{
  const grids=api.model.idleLayers.filter(l=>/^(Bodice|Bow|Hand|Sleeve|Tail|Skirt|Apron|Legs|Shoes)/.test(l.id)).map(checkGrid);
  assert.equal(grids.length,11);
  for (const torso of [-1,1])for(const skirt of [-1,1])for(const hem of [-1,1])for(const feet of [-1,1]){
    for(let i=0;i<72;i++) {
      const grip={part:'Tail',pull:1.12,twist:i%2?.73:-.73,torso,skirt,hem,feet};
      const params={...state.params,bodyX:i%2?1:-1,handSway:1.5,tailSway:1.5};
      const pose=makePose(i/4,{...state,params},{grip,handR:.25,bodyY:-50,squash:.02});
      for(const verify of grids) verify(pose);
    }
  }
});

test('发梢与发束反向摆动，叠加转头、侧身和 150% 头发摆幅时每片网格都保留面积',()=>{
  const grids=api.model.idleLayers.filter(l=>/^(Hair_Side|Lock|Ribbon|Fringe|Ahoge)/.test(l.id)).map(checkGrid);
  assert.equal(grids.length,9);
  for(const hairSway of [1,1.5]) for(const bodyX of [-1,0,1]) for(const lookX of [-1,1]) {
    const params={...state.params,hairSway,bodyX,lookX};
    for(const hairMid of [-1,1]) for(const hairTip of [-1,1]) for(let j=0;j<72;j++){
      const pose=makePose(j/4,{...state,params},{grip:{part:'Tail',hairMid,hairTip}});
      for (const verify of grids) verify(pose);
    }
  }
});

test('桌面为保留头部调整了画面时，从屏幕上实际的重心离手，换抓也保留该修正',()=>{
  for(const rotation of [0,45,-90,135]) {
    const g=new PartGrip(),width=360,unit=width/1152,hit=parts[1];
    g.down(hit,0,0,unit,0,rotation);
    g.move(-30,-12,10);
    const offset=[24,-33];
    const held={...g.sample(5100),point:[990,1150],screenOffset:offset};
    const center=screenPoint(held,BODY_CENTER,width,rotation);
    g.up(5100,false,held);
    const released=g.sample(5100);
    screenPoint(released,BODY_CENTER,width,rotation).forEach((p,i)=>near(p,center[i]+offset[i]));
    const next=parts[0];
    const before=screenPoint(released,[next.x,next.y],width,rotation);
    g.down(next,12,8,unit,5100,rotation,{...released,screenOffset:offset});
    g.move(25,8,5110);
    const regrab={...g.sample(5110),point:[next.x,next.y]};
    screenPoint(regrab,regrab.point,width,rotation).forEach((p,i)=>near(p,before[i]+offset[i]));
  }
});

test('等上一轮落点交接完成再拖，新的抓点不会重复继承上次平移',()=>{
  const g=new PartGrip(),hit=parts[1];
  g.down(hit,0,0,.32,0);
  g.move(-50,0,20);
  g.up(400,false,g.sample(400));
  const previous=g.sample(2000);
  const next=parts[0];
  g.down(next,12,8,.32,2000,0,previous);
  assert.equal(g.sample(3250),null);
  g.move(25,8,3300);
  assert.deepEqual(g.sample(3300).anchor,[next.x,next.y]);
});

test('三档尺寸叠加外部旋转，提起、甩动、回摆和松尾落地均在临时窗内',()=>{
  const hits=[...parts,{id:'Ahoge',x:605,y:444},{id:'Tail',x:1075,y:1106},{id:'Tail',x:914,y:1363}];
  const corners=[[0,315],[1152,315],[0,1744],[1152,1744]];
  for(const hit of hits) for(const rotation of [0,45,90,135,-135,-90]) for(const width of [280,360,450]){
    const base={x:120,y:12,width,height:Math.round(width*16/9)};
    const stage=expandGripStage(computeTransformStage(base,{rotation}),{...hit,part:hit.id});
    for(const dir of [-1,1]) for(const when of [170,310,1080]){
      const g=new PartGrip();
      g.down(hit,0,0,width/1152,0,rotation);
      for(let t=10;t<when+SWING_SECONDS*1000;t+=10){
        if(t<=Math.min(when,270))g.move(t*dir,-t*.57,t);
        const f=g.sample(t);
        const pose=makePose(t*.001,state,{grip:f});
        f.point=pose.point(hit.id,hit.x,hit.y);
        if(!f.pivot) f.anchor=f.anchor.map((a,i)=>f.point[i]+(a-f.point[i])*f.follow);
        if(t===when)g.up(t,false,f);
        for(const point of corners){
          const [x,y]=screenPoint(f,point,width,rotation);
          const u=stage.canvasLeft+x,v=stage.canvasTop+y;
          assert.ok(u>0 && u<stage.stageWidth && v>0 && v<stage.stageHeight);
        }
      }
    }
  }
});
