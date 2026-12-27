// 气泡没有远程依赖。桌面接收私有消息，演示页只使用自己生成的示例。
export const BUBBLE_SIZE = { width: 286, height: 174 };
export const THOUGHT_WORDS = ['想一想', '理清思路', '找线索', '核对中', '仔细想想', '梳理中', '琢磨一下', '再看看'];

export function bubblePlacement(head, area, size = BUBBLE_SIZE) {
  const { width, height } = size;
  const cx = (head.left + head.right) / 2;
  const roomLeft = cx - area.x, roomRight = area.x + area.width - cx;
  const up = head.top - area.y, down = area.y + area.height - head.bottom;
  const leftSpace = head.left - area.x, rightSpace = area.x + area.width - head.right;
  const beside = up < height && Math.max(leftSpace, rightSpace) >= width;
  // 上方不足时按脸的边缘而非中心选边，否则靠近左上角会把气泡夹到脸上。
  const onLeft = beside ? leftSpace >= width : roomLeft >= width * .94 || roomLeft >= roomRight;
  const below = !beside && up < height && down > up;
  const x = beside ? (onLeft ? head.left - width : head.right)
    : cx - width * (onLeft ? .92 : .08);
  const y = beside ? head.top - height * .22 : below ? head.bottom : head.top - height;
  const fit = (v, o, space) => Math.round(Math.max(o, Math.min(v, o + space)));
  return { x: fit(x, area.x, area.width - width), y: fit(y, area.y, area.height - height), onLeft, below, beside };
}

// 网页窗口有时只差几个像素就能放到头顶。小幅缩放可避免气泡突然跑到裙摆上。
export function placePreviewBubble(host, bubble, head, area) {
  let scale = Math.min(1, area.width/410, area.height/530);
  const side = Math.max(head.left-area.x, area.x+area.width-head.right);
  if (side < BUBBLE_SIZE.width*scale) {
    const overhead = (head.top-area.y)/BUBBLE_SIZE.height;
    if (overhead >= scale*.8) scale = Math.min(scale, overhead);
  }
  const pos = bubblePlacement(head, area, { width:BUBBLE_SIZE.width*scale, height:BUBBLE_SIZE.height*scale });
  host.style.transform = `translate(${pos.x-area.x}px,${pos.y-area.y}px) scale(${scale})`;
  bubble.position(pos);
}

export function createSpeechBubble(host) {
  const node = host.attachShadow({ mode: 'open' });
  node.innerHTML = `
    <style>
      :host { display:block; pointer-events:none; user-select:none; width:286px; height:174px; }
      .cloud { position:absolute; inset:0; --ink:#31467d; color:var(--ink);
        font-family:"Microsoft YaHei UI","PingFang SC",system-ui,sans-serif;
        filter:drop-shadow(0 3px 2px #12285821); transition:opacity .2s, transform .2s;
        transform-origin:70% 90%; }
      .cloud.off { opacity:0; transform:scale(.94) translateY(3px); }
      .oval, i { position:absolute; box-sizing:border-box; background:#fff;
        border-radius:50%; border:4px solid var(--ink); }
      .oval { inset:5px 5px 41px; display:grid; place-items:center;
        transition:inset .2s cubic-bezier(.2,.75,.3,1.3); }
      .words { max-height:69px; width:209px; overflow:hidden; white-space:pre-line;
        overflow-wrap:anywhere; line-break:strict; font-size:16px; font-weight:600;
        line-height:23px; text-align:center; }
      i { width:24px; height:18px; bottom:23px; left:61%; }
      i+i { width:15px; height:13px; border-width:3px; bottom:6px; left:72%; }
      .right i { left:auto; right:61%; }
      .right i+i { right:72%; }
      .below { scale:1 -1; transform-origin:50% 50%; }
      .below .oval { transform:scaleY(-1); }
      .beside .oval { inset:10px 43px 35px 4px; }
      .beside .words { width:175px; }
      .beside i { left:84%; bottom:43px; }
      .beside i+i { left:94%; bottom:30px; }
      .beside.right .oval { inset:10px 4px 35px 43px; }
      .beside.right i { left:auto; right:84%; }
      .beside.right i+i { right:94%; }
      .thinking .oval { inset:35px 36px 42px; }
      .thinking.beside .oval { inset:25px 48px 45px 20px; }
      .thinking.beside.right .oval { inset:25px 20px 45px 48px; }
      .thinking .words { font-weight:800; font-size:21px; letter-spacing:1px; line-height:32px; width:auto; }
      .thinking .words::after { content:""; display:inline-block; width:5px; height:5px;
        border-radius:50%; margin:0 20px 1px 6px; background:#657ec0;
        box-shadow:9px 0 #859ad1,18px 0 #b4c2e7; animation:breathe 1.2s ease-in-out infinite alternate; }
      @keyframes breathe { to { opacity:.35; transform:translateY(-3px); } }
      @media (prefers-reduced-motion:reduce) { * { transition:none!important; } .words::after { animation:none!important; } }
    </style>
    <div class="cloud off"><div class="oval"><div class="words" dir="auto"></div></div><i></i><i></i></div>`;
  const cloud = node.querySelector('.cloud'), words = node.querySelector('.words');
  let cycle, lastPosition;
  function pick() {
    const choices = THOUGHT_WORDS.filter(w => w !== words.textContent);
    words.textContent = choices[Math.floor(Math.random() * choices.length)];
  }
  function position({ onLeft, below, beside }) {
    const key = [onLeft,below,beside].join();
    if (lastPosition === key) return;
    lastPosition = key;
    cloud.classList.toggle('right', !onLeft);
    cloud.classList.toggle('below', below);
    cloud.classList.toggle('beside', beside);
    words.scrollTop = words.scrollHeight;
  }
  function update({ mode, text }) {
    const thinking = mode === 'thinking';
    if (!thinking) {
      clearInterval(cycle);
      cycle = undefined;
    }
    cloud.classList.toggle('off', mode === 'clear');
    if (mode === 'clear') { words.textContent = ''; return; }
    cloud.classList.toggle('thinking', thinking);
    if (thinking) {
      if (!cycle) { pick(); cycle = setInterval(pick, 2400); }
    } else {
      words.textContent = text.trim().replace(/\s*\n+\s*/g, '\n');
      words.scrollTop = words.scrollHeight;
    }
  }
  return { update, position };
}
