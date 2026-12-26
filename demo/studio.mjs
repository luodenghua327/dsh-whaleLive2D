import { EASES, appendSequence, normalizeSequence, PosePlayer, totalTime, frameTime, drawPose, posePlacement } from '../src/pose-sequence.mjs';

const $ = id => document.getElementById(id);
const art = $('art'), ctx = art.getContext('2d');
const guides = $('guides').getContext('2d');
const W = art.width, H = art.height;
const query = new URLSearchParams(location.search);
const KEY = 'whale.pose.studio.v1';
const icons = {
  undo:'M9 5 4 10l5 5M4 10h10a6 6 0 0 1 0 12h-2',
  redo:'m15 5 5 5-5 5m5-5H10a6 6 0 0 0 0 12h2',
  new:'M14 3H5v18h14V8zM14 3v5h5M12 11v7m-3-3.5h6',
  folder:'M3 7V4h7l3 3h8v12H3zM3 10h18',
  download:'M12 2v13m-5-5 5 5 5-5M4 15v5h16v-5',
  image:'M3 4h18v16H3zM3 16l6-6 6 6 3-3 3 3M16 8h.1',
  movie:'M2 5h20v14H2zM3 10h18M8 5l-3 5m10-5-3 5m9-5-3 5',
  file:'M14 3H5v18h14V8zM14 3v5h5M9 12h6m-6 4h5',
  route:'M6 6h11a3 3 0 1 1 0 6H7a3 3 0 1 0 0 6h11M6 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0m16 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  grid:'M8 3v18M16 3v18M3 8h18M3 16h18',
  reset:'M3 4v6h6M3 10a9 9 0 1 1 .7 6',
  down:'m6 9 6 6 6-6',
  flip:'M12 3v18M8 6v12H2zm8 0v12h6z',
  prev:'M6 5v14M19 5 9 12l10 7z',
  next:'M18 5v14M5 5l10 7-10 7z',
  play:'M7 4v16l13-8z',
  pause:'M6 5h4v14H6zM14 5h4v14h-4z',
  loop:'M4 12V9a3 3 0 0 1 3-3h13m-4-4 4 4-4 4m4 2v3a3 3 0 0 1-3 3H4m4 4-4-4 4-4',
  left:'m14 5-7 7 7 7', right:'m10 5 7 7-7 7',
  copy:'M9 9h12v12H9zM5 15H3V3h12v2',
  trash:'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  plus:'M12 4v16M4 12h16', close:'M6 6l12 12M6 18 18 6',
  expand:'M4 9V4h5m6 0h5v5m0 6v5h-5M9 20H4v-5',
  bolt:'M13 2 4 14h7l-1 8 10-13h-8z'
};

function icon(name) {
  const fill = ['play','pause','bolt'].includes(name) ? 'currentColor' : 'none';
  return `<svg class="glyph" viewBox="0 0 24 24" fill="${fill}" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="${icons[name]}"/></svg>`;
}

for (const el of document.querySelectorAll('[data-icon]')) {
  el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon));
  if (el.title && !el.textContent.trim()) el.setAttribute('aria-label', el.title);
}
for (const btn of document.querySelectorAll('[data-close]')) btn.onclick = () => btn.closest('dialog').close();
const clamp = (v, a, b) => Math.max(a, Math.min(v, b));
const round = v => Math.round(v * 100) / 100;
const pressed = (el, b) => el.setAttribute('aria-pressed', String(b));
const toggle = el => pressed(el, el.getAttribute('aria-pressed') !== 'true');
const time = ms => (ms / 1000).toFixed(2);
let toastTimer;
function toast(text) {
  $('toast').textContent = text;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 3300);
}

let model, showcase, clip, player, preset, active = 0, bg = 'sea', showPath = false, showAxes = false;
let raf = 0, drag = null, recording = false, insertMode = false, previewing = false;
const images = new Map(), thumbs = new Map();
const historyBack = [], historyNext = [];
const frameKeys = ['duration','x','y','scale','rotation','arc'];
const current = () => clip.frames[active];
const entry = () => ({ clip, active, preset });
const norm = raw => normalizeSequence(raw, model);

function loadImage(src) {
  return new Promise((resolve,reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('姿态图片载入失败，请确认素材目录完整。'));
    img.src = src;
  });
}

async function loadArt() {
  // Offline builds inject the model and images at build time. The normal demo
  // imports exactly the same source, with PNGs loaded from the plugin directory.
  const bundle = window.WHALE_POSES;
  showcase = bundle?.showcase ?? await (await fetch('./sequences/showcase.json')).json();
  model = bundle?.model ?? await (await fetch('../runtime/model.json')).json();
  await Promise.all(Object.entries(model.views).map(async ([id, view]) => {
    const img = await loadImage(bundle?.images?.[id] ?? '../assets/' + view.file);
    images.set(id, img);
    const t = document.createElement('canvas');
    t.width = 172; t.height = 208;
    const pen = t.getContext('2d');
    pen.imageSmoothingQuality = 'high';
    pen.drawImage(img, 60, 389, 1092, 1355, 2, 0, 168, 208);
    thumbs.set(id, t.toDataURL());
  }));
}

const sky = document.createElement('canvas');
sky.width = W; sky.height = H;
function makeSea() {
  const g = sky.getContext('2d');
  const skyLight = g.createLinearGradient(0,0,220,H);
  skyLight.addColorStop(0,'#d7edff'); skyLight.addColorStop(.72,'#f1faff'); skyLight.addColorStop(1,'#e6f6ff');
  g.fillStyle = skyLight; g.fillRect(0,0,W,H);
  const glow = g.createRadialGradient(850,370,0,850,370,860);
  glow.addColorStop(0,'#ffffffed'); glow.addColorStop(1,'#ffffff00');
  g.fillStyle = glow; g.fillRect(0,0,W,H);
  for (const [x,y,r] of [[146,278,32],[193,209,13],[1310,632,18],[1427,224,46],[1361,294,16],[245,723,13],[331,588,28],[1170,164,9],[1462,545,9]]) {
    g.beginPath(); g.arc(x,y,r,0,Math.PI*2);
    g.fillStyle = '#ffffff44'; g.fill(); g.strokeStyle = '#ffffffca'; g.lineWidth = 3; g.stroke();
    g.beginPath(); g.arc(x-r*.18,y-r*.24,r*.48,Math.PI*1.15,Math.PI*1.57);
    g.strokeStyle = '#ffffff'; g.lineCap='round'; g.stroke();
  }
  for (const [y,scale,color] of [[812,148,'#bfe5ff66'],[930,-97,'#c0ecff90'],[964,90,'#b9d9ff66']]) {
    g.beginPath(); g.moveTo(0,y); g.bezierCurveTo(510,y+scale,1100,y-scale,W,y-30);
    g.lineTo(W,H); g.lineTo(0,H); g.fillStyle=color; g.fill();
  }
}

function paint(sample, pen = ctx, background = bg) {
  pen.clearRect(0,0,W,H);
  if (background === 'sea') pen.drawImage(sky,0,0);
  else if (background === 'white') { pen.fillStyle='white'; pen.fillRect(0,0,W,H); }
  pen.imageSmoothingEnabled = true;
  pen.imageSmoothingQuality = 'high';
  drawPose(pen, images.get(sample.view), model.views[sample.view], sample, W, H);
}

function paintGuides(sample) {
  const g = guides;
  g.clearRect(0,0,W,H);
  if (showAxes) {
    g.save(); g.beginPath(); g.strokeStyle='#2b59db66'; g.lineWidth=2; g.setLineDash([9,9]);
    g.moveTo(0,H/2); g.lineTo(W,H/2); g.moveTo(W/2,0); g.lineTo(W/2,H);
    g.stroke(); g.restore();
  }
  if (showPath) {
    const point = f => [W*(.5+f.x/100), H*(.5+f.y/100)];
    g.save();
    clip.frames.forEach((frame, i) => {
      const next = clip.frames[i+1] ?? (clip.loop ? clip.frames[0] : null);
      if (!next) return;
      const [x1,y1] = point(frame), [x2,y2] = point(next);
      const jump = frame.teleport || frame.ease === 'step';
      g.strokeStyle = jump ? '#e87825' : '#2d67ed';
      g.setLineDash(jump ? [10,12] : []);
      g.lineWidth = 3; g.beginPath(); g.moveTo(x1,y1);
      g.quadraticCurveTo((x1+x2)/2,(y1+y2)/2-(jump ? 0 : H*frame.arc/50),x2,y2); g.stroke();
      g.setLineDash([]); g.beginPath(); g.arc(x1,y1,6,0,Math.PI*2);
      g.fillStyle='white'; g.fill(); g.stroke();
    });
    const p = posePlacement(model.views[sample.view],sample,W,H);
    g.beginPath(); g.arc(p.x,p.y,11,0,Math.PI*2); g.strokeStyle='white';g.lineWidth=4;g.fillStyle='#315ce5';g.fill();g.stroke();
    g.restore();
  }
}

function storeDraft() {
  try {
    localStorage.setItem(KEY,JSON.stringify(entry()));
    $('status').textContent = '已保存到本机';
  } catch {
    $('status').textContent = '请导出保存';
  }
}
function updateHistory() {
  $('undo').disabled = !historyBack.length;
  $('redo').disabled = !historyNext.length;
}
function pushHistory() {
  historyBack.push(entry());
  if (historyBack.length > 80) historyBack.shift();
  historyNext.length=0;
  updateHistory();
}
function restore(from,to) {
  if (!from.length) return;
  const saved = from.pop();
  to.push(entry());
  loadClip(saved.clip,saved.active,saved.preset);
}

function reflectFrame() {
  const f = current(), label = model.views[f.view].short;
  $('frameTag').textContent = `${active+1} / ${clip.frames.length}`;
  $('poseMini').src=thumbs.get(f.view);
  $('poseMini').style.transform=f.flip?'scaleX(-1)':'';
  $('poseName').textContent = label;
  for (const id of frameKeys) $(id).value=f[id];
  $('rotationBar').value=f.rotation;
  $('scaleBar').value=f.scale;
  $('ease').value=f.ease;
  $('teleport').checked=f.teleport;
  pressed($('mirror'),f.flip);
  const last = !clip.loop && active === clip.frames.length-1;
  $('arc').disabled = last || f.teleport || f.ease==='step';
  $('teleport').disabled = last || f.ease==='step';
  $('ease').disabled = last;
  $('hint').textContent = last ? '单次播放时，最后一帧保持到动作结束。'
    : f.ease==='step' ? '这一帧保持不动，到点同时切换姿态、位置、大小和角度。'
    : f.teleport ? '只在换图时跳到新位置。缩放与旋转仍按所选方式过渡。'
    : '到点换图，位置、大小和角度平滑变化。弧高为正向上抛，为负向下弯。';
  $('earlier').disabled = active===0;
  $('later').disabled = active===clip.frames.length-1;
  $('equalize').disabled = $('remove').disabled = clip.frames.length<2;
  $('add').disabled = $('duplicate').disabled = clip.frames.length>=240;
  $('prev').disabled=$('next').disabled=clip.frames.length===1;
}

function tileAt(i) {
  const f=clip.frames[i], btn=document.createElement('button');
  btn.className='frame';
  btn.draggable=true;
  btn.title=`第 ${i+1} 帧 · ${model.views[f.view].short} · ${f.duration} ms · ${f.scale}× · ${f.rotation}°`;
  btn.innerHTML=`<b>${String(i+1).padStart(2,'0')}</b><img draggable="false" alt=""><small></small><em>${f.duration}ms</em>`;
  if (f.teleport || f.ease==='step') btn.insertAdjacentHTML('beforeend',icon('bolt'));
  const img=btn.querySelector('img');
  img.src=thumbs.get(f.view);
  img.style.transform=`rotate(${f.rotation}deg) scaleX(${f.flip?-1:1})`;
  btn.querySelector('small').textContent=model.views[f.view].short;
  btn.onclick=()=>select(i);
  btn.ondblclick=()=>openPicker(false);
  btn.ondragstart=e=>{
    pause();
    e.dataTransfer.setData('application/x-whale-frame',String(i));
    e.dataTransfer.effectAllowed='move';
  };
  btn.ondragover=e=>{
    if (e.dataTransfer.types.includes('application/x-whale-frame')) {
      e.preventDefault(); btn.dataset.drop='';
    }
  };
  btn.ondragleave=()=>delete btn.dataset.drop;
  btn.ondrop=e=>{
    e.preventDefault(); delete btn.dataset.drop;
    const src=e.dataTransfer.getData('application/x-whale-frame');
    if (src!=='') reorder(Number(src),i);
  };
  return btn;
}

function moveFocus(i, follow=true) {
  const track=$('track');
  track.querySelector('[data-active]')?.removeAttribute('data-active');
  const el=track.children[i];
  el.dataset.active='';
  if (follow) {
    const rect=el.getBoundingClientRect(), bounds=track.getBoundingClientRect();
    if (rect.left<bounds.left || rect.right>bounds.right) track.scrollLeft += rect.left-bounds.left-10;
  }
  active=i;
}

function refreshTimeline() {
  $('seek').max=player.duration;
  const ticks=[];
  let pos=0;
  for (const f of clip.frames) {
    if (pos>0) ticks.push(`<i style="left:${100*pos/player.duration}%"></i>`);
    pos+=f.duration;
  }
  $('marks').innerHTML=ticks.join('');
  pressed($('loop'),clip.loop);
  if (![...$('speed').options].some(o=>Number(o.value)===clip.speed)) {
    $('speed').add(new Option(clip.speed+'×',String(clip.speed)));
  }
  $('speed').value=[...$('speed').options].find(o=>Number(o.value)===clip.speed).value;
  for (const b of $('presets').children) pressed(b,b.dataset.id===preset);
}

function render() {
  const {sample,position,playing,duration}=player.read();
  paint(sample);
  paintGuides(sample);
  if (sample.index!==active) {
    moveFocus(sample.index);
    reflectFrame();
  }
  $('seek').value=Math.round(position);
  $('seek').style.setProperty('--at', (100*position/duration)+'%');
  $('time').textContent=time(position)+' / '+time(duration)+' s';
  const symbol=playing?'pause':'play';
  if ($('play').dataset.icon!==symbol) {
    $('previewPlay').textContent=playing?'暂停':'播放';
    $('play').dataset.icon=symbol;
    $('play').innerHTML=icon(symbol);
  }
  if (playing && !raf) raf=requestAnimationFrame(()=>{raf=0;render();});
}

function pause() {
  if (player.start===null) return;
  player.pause();cancelAnimationFrame(raf);raf=0;render();
}
function togglePlay() {
  if (player.read().playing) pause();
  else {player.play();render();}
}
function select(index) {
  pause();
  const i=clamp(index,0,clip.frames.length-1);
  player.seek(frameTime(clip,i));
  moveFocus(i);reflectFrame();render();
}

function loadClip(raw, index=0, id=null, save=true) {
  const next=norm(raw);
  if (player) pause();
  clip=next;
  preset=id;
  player=new PosePlayer(clip);
  $('clipName').value=clip.name;
  $('track').replaceChildren(...clip.frames.map((_,i)=>tileAt(i)));
  refreshTimeline();
  select(index);
  updateHistory();
  if (save) storeDraft();
}

let lastWheel=0;
function changeFrame(patch, remember=true, persist=true) {
  pause();
  const frames=clip.frames.slice();
  frames[active]={...current(),...patch};
  const next=norm({...clip,frames});
  if (remember) pushHistory();
  clip=next; preset=null;
  player=new PosePlayer(clip);
  player.seek(frameTime(clip,active));
  const track=$('track');
  track.children[active].replaceWith(tileAt(active));
  moveFocus(active,false);refreshTimeline();reflectFrame();render();
  if (persist) storeDraft();
}

function insert(frame) {
  if (clip.frames.length>=240) {toast('每段动作最多 240 帧');return;}
  const frames=clip.frames.slice();
  frames.splice(active+1,0,frame);
  pushHistory();loadClip({...clip,frames},active+1);
}
function reorder(from,to) {
  if (to===from || !clip.frames[from] || !clip.frames[to]) return;
  const frames=clip.frames.slice();
  frames.splice(to,0,...frames.splice(from,1));
  pushHistory(); loadClip({...clip,frames},to);
}
function removeFrame() {
  if (clip.frames.length<2) return;
  const frames=clip.frames.filter((_,i)=>i!==active);
  pushHistory(); loadClip({...clip,frames},Math.min(active,frames.length-1));
}

function setPlayback(patch) {
  const before=player.read();
  pushHistory();
  clip=norm({...clip,...patch});
  player=new PosePlayer(clip);
  player.seek(before.position);
  if (before.playing) player.play();
  refreshTimeline();reflectFrame();render();storeDraft();
}

function openPicker(insert) {
  pause();insertMode=insert;
  $('poseTitle').textContent=insert?'插入新帧':'替换当前姿态';
  $('pickerNote').textContent=insert?'添加在当前帧之后，沿用它的位置、时长和变换。':'仅切换这一帧使用的图片，其余设置保留。';
  for (const b of $('choices').children) pressed(b,b.dataset.view===current().view);
  $('picker').showModal();
}

function appendClip(next) {
  const merged=appendSequence(clip,next,model);
  const last=clip.frames.length-1;
  pushHistory();
  loadClip(merged,last);
  player.play();render();
  toast('已接入「'+next.name+'」');
}

function fillLibrary() {
  for (const [id,data] of Object.entries(model.sequences)) {
    const b=document.createElement('button');
    b.textContent=data.name; b.dataset.id=id;
    b.title=`${data.frames.length} 帧 · ${time(totalTime(data))} 秒 · 点击播放`;
    b.onclick=()=>{
      pushHistory();
      loadClip(data,0,id);
      player.play(); render();
    };
    $('presets').append(b);
    const append=document.createElement('button');
    const strip=document.createElement('span'), info=document.createElement('small');
    strip.className='previewStrip';
    for (const at of [.18,.42,.65]) {
      const frame=data.frames[Math.floor(at*data.frames.length)], img=document.createElement('img');
      img.src=thumbs.get(frame.view);img.alt='';
      img.style.transform='rotate('+frame.rotation+'deg) scaleX('+(frame.flip?-1:1)+')';
      strip.append(img);
    }
    info.textContent=data.frames.length+' 帧 · '+time(totalTime(data))+' 秒';
    append.append(strip,data.name,info);
    append.dataset.id=id;
    append.onclick=()=>{
      $('chainDialog').close();
      try {appendClip(norm(data));} catch(error) {toast(error.message);}
    };
    $('chainChoices').append(append);
  }
  for (const [id,view] of Object.entries(model.views)) {
    const b=document.createElement('button'), img=document.createElement('img');
    img.src=thumbs.get(id); img.alt='';
    b.dataset.view=id; b.title=view.label;
    b.append(img,view.short);
    b.onclick=()=>{
      $('picker').close();
      if (insertMode) insert({...current(),view:id});
      else changeFrame({view:id});
    };
    $('choices').append(b);
  }
  for (const [value,name] of Object.entries(EASES)) $('ease').add(new Option(name,value));
}

function setPreview(enabled) {
  previewing=enabled;
  document.body.classList.toggle('previewing',enabled);
  if (enabled) {
    $('previewPlay').focus({preventScroll:true});
    player.play();
    render();
  } else {
    pause();
    $('preview').focus({preventScroll:true});
    moveFocus(active);
  }
}

function playbackControls() {
  $('preview').onclick=()=>setPreview(true);
  $('previewPlay').onclick=togglePlay;
  $('exitPreview').onclick=()=>setPreview(false);
  $('showcase').textContent='载入六连演示 · '+time(totalTime(showcase))+' 秒';
  $('showcase').onclick=()=>{
    $('chainDialog').close();
    pushHistory();loadClip(showcase);
    player.play();render();
  };
  $('chain').onclick=()=>{pause();$('chainDialog').showModal();};
  $('play').onclick=togglePlay;
  $('next').onclick=()=>select((active+1)%clip.frames.length);
  $('prev').onclick=()=>select((active+clip.frames.length-1)%clip.frames.length);
  $('seek').onpointerdown=pause;
  $('seek').oninput=e=>{const ms=Number(e.target.value);pause();player.seek(ms);render();};
  $('loop').onclick=()=>setPlayback({loop:!clip.loop});
  $('speed').onchange=e=>setPlayback({speed:Number(e.target.value)});
  $('equalize').onclick=()=>{
    pause();
    const duration=current().duration;
    if (clip.frames.some(frame=>frame.duration!==duration)) {
      const frames=clip.frames.map(frame=>({...frame,duration}));
      pushHistory();loadClip({...clip,frames},active);
    }
    toast('全部 '+clip.frames.length+' 帧已统一为 '+duration+' ms');
  };
  $('duplicate').onclick=()=>{pause();insert(current());};
  $('earlier').onclick=()=>reorder(active,active-1);
  $('later').onclick=()=>reorder(active,active+1);
  $('remove').onclick=removeFrame;
  $('add').onclick=()=>openPicker(true);
  $('poseChoice').onclick=()=>openPicker(false);
  $('resetFrame').onclick=()=>changeFrame({x:0,y:0,scale:1,rotation:0,arc:0,flip:false});
  $('undo').onclick=()=>restore(historyBack,historyNext);
  $('redo').onclick=()=>restore(historyNext,historyBack);
  $('newClip').onclick=()=>{
    pushHistory(); loadClip({name:'新动作',frames:[{view:'front',duration:400}],loop:true});
    $('clipName').select();
  };
  $('clipName').onchange=e=>{
    const name=e.target.value.trim();
    if (!name || name===clip.name) {e.target.value=clip.name;return;}
    setPlayback({name});$('clipName').value=clip.name;
  };
  $('mirror').onclick=()=>changeFrame({flip:!current().flip});
  $('ease').onchange=e=>changeFrame({ease:e.target.value});
  $('teleport').onchange=e=>changeFrame({teleport:e.target.checked});
  for (const id of frameKeys) {
    const field=$(id);
    field.onfocus=pause;
    field.onblur=()=>{if (!field.value) field.value=current()[id];};
    field.onchange=()=>{
      const value=field.valueAsNumber;
      if (!Number.isFinite(value)) {reflectFrame();return;}
      const bounded=clamp(id==='duration'?Math.round(value):round(value),+field.min,+field.max);
      if (bounded!==value) toast('已调整到允许范围');
      changeFrame({[id]:bounded});
    };
    field.onkeydown=e=>{if(e.key==='Enter') field.blur();};
  }
  for (const id of ['scale','rotation']) {
    const slider=$(id+'Bar');
    let editing=false;
    slider.onpointerdown=pause;
    slider.oninput=()=>{
      changeFrame({[id]:Number(slider.value)},!editing,false);
      editing=true;
    };
    slider.onchange=()=>{editing=false;storeDraft();};
  }
  $('path').onclick=()=>{showPath=!showPath;toggle($('path'));render();};
  $('axes').onclick=()=>{showAxes=!showAxes;toggle($('axes'));render();};
  for (const b of $('backdrops').children) b.onclick=()=>{
    bg=b.dataset.bg;
    for(const other of $('backdrops').children) pressed(other,other===b);
    render();
  };
  document.addEventListener('keydown',e=>{
    if (e.target.matches('input,select,textarea') || document.querySelector('dialog[open]') || e.altKey) return;
    if (previewing) {
      if(e.key==='Escape') {e.preventDefault();setPreview(false);}
      if(e.code==='Space') {e.preventDefault();togglePlay();}
      return;
    }
    if (e.ctrlKey || e.metaKey) {
      if (e.key.toLowerCase()==='z') {e.preventDefault();$(e.shiftKey?'redo':'undo').click();}
      if (e.key.toLowerCase()==='s') {e.preventDefault();saveJSON();}
      return;
    }
    const map={Space:'play',ArrowLeft:'prev',ArrowRight:'next',Delete:'remove'};
    if (map[e.code]) {e.preventDefault();$(map[e.code]).click();}
  });
}

function stageControls() {
  art.onpointerdown=e=>{
    if (e.button!==0 || !e.isPrimary) return;
    if (previewing) {togglePlay();return;}
    pause();
    drag={id:e.pointerId,sx:e.clientX,sy:e.clientY,x:current().x,y:current().y,changed:false};
    art.classList.add('dragging');
    art.setPointerCapture(e.pointerId);
  };
  art.onpointermove=e=>{
    if (!drag || e.pointerId!==drag.id) return;
    const r=art.getBoundingClientRect();
    const dx=e.clientX-drag.sx, dy=e.clientY-drag.sy;
    if (!drag.changed && Math.hypot(dx,dy)<2) return;
    changeFrame({
      x:round(clamp(drag.x+100*dx/r.width,-150,150)),
      y:round(clamp(drag.y+100*dy/r.height,-150,150))
    },!drag.changed,false);
    drag.changed=true;
  };
  art.onlostpointercapture=()=>{
    if (drag?.changed) storeDraft();
    drag=null;art.classList.remove('dragging');
  };
  art.addEventListener('wheel',e=>{
    if (e.ctrlKey || e.metaKey || recording || previewing) return;
    e.preventDefault(); pause();
    const amount=Math.sign(e.deltaY || e.deltaX);
    const patch=e.shiftKey ? {rotation:clamp(current().rotation+amount*5,-3600,3600)}
      : {scale:round(clamp(current().scale-amount*.05,.05,5))};
    const now=performance.now();
    changeFrame(patch,!lastWheel || now-lastWheel>350);
    lastWheel=now;
  },{passive:false});
}

function download(blob,ext) {
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob);
  a.download=(clip.name.replace(/[\\/:*?"<>|\u0000-\u001F]+/g,'_')||'whale')+'.'+ext;
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}

function saveJSON() {
  $('exports').close();
  download(new Blob([JSON.stringify(clip,null,2)+'\n'],{type:'application/json'}),'json');
}

async function loadFile(file, append=false) {
  if (!file) return;
  try {
    if (file.size>1024*1024) throw new Error('动作文件不能超过 1 MB');
    const data=norm(JSON.parse(await file.text()));
    if (append) return appendClip(data);
    pushHistory();loadClip(data);
    toast(`已导入 ${data.frames.length} 帧`);
  } catch(e) {
    toast(e instanceof SyntaxError?'无法解析 JSON 文件':e.message);
  }
}

function recorderType() {
  if (!window.MediaRecorder || !art.captureStream) return null;
  return ['video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm','video/mp4'].find(
    type=>MediaRecorder.isTypeSupported(type));
}

function recordOne() {
  $('exports').close();
  const type=recorderType();
  if (!type) return;
  pause();
  const initial=player.read().position;
  const stream=art.captureStream(30);
  const chunks=[];
  let recorder;
  try {
    recorder=new MediaRecorder(stream,{mimeType:type,videoBitsPerSecond:6500000});
  } catch {
    stream.getTracks().forEach(track=>track.stop());
    toast('无法创建录制器，请换一个支持录制的浏览器。');
    return;
  }
  recording=true;
  $('progress').value=0;
  $('record').showModal();
  let startTime=null, ticket, cancelled=false, done=false;
  function finish(cancel=false) {
    if (done) return;
    done=true; cancelled=cancel;
    cancelAnimationFrame(ticket);
    if (recorder.state!=='inactive') recorder.stop();
  }
  function abort(){finish(true);}
  function hidden(){if (document.hidden) abort();}
  $('cancelRecord').onclick=abort;
  $('record').oncancel=e=>{e.preventDefault();abort();};
  document.addEventListener('visibilitychange',hidden);
  recorder.ondataavailable=e=>{if(e.data.size) chunks.push(e.data);};
  recorder.onerror=abort;
  recorder.onstop=()=>{
    document.removeEventListener('visibilitychange',hidden);
    stream.getTracks().forEach(track=>track.stop());
    $('record').close();
    recording=false;
    if (!cancelled && chunks.length) download(new Blob(chunks,{type}),type.includes('mp4')?'mp4':'webm');
    else toast('录制已取消，原动作保留');
    player.seek(initial);render();
  };
  function step(now) {
    if (done) return;
    startTime ??= now;
    const position=Math.min((now-startTime)*clip.speed,player.duration);
    player.seek(position);
    paint(player.read().sample,ctx,bg==='clear'?'white':bg);
    $('progress').value=position/player.duration;
    if (position>=player.duration) finish();
    else ticket=requestAnimationFrame(step);
  }
  try {
    player.seek(0);
    paint(player.read().sample,ctx,bg==='clear'?'white':bg);
    recorder.start();
    ticket=requestAnimationFrame(step);
  } catch {
    cancelled=true;recorder.onstop();
  }
}

function fileControls() {
  $('appendJSON').onclick=()=>$('appendFile').click();
  $('appendFile').onchange=async e=>{
    if (!e.target.files[0]) return;
    $('chainDialog').close();
    await loadFile(e.target.files[0],true);
    e.target.value='';
  };
  $('loadClip').onclick=()=>$('inputFile').click();
  $('inputFile').onchange=async e=>{await loadFile(e.target.files[0]);e.target.value='';};
  $('export').onclick=()=>{
    pause();
    const type=recorderType();
    $('saveVideo').disabled=!type;
    $('videoType').textContent=type?.includes('mp4')?'MP4':'WebM';
    $('videoHint').textContent=type?(bg==='clear'?'视频使用白底，透明画面请保存 PNG':'按当前速度录制一遍，前台播放'):'当前浏览器不支持录制';
    $('exports').showModal();
  };
  $('saveJSON').onclick=saveJSON;
  $('savePNG').onclick=()=>{
    $('exports').close();
    art.toBlob(blob=>{if(blob) download(blob,'png');else toast('画面保存失败');});
  };
  $('saveVideo').onclick=recordOne;
}

async function init() {
  await loadArt();makeSea();fillLibrary();playbackControls();stageControls();fileControls();
  const requested=query.get('preset');
  let saved;
  if (!requested) {
    try {
      const draft=JSON.parse(localStorage.getItem(KEY));
      if (draft?.clip) saved={clip:norm(draft.clip),preset:draft.preset,active:draft.active};
    } catch { /* 无可用草稿时打开默认预设。 */ }
  }
  const id=Object.hasOwn(model.sequences,requested)?requested:'hop';
  if (saved) {
    const index=Number.isInteger(saved.active)?saved.active:0;
    loadClip(saved.clip,index,saved.preset,false);
    $('status').textContent='已恢复草稿';
  } else {
    loadClip(model.sequences[id],0,id,false);
    $('status').textContent='11 张姿态已就绪';
    if (query.get('play')==='1') togglePlay();
  }
  $('loading').hidden=true;
  document.body.dataset.ready='true';
}
init().catch(err=>{
  console.error(err);
  $('loading').textContent=location.protocol==='file:'?
    '请打开随包的「姿态动画室.html」，或从本机演示页进入。':err.message;
});
