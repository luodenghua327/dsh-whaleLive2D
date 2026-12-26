// dsh-whale-live2d —— DSH 界面右下角浮动挂件（仿 dsh-whale-widget 的注入式挂件；原生 JS，零依赖，无构建）。
// 宿主通过 webserver/index-inject（桌面端）与 tapIndex（Web）把本脚本注入 DSH 页面；接口都在 /dsh-whale-live2d/ 下。
// 零配置：桌宠默认自动启动（首次自动安装 Electron）；本挂件只做操作入口与状态显示，不保存任何配置。
(function () {
  'use strict';
  if (window.__DSH_WHALE_PANEL__) return;
  window.__DSH_WHALE_PANEL__ = true;

  var BASE = '/dsh-whale-live2d';
  var ICON = BASE + '/icon.png';
  var ID = 'dsh-whale-live2d-root';
  var state = { open: false, status: null, busy: '', error: '', timer: null };
  var els = {};

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function api(path, init) {
    init = init || {};
    var headers = { 'content-type': 'application/json' };
    if (init.headers) for (var k in init.headers) headers[k] = init.headers[k];
    return fetch(BASE + path, { credentials: 'same-origin', cache: 'no-store', method: init.method || 'GET', headers: headers, body: init.body })
      .then(function (r) {
        return r.json().catch(function () { return null; }).then(function (data) {
          if (!r.ok || !data || data.ok === false) {
            var code = data && data.error && data.error.code;
            var e = new Error((data && data.error && data.error.message) || code || ('HTTP ' + r.status));
            e.code = code || ('http_' + r.status);
            throw e;
          }
          return data;
        });
      });
  }

  var CSS = [
    '#' + ID + '{position:fixed;right:18px;bottom:18px;z-index:2147483000;pointer-events:none;font:13px/1.45 system-ui,-apple-system,"Segoe UI","Microsoft YaHei",sans-serif;color:#1f2329}',
    '#' + ID + ' *{box-sizing:border-box}',
    '#' + ID + ' .w-btn{pointer-events:auto;position:relative;width:52px;height:52px;border-radius:16px;border:1px solid rgba(0,0,0,.10);background:#fff;box-shadow:0 6px 20px rgba(0,0,0,.18);cursor:pointer;padding:0;overflow:hidden;transition:transform .15s ease,box-shadow .15s ease}',
    '#' + ID + ' .w-btn:hover{transform:translateY(-2px);box-shadow:0 10px 26px rgba(0,0,0,.24)}',
    '#' + ID + ' .w-btn img{width:100%;height:100%;object-fit:cover;display:block}',
    '#' + ID + ' .w-btn .w-emoji{display:none;font-size:26px;line-height:52px;text-align:center}',
    '#' + ID + ' .w-dot{position:absolute;right:3px;top:3px;width:9px;height:9px;border-radius:50%;background:#9aa3ad;border:2px solid #fff;box-shadow:0 0 0 1px rgba(0,0,0,.08)}',
    '#' + ID + ' .w-dot.run{background:#22c55e}',
    '#' + ID + ' .w-dot.busy{background:#f59e0b;animation:w-pulse 1s ease-in-out infinite}',
    '@keyframes w-pulse{50%{opacity:.35}}',
    '#' + ID + ' .w-card{pointer-events:auto;position:absolute;right:0;bottom:64px;width:308px;border-radius:16px;background:#fff;border:1px solid rgba(0,0,0,.10);box-shadow:0 16px 44px rgba(0,0,0,.24);overflow:hidden;display:none}',
    '#' + ID + '.open .w-card{display:block}',
    '#' + ID + ' .w-head{display:flex;align-items:center;gap:9px;padding:11px 12px;background:linear-gradient(135deg,#eef5ff,#f7f0ff);border-bottom:1px solid rgba(0,0,0,.06)}',
    '#' + ID + ' .w-head img{width:30px;height:30px;border-radius:9px;display:block;flex:0 0 auto}',
    '#' + ID + ' .w-head .w-emoji{display:none;font-size:22px;flex:0 0 auto}',
    '#' + ID + ' .w-t{font-weight:650;font-size:13.5px;line-height:1.25}',
    '#' + ID + ' .w-sub{font-size:11px;color:#6b7280;line-height:1.25}',
    '#' + ID + ' .w-x{margin-left:auto;border:0;background:transparent;color:#6b7280;font-size:18px;line-height:1;cursor:pointer;padding:2px 6px;border-radius:8px}',
    '#' + ID + ' .w-x:hover{background:rgba(0,0,0,.06)}',
    '#' + ID + ' .w-body{padding:10px 12px 4px}',
    '#' + ID + ' .w-row{display:flex;align-items:baseline;gap:8px;padding:3px 0}',
    '#' + ID + ' .w-k{flex:0 0 52px;font-size:11.5px;color:#6b7280}',
    '#' + ID + ' .w-v{flex:1;min-width:0;font-size:12px;word-break:break-word}',
    '#' + ID + ' .w-v.err{color:#b91c1c}',
    '#' + ID + ' .w-v.ok{color:#15803d}',
    '#' + ID + ' .w-v.busy{color:#b45309}',
    '#' + ID + ' .w-acts{display:flex;flex-wrap:wrap;gap:7px;padding:9px 12px 2px}',
    '#' + ID + ' .w-acts button{pointer-events:auto;border:1px solid rgba(0,0,0,.12);background:#fff;color:#1f2329;font-size:12px;line-height:1.2;border-radius:9px;padding:7px 11px;cursor:pointer}',
    '#' + ID + ' .w-acts button:hover{background:#f3f4f6}',
    '#' + ID + ' .w-acts button.primary{background:#2563eb;border-color:#2563eb;color:#fff;font-weight:600}',
    '#' + ID + ' .w-acts button.primary:hover{background:#1d4ed8}',
    '#' + ID + ' .w-acts button.ghost{border-style:dashed;color:#6b7280}',
    '#' + ID + ' .w-acts button:disabled{opacity:.45;cursor:not-allowed}',
    '#' + ID + ' .w-hint{padding:6px 12px 11px;font-size:11px;line-height:1.55;color:#6b7280}',
    '#' + ID + ' .w-err{padding:0 12px 10px;font-size:11.5px;color:#b91c1c;word-break:break-word}',
    '@media (prefers-color-scheme: dark){',
    '#' + ID + '{color:#e5e7eb}',
    '#' + ID + ' .w-btn{background:#2a2f36;border-color:rgba(255,255,255,.12)}',
    '#' + ID + ' .w-card{background:#1f2329;border-color:rgba(255,255,255,.12)}',
    '#' + ID + ' .w-head{background:linear-gradient(135deg,#1e2a3a,#2a2338);border-bottom-color:rgba(255,255,255,.08)}',
    '#' + ID + ' .w-sub,#' + ID + ' .w-k,#' + ID + ' .w-hint,#' + ID + ' .w-x{color:#9aa3ad}',
    '#' + ID + ' .w-acts button{background:#2a2f36;border-color:rgba(255,255,255,.14);color:#e5e7eb}',
    '#' + ID + ' .w-acts button:hover{background:#343a43}',
    '#' + ID + ' .w-acts button.primary{background:#2563eb;border-color:#2563eb;color:#fff}',
    '#' + ID + ' .w-dot{border-color:#1f2329}',
    '}'
  ].join('\n');

  function mount() {
    if (document.getElementById(ID)) return;
    var style = document.createElement('style');
    style.id = ID + '-style';
    style.textContent = CSS;
    (document.head || document.documentElement).appendChild(style);

    var root = document.createElement('div');
    root.id = ID;
    root.innerHTML =
      '<div class="w-card" role="dialog" aria-label="鲸鱼娘 Live2D">' +
        '<div class="w-head">' +
          '<img src="' + ICON + '" alt="" onerror="this.style.display=\'none\';this.nextElementSibling.style.display=\'block\'">' +
          '<span class="w-emoji">🐳</span>' +
          '<div><div class="w-t">鲸鱼娘 Live2D</div><div class="w-sub">DSH 挂件 · 桌宠与演示页</div></div>' +
          '<button class="w-x" type="button" aria-label="收起">×</button>' +
        '</div>' +
        '<div class="w-body">' +
          '<div class="w-row"><span class="w-k">桌宠</span><span class="w-v" data-v="desktop">读取中…</span></div>' +
          '<div class="w-row"><span class="w-k">控制桥</span><span class="w-v" data-v="bridge">读取中…</span></div>' +
        '</div>' +
        '<div class="w-acts">' +
          '<button type="button" data-act="start" class="primary">启动桌宠</button>' +
          '<button type="button" data-act="stop">停止桌宠</button>' +
          '<button type="button" data-act="demo">打开演示页</button>' +
          '<button type="button" data-act="refresh" class="ghost">刷新</button>' +
        '</div>' +
        '<div class="w-err" data-v="error" style="display:none"></div>' +
        '<div class="w-hint">启用后桌宠会自动启动；首次会先自动下载桌面组件（Electron，约 100 MB，1–3 分钟；直接下载官方 ZIP，不依赖 npm）。桌宠上右键可切表情 / 动作 / 视角 / 大小 / 置顶。不需要自动启动时，可在 profile 的 <code>cordis.patch.yml</code> 覆盖本插件行 <code>config: { autoStartDesktop: false }</code>，或设环境变量 <code>WHALE_DESKTOP_DISABLE=1</code>。</div>' +
      '</div>' +
      '<button class="w-btn" type="button" title="鲸鱼娘 Live2D" aria-label="打开鲸鱼娘面板">' +
        '<img src="' + ICON + '" alt="鲸鱼娘" onerror="this.style.display=\'none\';this.nextElementSibling.style.display=\'block\'">' +
        '<span class="w-emoji">🐳</span>' +
        '<span class="w-dot" data-v="dot"></span>' +
      '</button>';
    (document.body || document.documentElement).appendChild(root);

    els.root = root;
    els.dot = root.querySelector('[data-v="dot"]');
    els.desktop = root.querySelector('[data-v="desktop"]');
    els.bridge = root.querySelector('[data-v="bridge"]');
    els.error = root.querySelector('[data-v="error"]');
    els.acts = {};
    root.querySelectorAll('[data-act]').forEach(function (b) { els.acts[b.getAttribute('data-act')] = b; });
    root.querySelector('.w-x').addEventListener('click', function () { state.open = false; render(); });
    root.querySelector('.w-btn').addEventListener('click', function () {
      state.open = !state.open;
      state.error = '';
      if (state.open) { refresh(); startPoll(); } else stopPoll();
      render();
    });
    root.querySelectorAll('[data-act]').forEach(function (b) {
      b.addEventListener('click', function () { onAct(b.getAttribute('data-act')); });
    });
    render();
    refresh();
  }

  function setText(el, text, cls) {
    if (!el) return;
    el.textContent = text;
    el.className = 'w-v' + (cls ? ' ' + cls : '');
  }

  function render() {
    if (!els.root) return;
    els.root.classList.toggle('open', !!state.open);
    var d = state.status && state.status.desktop ? state.status.desktop : null;
    var st = state.status || {};
    var dText = '读取中…', dCls = '';
    if (d) {
      if (d.installing) {
        var pr = d.installProgress;
        if (pr && pr.total) dText = '正在下载 Electron ' + Math.round((100 * pr.received) / pr.total) + '%（约 100 MB，1–3 分钟）…';
        else dText = '正在安装桌面组件（首次自动下载 Electron，约 100 MB，1–3 分钟）…';
        dCls = 'busy';
      }
      else if (d.starting) { dText = '正在启动…'; dCls = 'busy'; }
      else if (!d.supported) { dText = '当前平台不支持（桌面悬浮窗仅 Windows）'; dCls = 'err'; }
      else if (d.running) { dText = '运行中' + (d.owner === 'external' ? '（外部启动）' : '') + (d.pid ? ' · PID ' + d.pid : ''); dCls = 'ok'; }
      else if (d.error) { dText = '未运行 — ' + d.error; dCls = 'err'; }
      else if (!d.installed) { dText = '未安装（点「启动桌宠」自动安装）'; }
      else { dText = '未运行'; }
    }
    setText(els.desktop, dText, dCls);
    var bText = '读取中…', bCls = '';
    if (state.status) {
      if (st.bridge) { bText = '127.0.0.1:' + st.bridge.port + '（演示页与 AI 同步）'; bCls = 'ok'; }
      else if (st.bridgeError) { bText = '未启动 — ' + st.bridgeError; bCls = 'err'; }
      else { bText = '已关闭'; }
    }
    setText(els.bridge, bText, bCls);
    if (els.error) {
      if (state.error) { els.error.style.display = 'block'; els.error.textContent = state.error; }
      else { els.error.style.display = 'none'; els.error.textContent = ''; }
    }
    // 按钮可用性
    var busy = !!state.busy;
    var installing = !!(d && (d.installing || d.starting));
    var running = !!(d && d.running);
    var supported = !!(d && d.supported);
    if (els.acts.start) els.acts.start.disabled = busy || installing || running || !supported;
    if (els.acts.stop) els.acts.stop.disabled = busy || installing || !running;
    if (els.acts.demo) els.acts.demo.disabled = busy || !(st.bridge && st.bridge.url);
    if (els.dot) {
      els.dot.className = 'w-dot' + (installing || busy ? ' busy' : (running ? ' run' : ''));
    }
  }

  function schedule(delay) {
    if (state.timer) { clearTimeout(state.timer); state.timer = null; }
    state.timer = setTimeout(tick, delay || 2500);
  }
  function stopPoll() { if (state.timer) { clearTimeout(state.timer); state.timer = null; } }
  function startPoll() { schedule(0); }
  function tick() {
    state.timer = null;
    if (!state.open) return;
    refresh().then(function () {
      if (!state.open) return;
      var d = state.status && state.status.desktop;
      schedule(d && (d.installing || d.starting || state.busy) ? 1200 : 2500);
    });
  }

  function refresh() {
    return api('/api/status').then(function (r) {
      state.status = r;
      render();
      return r;
    }).catch(function (e) {
      state.error = '无法连接插件接口：' + e.message;
      render();
    });
  }

  function onAct(name) {
    if (name === 'refresh') { state.error = ''; refresh(); return; }
    if (name === 'demo') {
      var st = state.status || {};
      if (!(st.bridge && st.bridge.url)) { state.error = '控制桥未启动，暂时打不开演示页（请确认 8765 端口未被占用，或看上面的控制桥状态）'; render(); return; }
      window.open(st.bridge.url, '_blank', 'noopener');
      return;
    }
    if (state.busy) return;
    state.error = '';
    if (name === 'start' || name === 'stop') {
      state.busy = name;
      render();
      api('/api/desktop', { method: 'POST', body: JSON.stringify({ action: name }) }).then(function (r) {
        if (r && r.desktop) state.status = Object.assign({}, state.status || {}, { desktop: r.desktop });
        state.busy = '';
        render();
        schedule(900);
      }).catch(function (e) {
        state.busy = '';
        state.error = (name === 'start' ? '启动失败：' : '停止失败：') + e.message;
        render();
        schedule(1200);
      });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
})();
