import { WhalePuppet } from '../runtime/whale-puppet.mjs';
import { IDLE_PERIOD } from '../runtime/idle-pose.mjs';

const $ = id => document.getElementById(id);
const puppet = new WhalePuppet(Object.assign(document.createElement('canvas'),{width:1152,height:2048}),'../');
const crops = {
  whole: [36, 268, 1116, 1554],
  face: [65, 290, 996, 802],
  hands: [231, 856, 635, 527]
};
const checks = {
  bangs: { ids:['Fringe','Fringe_Shadow','Ahoge','Ribbon_L','Ribbon_R'], text:'露出额头和发际下的肤色。眼眶与睫毛仍随表情切换。' },
  skin: { ids:['Fringe','Fringe_Shadow','Ahoge','Ribbon_L','Ribbon_R','Features','Accents'], text:'检查眼眶、眼珠和刘海下面的肤色。保留鼻尖与面颊线。' },
  sleeves: { ids:['Hand_L','Hand_R','Sleeve_L','Sleeve_R'], text:'双袖下方补齐了肩带、领口和衣身。' },
  palms: { ids:['Hand_L','Hand_R'], text:'左右袖口和胸前领结各自完整，手掌没有带走领结。' },
  apron: { ids:['Apron'], text:'裙面在围裙后方连续延伸，补上了腰线与裙褶。' },
  back: { ids:['Face','Features','Accents','Fringe','Fringe_Shadow','Ahoge','Ribbon_L','Ribbon_R','Fin_L','Fin_R','Lock_L','Lock_R'], text:'后发不带五官。长发延伸到肩袖与裙子后面。' }
};
const partNames = {
  Hair_Back:'后发', Hair_Side_L:'左侧长发', Hair_Side_R:'右侧长发',
  Lock_L:'左鬓发', Lock_R:'右鬓发', Fringe:'刘海', Fringe_Shadow:'刘海投影',
  Ahoge:'呆毛', Fin_L:'左鳍', Fin_R:'右鳍', Ribbon_L:'左发带', Ribbon_R:'右发带',
  Face:'脸底', Bow:'领结与宝石', Hand_L:'左手', Hand_R:'右手', Sleeve_L:'左袖', Sleeve_R:'右袖',
  Bodice:'上衣与背带', Apron:'围裙与腰结', Skirt:'裙摆', Legs:'双腿', Tail:'尾巴'
};
const selected=new Set();
const displayedFrames=new Map();
const labels = {mesh:'局部形变',canvas:'兼容模式',classic:'旧版分层'};
let ctl, mode='new', zone='whole', background='sea';
let playing=true, position=.36, speed=1, lastClock=0;
let motionStart=0, changed=true, frameId=0;
const pressed = (query,test) => document.querySelectorAll(query).forEach(b=>b.setAttribute('aria-pressed',String(test(b))));
const listen = (id,ev,fn) => $(id).addEventListener(ev,fn);
function dirty() { changed=true; }

function soloCrop(l) {
  const [x,y]=l.at, [w,h]=l.size;
  const pad=Math.max(92,.16*Math.max(w,h));
  return [x-pad,y-pad,w+pad*2,h+pad*2].map(Math.round);
}

function blit(target,box) {
  const [x,y,w,h]=box;
  displayedFrames.set(target,{...puppet.headFrame,cropX:x,cropY:y});
  if(target.width!==w || target.height!==h){target.width=w;target.height=h}
  const ctx=target.getContext('2d');
  ctx.clearRect(0,0,w,h);
  ctx.drawImage(puppet.canvas,-x,-y);
}

function draw() {
  const layer=puppet.model.idleLayers.find(l=>l.id===$('solo').value);
  const box=layer ? soloCrop(layer) : crops[zone];
  puppet.manualTime=position;
  if(mode!=='new') {
    puppet.classic=true;
    puppet.draw();
    blit($('oldFrame'),box);
  }
  if(mode!=='old') {
    puppet.classic=false;
    puppet.draw();
    blit($('newFrame'),box);
  }
  const engine=labels[puppet.lastDrawn.renderer];
  if($('engine').textContent!==engine) $('engine').textContent=engine;
  const current=ctl.state.motion?.name;
  for(const b of document.querySelectorAll('[data-motion]')) b.classList.toggle('active',b.dataset.motion===current);
  const t=position%IDLE_PERIOD;
  $('seek').value=t;
  $('time').textContent=t.toFixed(2).padStart(5,'0');
}

function tick(clock) {
  if(playing && lastClock) position+=Math.min(.12, (clock-lastClock)/1000)*speed;
  lastClock=clock;
  if(playing || changed || puppet.press.active) { draw(); changed=false; }
  frameId=requestAnimationFrame(tick);
}

function play(value) {
  playing=value;
  lastClock=0;
  $('toggle').setAttribute('aria-label',playing?'暂停':'播放');
  $('icon').setAttribute('d',playing?'M8 6v12M16 6v12':'M8 5L19 12L8 19Z');
  $('icon').style.fill=playing?'none':'currentColor';
  dirty();
}

function showLayers() {
  const id=$('solo').value;
  const hidden=new Set();
  if(id) {
    for(const l of puppet.model.idleLayers) if(l.id!==id) hidden.add(l.id);
  } else {
    for(const key of selected) for(const part of checks[key].ids) hidden.add(part);
  }
  if(puppet.rig) puppet.rig.hidden=hidden;
  pressed('[data-hide]',b=>selected.has(b.dataset.hide));
  const l=puppet.model.idleLayers.find(l=>l.id===id);
  $('partInfo').textContent=l ? (partNames[id]+' · '+l.size.join(' × ')+' px，原点 ('+l.at.join(', ')+')。保存可获取原始透明图层。') :
    [...selected].map(k=>checks[k].text).join('') || '补画部分依据原图轮廓和配色推绘。';
  $('checkHint').textContent=mode==='compare' ? '只移开右侧新版的遮挡物。' : '点选遮挡物，查看它下面的补画。';
  $('save').lastChild.textContent=l?'保存原图层':'保存透明图';
  dirty();
}

function restore() {
  selected.clear();
  $('solo').value='';
  showLayers();
}

function setMode(next) {
  mode=next;
  $('surface').dataset.mode=mode;
  if(mode!=='new') $('solo').value='';
  for(const input of document.querySelectorAll('.local input')) input.disabled=mode==='old';
  $('amplitude').classList.toggle('off',mode==='old');
  if(mode==='old') selected.clear();
  pressed('[data-mode]:is(button)',b=>b.dataset.mode===mode);
  showLayers();
}

function setZone(next) {
  if($('solo').value) restore();
  zone=next;
  pressed('[data-zone]',b=>b.dataset.zone===zone);
  dirty();
}
function setBackground(bg) {
  background=bg;
  $('surface').dataset.bg=bg;
  pressed('button[data-bg]',b=>b.dataset.bg===bg);
}

function saveArt() {
  draw();
  const a=document.createElement('a');
  const id=$('solo').value;
  if(id) {
    const file=puppet.model.idleLayers.find(l=>l.id===id).file;
    a.download=file.split('/').pop();
    a.href=puppet.images.get(file).src;
  } else {
    const src=mode==='old'?$('oldFrame'):$('newFrame');
    let out=src;
    if(mode==='compare') {
      out=document.createElement('canvas');
      out.width=src.width*2;
      out.height=src.height;
      const ctx=out.getContext('2d');
      ctx.drawImage($('oldFrame'),0,0);
      ctx.drawImage(src,src.width,0);
    }
    a.href=out.toDataURL();
    a.download='鲸鱼娘-'+(mode==='compare'?'待机对比':mode==='old'?'旧版待机':'待机')+'-'+$('time').textContent+'s.png';
  }
  a.click();
}

function bind() {
  for (const target of [$('newFrame'),$('oldFrame')]) {
    puppet.press.bind(target,()=>{
      if ($('solo').value || (target===$('newFrame') && selected.has('back'))) return null;
      return displayedFrames.get(target);
    },dirty);
  }
  for(const e of ctl.listExpressions()) $('expr').add(new Option(e.label,e.id));
  for(const [id,label] of Object.entries(partNames)) $('solo').add(new Option(label,id));
  for(const b of document.querySelectorAll('button[data-mode]')) b.onclick=()=>setMode(b.dataset.mode);
  for(const b of document.querySelectorAll('button[data-bg]')) b.onclick=()=>setBackground(b.dataset.bg);
  for(const b of document.querySelectorAll('[data-zone]')) b.onclick=()=>setZone(b.dataset.zone);
  for(const b of document.querySelectorAll('[data-motion]')) b.onclick=()=>{
    motionStart=position;
    ctl.playMotion(b.dataset.motion);
    play(true);
  };
  for(const b of document.querySelectorAll('[data-hide]')) b.onclick=()=>{
    if(mode==='old') setMode('new');
    $('solo').value='';
    const k=b.dataset.hide;
    if(selected.has(k)) selected.delete(k);
    else {
      for(const group of [['bangs','skin','back'],['palms','sleeves']]) {
        if(group.includes(k)) for(const key of group) selected.delete(key);
      }
      selected.add(k);
    }
    showLayers();
  };
  listen('solo','change',()=>{
    selected.clear();
    if($('solo').value) setMode('new');
    showLayers();
  });
  listen('restore','click',restore);
  listen('save','click',saveArt);
  listen('toggle','click',()=>play(!playing));
  listen('rate','change',()=>{speed=Number($('rate').value)});
  listen('seek','input',()=>{
    play(false);
    const next=Math.min(Number($('seek').value), IDLE_PERIOD-.001);
    position=Math.floor(position/IDLE_PERIOD)*IDLE_PERIOD+next;
    if(position<motionStart) ctl.playMotion('idle');
  });
  listen('expr','change',()=>ctl.setExpression($('expr').value));
  listen('look','input',()=>ctl.lookAt(Number($('look').value)/100,0));
  listen('center','click',()=>{$('look').value=0;ctl.lookAt()});
  listen('talk','change',()=>ctl.setTalking($('talk').checked));
  listen('blink','change',()=>ctl.setAutoBlink($('blink').checked));
  const local=[...document.querySelectorAll('.local input')];
  for(const input of local) input.oninput=()=>{
    input.nextElementSibling.textContent=input.value+'%';
    ctl.setParams({[input.id]:Number(input.value)/100});
  };
  listen('depth','input',()=>{
    $('depthVal').textContent=$('depth').value+'%';
    const value=Number($('depth').value);
    ctl.setParams({breath:value/100});
    ctl.setIdle(value>0);
  });
  listen('reset','click',()=>{
    puppet.press.reset();
    ctl.reset();
    for(const input of local){input.value=100;input.nextElementSibling.textContent='100%'}
    $('depth').value=100;
    $('depthVal').textContent='100%';
    $('look').value=0;
    $('expr').value='neutral';
    $('blink').checked=true;
    $('talk').checked=false;
    $('rate').value=1;
    speed=1;
    position=.36;
    motionStart=0;
    restore();setMode('new');setZone('whole');setBackground('sea');play(true);
  });
  document.addEventListener('keydown',e=>{
    if(e.code==='Space' && !e.repeat && !e.target.matches('button,select,input')) {
      e.preventDefault(); play(!playing);
    }
  });
  document.addEventListener('visibilitychange',()=>{lastClock=0});
  window.addEventListener('pagehide',e=>{
    if(!e.persisted) { cancelAnimationFrame(frameId);puppet.dispose(); }
  });
  ctl.onChange(dirty);
}

try {
  await puppet.load(window.WHALE_IDLE);
  if(!puppet.rig) throw new Error('待机补画文件不完整，请重新解压插件。');
  ctl=puppet.controller;
  ctl.now=()=>position;
  bind();
  setBackground(background);
  showLayers();
  draw();
  $('load').hidden=true;
  document.body.dataset.ready='true';
  frameId=requestAnimationFrame(tick);
} catch(err) {
  $('load').textContent='预览加载失败。'+err.message;
  console.error(err);
}
