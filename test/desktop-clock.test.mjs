import test from 'node:test';
import assert from 'node:assert/strict';
import { loadModel } from '../src/index.mjs';
import { WhaleController } from '../src/controller.mjs';
import { idleBlink } from '../runtime/idle-pose.mjs';
import { createFrameClock, desktopRate } from '../desktop/frame-clock.mjs';

const model = loadModel();

// 真实控制器，确定性的刷新时钟。模拟高刷新率，不依赖本机垂直同步。
function setup(hz=120) {
  let time=0, serial=0;
  const queue=new Map(), samples=[];
  const add=(at,fn)=>{ queue.set(++serial,{at,fn}); return serial; };
  const clock={
    performance: { now:()=>time },
    requestAnimationFrame:fn=>add((Math.floor(time*hz/1000+1e-8)+1)*1000/hz,fn),
    cancelAnimationFrame:id=>queue.delete(id),
    setTimeout:(fn,delay)=>add(time+delay,fn),
    clearTimeout:id=>queue.delete(id),
  };
  const ctl=new WhaleController(model,{now:()=>time/1000});
  const puppet={
    controller:ctl, press:{active:false}, grip:{state:null}, gripFrame:null,
    draw() {
      const state=ctl.getState();
      this.lastDrawn={t:time/1000,auto:idleBlink(time/1000),manual:state.blinkElapsed,
        pose:state.sequence?.sample,expression:state.expression};
    },
  };
  const timer=createFrameClock(puppet,()=>samples.push(puppet.lastDrawn),clock);
  return { ctl,puppet,timer,samples,
    pending:()=>queue.size,
    run(ms,suspend=false) {
      const end=time+ms;
      if (suspend) time=end;
      while (queue.size) {
        assert.equal(queue.size,1,'不能同时挂起多个绘制回调');
        const [[id,entry]]=queue;
        if (entry.at>end+1e-7) break;
        queue.delete(id);
        time=Math.max(entry.at,time);
        entry.fn(time);
      }
      time=end;
    },
  };
}

test('60、120、144 和 300 Hz 屏幕分别保持 30 帧呼吸、60 帧动作，连续唤醒不会突破上限', () => {
  for (const hz of [60,120,144,300]) {
    const a=setup(hz);
    a.timer.start();
    a.timer.start();
    a.run(3000);
    assert.ok(Math.abs(a.samples.length-90)<=1,hz+' Hz 待机 '+a.samples.length);
    a.ctl.playSequence({preset:'hop',loop:true});
    const n=a.samples.length;
    for(let i=0;i<2000;i++){ a.timer.wake(); a.run(1); }
    assert.ok(Math.abs(a.samples.length-n-120)<=1,hz+' Hz 动作 '+(a.samples.length-n));
    a.timer.stop();
    assert.equal(a.pending(),0);
  }
});

test('全屏暂时隐藏后，即使对话、呼吸或表情变化也停绘，重新吸附立即恢复最新状态', () => {
  const a=setup();
  a.timer.start();
  a.run(200);
  const before=a.samples.length;
  a.puppet.dockPose={phase:'hidden'};
  a.ctl.setExpression('happy');
  a.ctl.setTalking(true);
  a.timer.wake();
  a.run(3000);
  assert.equal(desktopRate(a.puppet),0);
  assert.equal(a.samples.length,before);
  assert.equal(a.pending(),0);
  a.puppet.dockPose={phase:'perch'};
  a.timer.wake();
  a.run(100);
  assert.equal(a.samples.at(-1).expression,'happy');
  assert.ok(a.samples.length>before);
  a.timer.stop();
});

test('静止与暂停会停绘，表情、目光和暂停时定位均可唤醒，停止后不再响应', () => {
  const a=setup();
  a.ctl.setIdle(false);
  a.ctl.setAutoBlink(false);
  a.timer.start();
  a.run(2000);
  assert.equal(a.samples.length,1);
  assert.equal(a.pending(),0);
  a.ctl.setExpression('happy');
  a.ctl.lookAt(1,-1);
  a.run(80);
  assert.equal(a.samples.length,2);
  assert.equal(a.samples.at(-1).expression,'happy');
  a.ctl.playSequence({preset:'pirouette',loop:false});
  a.run(240);
  a.ctl.pauseSequence();
  a.run(100);
  assert.equal(a.pending(),0);
  const first=a.samples.at(-1).pose;
  a.ctl.seekSequence(840);
  a.run(100);
  assert.notDeepEqual(a.samples.at(-1).pose,first);
  assert.equal(a.pending(),0);
  a.ctl.resumeSequence();
  a.run(10000);
  assert.equal(a.samples.at(-1).pose.index,a.ctl.sequence.clip.frames.length-1);
  assert.equal(a.pending(),0);
  a.timer.stop();
  a.ctl.reset();
  a.timer.wake();
  assert.equal(a.pending(),0);
});

test('自动眨眼在一个完整周期只唤醒五次，手动眨眼在静止时也能完全睁开', () => {
  const a=setup();
  a.ctl.setParams({breath:0,eyeOpen:.75});
  a.timer.start();
  a.run(17990);
  let groups=0;
  for (const [i,frame] of a.samples.entries()) {
    if (frame.auto>0 && !a.samples[i-1]?.auto) groups++;
  }
  assert.equal(groups,5);
  assert.ok(a.samples.length<55);
  assert.equal(a.samples.at(-1).auto,0);
  a.ctl.setAutoBlink(false);
  a.ctl.blink();
  a.run(500);
  assert.ok(a.samples.some(x=>x.manual!=null && x.manual>.05));
  assert.equal(a.samples.at(-1).manual,null);
  assert.equal(a.pending(),0);
  a.ctl.setAutoBlink(true);
  a.ctl.setExpression('wink');
  a.run(500);
  assert.equal(a.pending(),0);
});

test('停住时按压、呆毛轻触、抓取、落地和口型使用各自的更新频率', () => {
  const {puppet:p,ctl}=setup();
  ctl.setIdle(false);
  ctl.setAutoBlink(false);
  p.grip.state={held:true,dragged:false};
  assert.equal(desktopRate(p),0);
  p.grip.state.dragged=true;
  assert.equal(desktopRate(p),60);
  p.grip.state={held:false,dragged:false};
  assert.equal(desktopRate(p),60);
  p.grip.state=null;
  p.gripFrame={};
  assert.equal(desktopRate(p),60);
  p.gripFrame=null;
  p.press.active=true;
  assert.equal(desktopRate(p),60);
  p.press.active=false;
  ctl.setTalking(true);
  assert.equal(desktopRate(p),30);
  ctl.setMouth('closed');
  assert.equal(desktopRate(p),0);
  ctl.setView('turn_back');
  ctl.setAutoBlink(true);
  assert.equal(desktopRate(p),0);
  ctl.playMotion('jump');
  assert.equal(desktopRate(p),60);
});

test('长时间挂起后直接跳到当前时间，不补画丢帧，停机时清理两种回调', () => {
  const a=setup();
  a.timer.start();
  a.run(100);
  const n=a.samples.length;
  a.run(20000,true);
  a.run(80);
  assert.ok(a.samples.length-n<=4);
  assert.ok(a.samples.at(-1).t>=20.14);
  a.timer.stop();
  assert.equal(a.pending(),0);
  a.timer.start();
  a.run(9);
  a.timer.stop();
  assert.equal(a.pending(),0);
  a.timer.start();
  a.timer.stop();
  assert.equal(a.pending(),0);
});
