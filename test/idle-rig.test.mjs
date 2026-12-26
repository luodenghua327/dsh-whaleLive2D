import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createWhaleLive2d, loadModel } from '../src/index.mjs';
import { makePose, breathAt, idleBlink, IDLE_PERIOD } from '../runtime/idle-pose.mjs';
import { gridFor } from '../runtime/idle-rig.mjs';
import { WhalePuppet, puppetFiles } from '../runtime/whale-puppet.mjs';

const model = loadModel();
const layers = model.idleLayers;
const ids = layers.map(l => l.id);
const base = createWhaleLive2d().getState();
const pose = (t, params = {}, motion = {}) => makePose(t, {
  ...base, params: { ...base.params, ...params }
}, motion);
const near = (a, b) => assert.ok(Math.abs(a-b) < 1e-7, `${a} != ${b}`);
function same([x,y], [u,v]) { near(x,u); near(y,v); }

test('插件服务可直接调节待机，自动眨眼和手动眨眼独立计时', () => {
  let now=0;
  const api=createWhaleLive2d({now:()=>now});
  assert.equal(api.getState().blinkElapsed,null);
  assert.deepEqual(api.listParams(),api.invoke('listParams'));
  assert.deepEqual(api.listMouths(),api.invoke('listMouths'));
  assert.equal(api.setIdle(false).idle,false);
  assert.equal(api.setAutoBlink(false).autoBlink,false);
  assert.equal(api.blink().blinkElapsed,0);
  now=.1;
  const s=api.getState();
  assert.equal(s.blinkElapsed,.1);
  assert.equal(s.autoBlink,false);
  assert.equal(s.idle,false);
  now=.2;
  assert.equal(api.getState().blinkElapsed,null);
  api.setIdle(true);
  api.setAutoBlink(true);
  assert.equal(api.setParams({breath:.85,hairSway:1.2,handSway:.8,tailSway:1}).idle,true);
  assert.equal(api.getState().autoBlink,true);
  api.blink();
  assert.equal(api.reset().blinkElapsed,null);
});

test('23 张补画图的实际尺寸、原点和绘制顺序符合模型', () => {
  const files = puppetFiles(model);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(files.filter(f => f.startsWith('idle/')).length,23);
  assert.deepEqual(layers.filter(l => l.plane).map(l => l.id),['Features','Accents']);
  for (const {file,at:[x,y],size:[w,h],crop} of layers) {
    assert.ok(x>=0 && y>=0 && x+w<=model.canvas.width && y+h<=model.canvas.height);
    if (!file) continue;
    assert.ok(files.includes(file));
    const png=readFileSync(new URL('../assets/'+file,import.meta.url));
    assert.equal(png.toString('ascii',1,4),'PNG');
    assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],crop ? [1152,2048] : [w,h]);
    if(!crop) assert.equal(png[25],6,'需要 RGBA '+file);
  }
  for (const stack of [
    ['Tail','Hair_Back','Hair_Side_L','Legs','Skirt','Bodice','Apron','Sleeve_L','Bow','Hand_L'],
    ['Hair_Side_R','Bodice','Sleeve_R','Bow','Hand_R','Lock_R','Fin_R'],
    ['Fin_L','Face','Fringe_Shadow','Features','Fringe','Accents','Ahoge']
  ]) {
    const order=stack.map(id=>ids.indexOf(id));
    assert.ok(order.every((n,i)=>n>=0&&(!i||n>order[i-1])));
  }
});

test('完整待机周期可重复定位，脚底锚定，呼吸先于手腕', () => {
  let peaks=0;
  for (let i=0;i<IDLE_PERIOD*60;i++) {
    const t=i/60;
    if(breathAt(t)>breathAt(t-1/60) && breathAt(t)>=breathAt(t+1/60)) peaks++;
  }
  assert.equal(peaks,4);
  for(const t of [0,.21,1,2.78,6.7,13.8,17.999]) {
    const a=pose(t), b=pose(t+IDLE_PERIOD);
    for(const l of layers) {
      const x=l.at[0]+.6*l.size[0], y=l.at[1]+.7*l.size[1];
      same(a.point(l.id,x,y),b.point(l.id,x,y));
    }
    same(a.point('Shoes',482,1726),[482,1726]);
    same(a.point('Legs',464,1633),[464,1633]);
  }
  const peakAt=(id,x,y)=>{
    const ys=Array.from({length:200},(_,i)=>pose(i/100).point(id,x,y)[1]);
    return ys.indexOf(Math.min(...ys))/100;
  };
  assert.ok(peakAt('Hand_L',427,1098)>peakAt('Bodice',456,1030)+.06);
  const inhale=pose(1), exhale=pose(3.6);
  const width=q=>q.point('Bodice',665,1040)[0]-q.point('Bodice',424,1040)[0];
  assert.ok(width(inhale)>width(exhale)+8);
});

test('发根和五官紧跟头部，发梢、呆毛、双袖及手掌各自局部弯曲', () => {
  const q=pose(1.25,{lookX:.7,bodyX:-1,lookY:.7},{headRot:.035,headY:4});
  for(const id of ['Features','Accents','Hair_Back','Fringe','Ribbon_L','Fin_L','Ahoge']) {
    same(q.point(id,495,526),q.point('Face',495,526));
  }
  same(q.point('Hair_Side_R',805,868),q.point('Face',805,868));
  for (const [id,x,y0,y1] of [
    ['Hair_Side_L',298,910,1365],['Hair_Side_R',802,903,1350],['Ahoge',519,416,520],
    ['Fringe',526,623,849],['Sleeve_L',400,1040,1220],['Sleeve_R',676,1040,1220],
    ['Hand_L',446,1055,1137],['Hand_R',635,1051,1135],['Bow',578,1015,1092]
  ]) {
    const bend=[.2,1.05,2.6,4.7].map(t=>{
      const {point}=pose(t);
      const a=point(id,x,y0), b=point(id,x,y1), c=point(id,x,(y0+y1)/2);
      return Math.hypot(c[0]-(a[0]+b[0])/2,c[1]-(a[1]+b[1])/2);
    });
    assert.ok(Math.max(...bend)>.025,id+' 只有整体变换');
  }
});

test('待机关掉或总幅度归零会停住自主运动，转头、挥手和跳跃仍可用', () => {
  for(const t of [0,2.2,13.4]) {
    const paused=makePose(t,{...base,idle:false});
    const zero=pose(t,{breath:0});
    for (const l of layers) {
      const x=l.at[0]+l.size[0]/2, y=l.at[1]+l.size[1]/2;
      same(paused.point(l.id,x,y),[x,y]);
      same(zero.point(l.id,x,y),[x,y]);
    }
  }
  const q=pose(1,{breath:0,lookX:1},{handR:.22,bodyY:-55});
  same(q.point('Shoes',460,1726),[460,1671]);
  assert.ok(q.point('Face',547,802)[0]>560);
  assert.ok(q.point('Hand_R',641,1061)[0]>656);
});

test('三项局部幅度独立夹取，复位后回到 100%', () => {
  const api=createWhaleLive2d();
  const {params}=api.invoke('setParams',{hairSway:3,handSway:-1,tailSway:.4});
  assert.deepEqual([params.hairSway,params.handSway,params.tailSway],[1.5,0,.4]);
  assert.deepEqual(api.reset().params,base.params);
  for(const [control,id,x,y] of [['hairSway','Hair_Side_L',205,1335],['handSway','Hand_R',641,1062],['tailSway','Tail',1071,1183]]) {
    const a=pose(1.08),b=pose(1.08,{[control]:0});
    assert.notDeepEqual(a.point(id,x,y),b.point(id,x,y));
    same(a.point('Face',550,800),b.point('Face',550,800));
    if(control!=='tailSway') same(a.point('Tail',1070,1182),b.point('Tail',1070,1182));
  }
});

test('合眼和睁眼按顺序经过三档眼型，循环交界处连续', () => {
  const eyes=t=>model.blinkFrames.find(f=>idleBlink(t)>f.above)?.eyes??'open';
  const sample=[];
  for(let i=0;i<300;i++){
    const n=eyes(i/1000);
    if(n!==sample.at(-1)) sample.push(n);
  }
  assert.deepEqual(sample,['open','blink_high','blink_mid','blink_low','closed','blink_low','blink_mid','blink_high','open']);
  near(idleBlink(0),idleBlink(IDLE_PERIOD));
  assert.equal(eyes(3.68),'closed');
  assert.equal(eyes(8.04),'closed');
  assert.equal(eyes(7.28),'open');
});

test('极限控制量下各层不越画布，网格所有三角形方向一致', () => {
  const det=(q,a,b,c)=>(q[b]-q[a])*(q[c+1]-q[a+1])-(q[b+1]-q[a+1])*(q[c]-q[a]);
  for(const layer of layers) {
    const {vertices:v,indices:i}=gridFor(layer);
    const buf=new Float64Array(v.length);
    for(let j=0;j<108;j++) {
      const sign=j%2?1:-1;
      const q=pose(j/6,{bodyX:sign,lookX:sign,lookY:-sign,hairSway:1.5,tailSway:1.5,handSway:1.5},
        {headRot:sign*.06,headX:sign*18,handR:sign*.25,bodyY:j%3?-60:0,squash:.02});
      for(let k=0;k<v.length;k+=4) {
        const [x,y]=q.point(layer.id,v[k],v[k+1]);
        assert.ok(x>0 && y>0 && x<1152 && y<2048,layer.id);
        buf[k]=x; buf[k+1]=y;
      }
      for(let k=0;k<i.length;k+=3) {
        const a=4*i[k],b=4*i[k+1],c=4*i[k+2];
        const ratio=det(buf,a,b,c)/det(v,a,b,c);
        assert.ok(ratio>.45 && ratio<1.6,layer.id);
      }
    }
  }
});

test('运行时嘴型按手动、说话、张嘴参数、表情的顺序取值，序列不调用待机网格', () => {
  const ctx=new Proxy({}, {get:()=>()=>{}});
  const p=new WhalePuppet({width:576,height:1024,getContext:()=>ctx});
  const api=createWhaleLive2d({now:()=>0});
  p.model=model; p.controller=api.controller; p.loaded=true;
  const seen=[];
  p.rig={draw(_ctx,t,state,mo,keys){seen.push(keys);return 'mesh'}};
  const at=t=>{ p.manualTime=t;p.draw();return p.lastDrawn.mouth; };
  api.setExpression('sad'); assert.equal(at(.4),'frown');
  api.setMouth(.75); assert.equal(at(.4),'open_wide');
  api.setTalking(true); assert.equal(at(.325),'closed');
  api.setMouth('grin'); assert.equal(at(.325),'grin');
  assert.equal(new Set(seen.map(k=>k.Features)).size,1);
  assert.equal(new Set(seen.map(k=>k.Accents)).size,4);
  api.playSequence('hop'); p.draw(); assert.equal(seen.length,4);
  api.stopSequence(); p.draw(); assert.equal(seen.length,5);
});
