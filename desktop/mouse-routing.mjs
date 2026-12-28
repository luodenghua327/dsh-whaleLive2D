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
