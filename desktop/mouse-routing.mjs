// Windows 无焦点窗口有时会在 WM_MOUSEACTIVATE 返回 MA_NOACTIVATEANDEAT。
// 只补本窗口客户区内未送达的主键。普通按下优先，其他窗口的消息永不参与。
export function attachDockPress(win, screen, routing, getSession, clock = globalThis) {
  const ACTIVATE = 0x21, DOWN = 0x201, UP = 0x202, DOUBLE = 0x203;
  let active, serial = 0;
  const wc = win.webContents;
  function emit(p, type, point) {
    if (win.isDestroyed() || wc.isDestroyed()) return;
    const { x,y } = point;
    const b = type === 'down' ? p.bounds : win.getContentBounds();
    wc.send('pet:dock-pointer',type,p.id,x-b.x,y-b.y,x,y);
  }
  function move(p) {
    if (win.isDestroyed() || wc.isDestroyed()) return;
    const current = screen.getCursorScreenPoint();
    if (current.x !== p.point.x || current.y !== p.point.y) {
      p.point = current;
      emit(p,'move',current);
    }
  }
  function finish(cancelled) {
    const p = active;
    if (!p) return;
    active = null;
    clock.clearTimeout(p.delay);
    clock.clearInterval(p.timer);
    if (p.sent) {
      p.watcher.watchRelease(0);
      if (!cancelled) move(p);
      emit(p,cancelled?'cancel':'up',p.point);
    }
    if (p.retired) p.watcher.stop();
  }
  function begin(p) {
    if (p !== active || p.sent) return;
    if (getSession() !== p.watcher || win.isDestroyed() || !win.isVisible()) return finish(true);
    p.sent = true;
    emit(p,'down',p.point);
    // 捕获由本进程维护，拖出角色或越过下面的窗口也能松手。
    if (!p.watcher.watchRelease(p.id)) return finish(false);
    p.timer = clock.setInterval(() => move(p),12);
  }
  function arm(_w, l) {
    const kind = l.readUInt16LE(2);
    if ((kind !== DOWN && kind !== DOUBLE) || l.readUInt16LE(0) !== 1) return;
    const watcher = getSession();
    if (!watcher || !win.isVisible() || active?.sent) return;
    const bounds = win.getContentBounds();
    const point = screen.getCursorScreenPoint();
    const x = point.x-bounds.x, y = point.y-bounds.y;
    if (x < 0 || y < 0 || x >= bounds.width || y >= bounds.height || !routing.accepts(x,y)) return;
    finish(true);
    serial = serial % 0x7fffffff + 1;
    const p = active = { id:serial, point, bounds, watcher };
    p.delay = clock.setTimeout(() => begin(p),16);
  }
  function normalPress() {
    if (active && !active.sent) finish(true);
  }
  win.hookWindowMessage(ACTIVATE,arm);
  win.hookWindowMessage(DOWN,normalPress);
  win.hookWindowMessage(DOUBLE,normalPress);
  win.hookWindowMessage(UP,() => {
    if (!active) return;
    begin(active);
    finish(false);
  });
  wc.ipc.on('pet:input-region',(_e,_revision,mode) => { if (mode === 'held') normalPress(); });
  win.once('closed',() => finish(true));
  return {
    release(id) { if (active?.id === id) finish(false); },
    watcherClosed(handle) { if (active?.watcher === handle) finish(true); },
    cancel() { finish(true); },
    // 揪毛脱离后，仍需等本次主键松开。旧的跟随会话不会再处理前台变化。
    retire(watcher,pulled) {
      if (active?.watcher === watcher && pulled && active.sent) {
        active.retired = true;
        return;
      }
      finish(true);
      watcher.stop();
    },
  };
}

// 不依赖下层窗口转发 WM_MOUSEMOVE。常态直接使用系统窗口区域，
// 仅在轮廓快速变化或平台没有 setShape 时查询光标，拖动时始终由角色捕获。
export function attachMouseRouting(win, screen, currentStage, clock = globalThis) {
  const wc = win.webContents;
  let route = 'loading', ignoring = false, shaped = false;
  let timer, ticket = 0, waiting = null;
  let previous;

  function ignore(value) {
    if (ignoring === value) return;
    win.setIgnoreMouseEvents(value);
    ignoring = value;
  }
  function cancelProbe() {
    clock.clearTimeout(timer);
    waiting = null;
  }
  function poll() {
    if (route !== 'probe' || win.isDestroyed() || wc.isDestroyed()) return;
    const cursor = screen.getCursorScreenPoint();
    const b = win.getContentBounds();
    const x = cursor.x - b.x, y = cursor.y - b.y;
    const inside = x >= 0 && y >= 0 && x < b.width && y < b.height;
    if (!inside) {
      waiting = null;
      ignore(true);
    } else if (!waiting || clock.performance.now() - waiting.sent >= 100) {
      waiting = { id: ++ticket, sent: clock.performance.now(), revision: currentStage().revision };
      wc.send('pet:cursor',ticket,x,y);
    }
    timer = clock.setTimeout(poll,inside ? 16 : 32);
  }
  function reset() {
    cancelProbe();
    if (shaped) {
      try { win.setShape([]); } catch { /* 系统区域不可用时仍允许指针探测 */ }
      shaped = false;
      previous = null;
    }
    ignore(false);
    route = 'loading';
  }
  // 素材加载前画面全透明，不拦截桌面点击。首份有效轮廓会立即恢复交互。
  ignore(true);
  wc.ipc.on('pet:cursor-hit', (_event,id,hit) => {
    if (win.isDestroyed() || route !== 'probe' || !waiting || id !== waiting.id) return;
    const { revision } = waiting;
    waiting = null;
    if (revision !== currentStage().revision) return;
    ignore(hit !== true);
  });
  wc.ipc.on('pet:input-region', (_event,revision,mode,rects) => {
    const stage = currentStage();
    if (route === 'flight' || win.isDestroyed() || revision !== stage?.revision) return;
    if (mode === 'shape') {
      if (!Array.isArray(rects) || !rects.length || rects.length > 4096 || !rects.every(r =>
        r && [r.x,r.y,r.width,r.height].every(Number.isInteger) &&
        r.x >= 0 && r.y >= 0 && r.width > 0 && r.height > 0 &&
        r.x + r.width <= stage.stageWidth && r.y + r.height <= stage.stageHeight)) return;
      if (previous && rects.length === previous.length && rects.every((r,i) => {
        const p = previous[i];
        return r.x === p.x && r.y === p.y && r.width === p.width && r.height === p.height;
      })) return;
      try {
        win.setShape(rects);
        // 设置失败时保留原来的探测任务，动画结束后的降级也能继续命中。
        cancelProbe();
        shaped = true;
        previous = rects;
        route = mode;
        ignore(false);
        return;
      } catch {
        wc.send('pet:cursor',null);
        mode = 'probe';
      }
    }
    if (mode !== 'probe' && mode !== 'held') return;
    if (route === mode) return;
    reset();
    route = mode;
    if (route === 'probe') poll();
  });
  win.once('closed',cancelProbe);
  return {
    reset,
    accepts(x,y) {
      if (ignoring || route === 'flight' || route === 'held') return false;
      if (route === 'probe') return true;
      return route === 'shape' && previous?.some(r =>
        x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height);
    },
    flight(crop = 0) {
      if (route !== 'flight') {
        reset();
        route = 'flight';
        ignore(true);
      }
      // 堆叠显示器时，不能把冲出本屏的部分画到上面的显示器。
      if (!crop && !shaped) return;
      const { stageWidth: width, stageHeight } = currentStage();
      const y = Math.min(crop, stageHeight - 1);
      try {
        win.setShape(y ? [{ x: 0, y, width, height: stageHeight - y }] : []);
        shaped = !!y;
      } catch { /* 单屏仍由操作系统裁切 */ }
    },
  };
}
