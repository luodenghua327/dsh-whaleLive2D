import test from 'node:test';
import assert from 'node:assert/strict';
import { createAssistantBubbles } from '../src/assistant-bubbles.mjs';
import { THOUGHT_WORDS, bubblePlacement, BUBBLE_SIZE } from '../runtime/speech-bubble.mjs';

function bubbles(now) {
  const listeners = new Map(), pending = new Set(), packets = [];
  const ctx = {
    on(name, fn, options) {
      assert.equal(options.global, true);
      listeners.set(name, fn);
      return () => listeners.delete(name);
    }
  };
  const channel = createAssistantBubbles(ctx, {
    schedule: fn => { pending.add(fn); return fn; }, cancel: fn => pending.delete(fn), now,
  });
  const connect = () => channel.connect(p => packets.push(p));
  const flush = () => { for (const fn of pending) { pending.delete(fn); fn(); } };
  const agent = { session: { header: {} } };
  let revision = 0;
  const emit = (event, data = {}) => listeners.get('agent/' + event)?.({ agent, ...data });
  const frame = (type, values = {}, who = agent) => emit('assistant-stream', {
    agent: who, frame: { type, attemptId: 'a', revision: ++revision, ...values },
  });
  const chunk = (text, index = 0) => frame('chunk',{ chunk:{ type:'text-delta',index,text } });
  connect();
  return { channel, packets, emit, frame, chunk, flush, listeners, pending, connect };
}

test('气泡仅消费可见增量，合并密集更新，块结束替换并清空定时队列', () => {
  const { packets, emit, frame, chunk, flush, pending } = bubbles();
  emit('status', { status:'running' });
  frame('start');
  assert.deepEqual(packets,[{mode:'thinking'}]);
  chunk('海'); chunk('风'); chunk('吹');
  assert.equal(pending.size,1);
  flush();
  assert.deepEqual(packets.at(-1),{ mode:'reply', text:'海风吹', done:false });
  frame('chunk',{chunk:{type:'block-end',index:0,block:{type:'text',text:'海风吹过。'}}});
  chunk('出发！',1);
  frame('end',{outcome:{kind:'committed'}});
  flush();
  emit('status',{status:'idle'});
  assert.deepEqual(packets.at(-1),{mode:'reply',text:'海风吹过。\n出发！',done:true});
  assert.equal(packets.length,3);
  assert.equal(pending.size,0);
});

test('不读取推理、工具、子任务、关闭后的内容或失效尝试，不把它们送给桌宠', () => {
  const { packets, emit, frame, flush, channel, connect, listeners } = bubbles();
  let reads=0;
  const trap={ get text(){reads++;return 'unreachable';}, get argumentsDelta(){reads++;} };
  const hidden=type=>Object.assign(Object.create(trap),{type,index:0});
  for (const a of [{options:{subagentDepth:1}},{session:{header:{delegationDepth:2}}},{session:{header:{origin:'subagent'}}}]) {
    frame('start',{},a);
    frame('chunk',{chunk:hidden('text-delta')},a);
  }
  assert.equal(packets.length,0);
  frame('start');
  for(const type of ['reasoning-delta','tool-call-delta','usage','unknown']) frame('chunk',{chunk:hidden(type)});
  for(const type of ['reasoning','tool-call']) frame('chunk',{chunk:{type:'block-end',index:0,block:hidden(type)}});
  frame('chunk',{attemptId:'older',chunk:hidden('text-delta')});
  frame('chunk',{revision:1,chunk:hidden('text-delta')});
  frame('end',{outcome:{kind:'abandoned'}});
  channel.connect();
  frame('start');
  frame('chunk',{chunk:hidden('text-delta')});
  connect();
  frame('start'); emit('error'); frame('chunk',{chunk:hidden('text-delta')});
  flush();
  assert.equal(reads,0);
  assert.deepEqual(packets.map(p=>p.mode),['thinking','clear','thinking','clear']);
  channel.dispose();
  assert.equal(listeners.size,0);
  assert.ok(THOUGHT_WORDS.length >= 5 && THOUGHT_WORDS.every(w=>/^[\u4e00-\u9fff]{2,5}$/.test(w)));
});

test('并行会话只由新尝试接管，旧回复不串行，重试和卸载清掉未发送正文', () => {
  const { packets, emit, frame, chunk, flush, channel, pending } = bubbles();
  const other={session:{header:{}}};
  frame('start'); chunk('旧内容');
  frame('start',{},other);
  chunk('旧增量');
  frame('chunk',{chunk:{type:'text-delta',index:0,text:'新窗口'}},other);
  emit('status',{status:'idle'}); flush();
  assert.equal(packets.at(-1).text,'新窗口');
  emit('disposed',{agent:other});
  assert.equal(packets.at(-1).mode,'clear');
  frame('start'); chunk('旧内容');
  frame('start',{attemptId:'b'});
  frame('chunk',{attemptId:'b',chunk:{type:'text-delta',index:0,text:'海'.repeat(500)+'岸'}});
  flush();
  assert.equal(packets.at(-1).text.length,384);
  assert.ok(packets.at(-1).text.endsWith('岸'));
  assert.ok(!JSON.stringify(packets).includes('旧'));
  frame('chunk',{attemptId:'b',chunk:{type:'text-delta',index:0,text:'取消'}});
  channel.dispose();
  assert.equal(pending.size,0);
  flush();
  assert.equal(packets.at(-1).mode,'clear');
});

test('重试或执行工具时持续显示关键词，清除旧的未完成文本，结束时只保留本次回复', () => {
  const { packets, frame, chunk, flush, emit } = bubbles();
  const commit=eventType=>frame('end',{outcome:{kind:'committed',eventType}});
  frame('start'); chunk('还没完成'); flush(); commit('assistant/attempt');
  assert.deepEqual(packets.at(-1),{mode:'thinking'});
  frame('start');
  chunk('让我看看'); flush();
  frame('chunk',{chunk:{type:'block-end',index:1,block:{type:'tool-call'}}});
  commit('assistant/message');
  assert.deepEqual(packets.at(-1),{mode:'thinking'});
  frame('start');chunk('看见灯塔啦'); commit('assistant/message'); flush();
  assert.deepEqual(packets.at(-1),{mode:'reply',text:'看见灯塔啦',done:true});
  frame('start'); commit('assistant/attempt'); emit('status',{status:'idle'});
  assert.deepEqual(packets.at(-1),{mode:'clear'});
});

test('推理接在待刷新文字后面时只显示关键词，长推理只用无正文事件续期', () => {
  let ms = 0;
  const { packets, frame, chunk, flush } = bubbles(() => ms);
  frame('start');
  chunk('先看看');
  for (ms = 500; ms <= 120000; ms += 500) {
    frame('chunk',{chunk:{type:'reasoning-delta',get text(){ assert.fail('read reasoning'); }}});
    flush();
  }
  assert.deepEqual(packets,Array.from({length:5},()=>({mode:'thinking'})));
  chunk('好了',2);
  flush();
  assert.deepEqual(packets.at(-1),{mode:'reply',text:'先看看\n好了',done:false});
});

test('气泡优先在头顶，贴边翻向另一侧，负坐标显示器不越工作区', () => {
  const a = { x:-1920, y:-100, width:1920, height:1080 };
  for(const x of [-1920,-1200,-320]) for(const y of [-100,0,330,720]) {
    const h = { left:x, right:x+300, top:y, bottom:y+220 };
    const p = bubblePlacement(h,a);
    assert.ok(p.x>=a.x && p.y>=a.y && p.x+BUBBLE_SIZE.width<=0 && p.y+BUBBLE_SIZE.height<=980);
    assert.ok(p.y+BUBBLE_SIZE.height<=h.top || p.x>=h.right || p.x+BUBBLE_SIZE.width<=h.left);
    assert.equal(p.onLeft,x!==-1920);
  }
});

test('贴近左上角时气泡横向避开脸，窄窗口优先放到头部下方', () => {
  const area = { x:0, y:0, width:1000, height:700 };
  for(let x=0;x<=700;x+=5) {
    const head = { left:x, top:0, right:x+300, bottom:240 };
    const p=bubblePlacement(head,area);
    assert.ok(p.beside);
    assert.ok(p.onLeft ? p.x+BUBBLE_SIZE.width<=head.left : p.x>=head.right);
  }
  const head = { left:36, top:2, right:345, bottom:235 };
  const p=bubblePlacement(head,{...area,width:380});
  assert.ok(p.below && !p.beside && p.y>=head.bottom);
});
