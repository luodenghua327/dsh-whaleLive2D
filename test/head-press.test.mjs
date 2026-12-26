import test from 'node:test';
import assert from 'node:assert/strict';
import { HeadPress, PRESS_IN_MS, PRESS_MS, pressureAt, squeeze, canvasPixel, onHead } from '../runtime/head-press.mjs';
import { loadModel } from '../src/index.mjs';
import { posePlacement } from '../src/pose-sequence.mjs';

const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,a+' vs '+b);
const identity={a:1,b:0,c:0,d:1,e:0,f:0};
const front={view:'front',matrix:identity};

test('轻点在 68ms 压到最深，只越过原位一次且 288ms 完全复位',()=>{
  assert.equal(PRESS_MS,288);
  assert.equal(pressureAt(-12),0);
  assert.equal(pressureAt(0),0);
  close(pressureAt(PRESS_IN_MS),1);
  const weights=Array.from({length:PRESS_MS+1},(_,ms)=>pressureAt(ms));
  assert.ok(Math.min(...weights)<-.07 && Math.min(...weights)>-.12);
  assert.equal(Math.max(...weights),1);
  assert.equal(weights.filter((v,i)=>i>0 && v<0 && weights[i-1]>=0).length,1);
  assert.equal(pressureAt(PRESS_MS),0);
  assert.equal(pressureAt(3000),0);
});

test('全身共用脚底支点，横向放宽 5%，竖向收至 88%，恢复后没有残余变换',()=>{
  const calls=[];
  const ctx={translate:(x,y)=>calls.push([x,y]),scale:(x,y)=>calls.push([x,y])};
  squeeze(ctx,1,547,1733);
  assert.deepEqual(calls,[[547,1733],[1.05,.88],[-547,-1733]]);
  for(const [x,y] of [[510,440],[545,770],[435,1100],[1080,1190],[390,1530],[547,1733]]) {
    const qx=calls[0][0]+(x+calls[2][0])*calls[1][0];
    const qy=calls[0][1]+(y+calls[2][1])*calls[1][1];
    close(qx-x,(x-547)*.05);
    close(qy-y,(1733-y)*.12);
  }
  squeeze(ctx,0,547,1733);
  assert.equal(calls.length,3);
});

test('快速重复点头从当前形变继续，力度和时长不累加',()=>{
  const p=new HeadPress();
  assert.equal(p.sample(50),0);
  for(const ms of [100,112,165,240,332,420,556,697,753]){
    const before=p.sample(ms);
    p.trigger(ms);
    close(before,p.sample(ms));
    assert.ok(before>=-.12 && before<=1);
  }
  assert.equal(p.active,true);
  assert.equal(p.sample(753+PRESS_MS),0);
  assert.equal(p.active,false);
});

test('扣除画布留白，再反算局部取景、转头、脚底缩放及相机位移',()=>{
  const canvas={width:720,height:1280,getBoundingClientRect:()=>({left:80,top:33,width:1000,height:640})};
  assert.deepEqual(canvasPixel(canvas,580,353),[360,640]);
  assert.equal(canvasPixel(canvas,300,400),null);
  assert.equal(canvasPixel(canvas,580,12),null);
  const frame={...front,head:{dx:43,dy:-60,angle:.095},matrix:{a:1.05,b:0,c:0,d:.88,e:-27.35,f:207.96}};
  function project(x,y) {
    const c=Math.cos(.095),s=Math.sin(.095);
    const tx=547+43+c*(x-547)-s*(y-1000);
    const ty=1000-60+s*(x-547)+c*(y-1000);
    return [tx*1.05-27.35,ty*.88+207.96];
  }
  for(const point of [[556,435],[542,513],[415,865],[702,813],[550,977]]) assert.ok(onHead(frame,...project(...point)));
  for(const point of [[545,1050],[493,1207],[965,1160],[770,1325],[213,891],[583,200]]) assert.ok(!onHead(frame,...project(...point)));
});

test('11 张整图经缩放、旋转和镜像后只在头部响应',()=>{
  const model=loadModel();
  const heads=[[540,726],[516,689],[537,863],[500,721],[683,764],[443,787],[741,758],[385,768],[830,755],[658,739],[622,752]];
  Object.entries(model.views).forEach(([id,v],i)=>{
    for(const angle of [0,37,-90,207,680]) for(const flip of [true,false]){
      const p=posePlacement(v,{x:13,y:-6,rotation:angle,scale:.87},1600,1000);
      const frame={view:id,placement:p,flip,matrix:identity};
      function projected(x,y) {
        const u=(x-p.ax)*p.scale*(flip?-1:1),w=(y-p.ay)*p.scale;
        return [p.x+u*Math.cos(p.angle)-w*Math.sin(p.angle),p.y+u*Math.sin(p.angle)+w*Math.cos(p.angle)];
      }
      assert.ok(onHead(frame,...projected(...heads[i])),id);
      assert.ok(!onHead(frame,...projected(v.anchor[0],1280)),id);
    }
  });
});

test('只接收主指针左键，透明像素、下半身、单层、重复绑定和销毁均正确处理',()=>{
  const listeners=new Set();
  let alpha=255,canSee=true,count=0;
  const p=new HeadPress();
  const cv={
    width:996,height:802,
    getBoundingClientRect:()=>({left:5,top:10,width:498,height:401}),
    addEventListener:(type,cb)=>{assert.equal(type,'pointerdown');listeners.add(cb)},
    removeEventListener:(type,cb)=>listeners.delete(cb),
    ownerDocument:{createElement:()=>({getContext:()=>({
      clearRect(){},drawImage(){},getImageData:()=>({data:[1,2,3,alpha]})
    })})}
  };
  const read=()=>canSee?{...front,cropX:65,cropY:290}:null;
  p.bind(cv,read,()=>count++);
  p.bind(cv,read,()=>count++);
  const at=(x,y,button=0,isPrimary=true)=>listeners.forEach(cb=>cb({clientX:(x-65)*.5+5,clientY:(y-290)*.5+10,button,isPrimary}));
  at(547,720,2);at(547,720,0,false);at(520,1050);at(31,725);
  alpha=0;at(556,464);alpha=255;
  canSee=false;at(547,720);canSee=true;
  assert.equal(count,0);
  at(547,720);
  assert.equal(count,1);
  assert.ok(p.active);
  p.dispose();at(547,720);
  assert.equal(count,1);
  assert.equal(listeners.size,0);
  assert.equal(p.active,false);
});
