import { WAIST, CROWN, TUFT, FLIGHT, RETURN_MS, dockCut, tugReturnCut, dockRatio, dockSeam, dragCut, flightFrame, perchPosition,
  returnPosition, slideRatio, tugPosition, visibleCut, windowEdge } from './window-dock.mjs';

// 窗沿的坐标和计时器独立。只有全身等待时的主动拖动才会更新普通桌宠位置。
// 窗口拖动时跟随，但只在用户结束移动、窗口稳定之后申请一次净空。
export function createDockSession({ home, ratio, cut, hideOnMaximize = false, screen, present, requestSpace, complete, clock = globalThis }) {
  let sample, edge, timer, timeout, flight, slide, rebound;
  let closed = false, lastRequest, draggingHome = false;
  let frame = { phase: 'waiting', x: home.x, y: home.y };
  ratio = dockRatio(ratio);
  cut = dockCut(cut);

  function displayFor(s) {
    const center = { x: Math.floor((s.mx + s.mr) / 2), y: Math.floor((s.my + s.mb) / 2) };
    return screen.getDisplayNearestPoint(screen.screenToDipPoint(center));
  }
  function show(next) {
    if (closed || (next.x === frame.x && next.y === frame.y && next.phase === frame.phase && next.cut === frame.cut)) return;
    frame = next;
    present(next);
  }
  function cancelWait() {
    clock.clearTimeout(timer);
    clock.clearTimeout(timeout);
  }
  function cancelReturn() {
    clock.clearInterval(rebound);
    rebound = null;
  }
  function perch(x, line) {
    const y = Math.round(edge.top) - dockSeam(home.height, line);
    show({ phase: 'perch', x, y, cut: line });
  }
  function adjust() {
    if (!edge) return;
    const pos = perchPosition(home, edge, ratio, cut);
    perch(pos.x, visibleCut(home, edge, cut));
  }
  function waitAtHome() {
    edge = null;
    show({ phase: 'waiting', x: home.x, y: home.y });
  }
  function fly() {
    cancelWait();
    const attached = edge?.display;
    edge = null;
    const start = { ...frame, cut: frame.cut ?? cut };
    const homeTop = screen.getDisplayMatching(home).bounds.y;
    const startTop = attached?.bounds.y ?? homeTop;
    const then = clock.performance.now();
    let previous = -Infinity;
    function tick() {
      if (closed) return;
      const ms = clock.performance.now() - then;
      if (ms - previous < 14) return;
      previous = ms;
      // 隐藏模式只播上冲段。保留同一跟随会话，动画中传来的最后一个焦点仍然有效。
      if (hideOnMaximize && ms >= FLIGHT.gone) {
        clock.clearInterval(flight);
        flight = null;
        const off = flightFrame(FLIGHT.gone, start, home, startTop, homeTop);
        show({ phase: 'hidden', x: off.x, y: off.y, cut: start.cut });
        follow();
        return;
      }
      const next = flightFrame(ms, start, home, startTop, homeTop);
      if (next.phase === 'done') {
        clock.clearInterval(flight);
        complete();
      } else show({ ...next, cut: next.phase === 'push' ? start.cut : undefined,
        screenTop: next.phase === 'push' ? startTop : homeTop });
    }
    // Windows 的普通计时器粒度可能为 15.625 ms。留出处理移窗事件的时间。
    flight = clock.setInterval(tick, 8);
    tick();
  }
  // cut 是手动选择，frame.cut 是当前窗沿放得下的高度。自动适配不改变用户偏好。
  // 仅主动上拉、恢复半身和揪毛回弹需要为这一次操作额外留空间。
  function follow(stable = false, minimum = TUFT) {
    cancelWait();
    if (closed || flight != null || slide || draggingHome || !sample || sample.kind === 'self') return;
    cancelReturn();
    const s = sample;
    const hidden = frame.phase === 'hidden';
    if (hidden) {
      // 切到另一个满屏应用、任务切换界面或桌面时不闪回。等普通窗口稳定后再探头。
      if (s.kind !== 'window' || s.maximized || s.fullscreen || s.moving) return;
      if (!stable) {
        timer = clock.setTimeout(() => follow(true), 95);
        return;
      }
    }
    if (s.kind === 'none') {
      timer = clock.setTimeout(waitAtHome, 230);
      return;
    }
    if (s.maximized || s.fullscreen) {
      // 过滤 Win+Tab、切换窗口及切入全屏时系统过渡帧。
      timer = clock.setTimeout(fly, 75);
      return;
    }
    const next = windowEdge(s, displayFor(s));
    if (s.moving) {
      // 拖应用期间仅移动桌宠，不反复改露出高度，不抢标题栏。停稳后再按新位置计算。
      if (edge) {
        edge = next;
        const line = frame.cut ?? cut;
        perch(perchPosition(home, next, ratio, line).x, line);
      }
      return;
    }
    const line = visibleCut(home, next, cut);
    const pos = perchPosition(home, next, ratio, Math.max(line, minimum));
    if (pos.needsRoom) {
      const requestKey = s.id + '/' + pos.clearance;
      // 如果只是手动上拉时空间不足，应用拒绝移动后仍可贴在原窗沿。
      const fitsTuft = minimum > TUFT && !perchPosition(home, next, ratio, TUFT).needsRoom;
      if (edge) { edge = next; perch(pos.x, line); }
      if (lastRequest !== requestKey) {
        timer = clock.setTimeout(() => {
          lastRequest = requestKey;
          requestSpace(s.id, pos.clearance);
          if (!fitsTuft) timeout = clock.setTimeout(waitAtHome, 400);
        }, 110);
      } else if (!fitsTuft) timeout = clock.setTimeout(waitAtHome, 400);
      return;
    }
    edge = next;
    if (hidden && line !== TUFT) {
      perch(pos.x, TUFT);
      springBack();
    } else perch(pos.x, line);
  }
  function setRatio(value) {
    if (closed || flight != null || slide) return;
    cancelReturn();
    ratio = dockRatio(value);
    adjust();
  }
  // 吸附期间调整桌宠大小：只更新用于落点与净空的 home，保留水平比例、露出裁线与当前跟随目标。
  function resize(nextHome) {
    if (closed || flight != null || slide || draggingHome) return false;
    if (!nextHome || !['x', 'y', 'width', 'height'].every((k) => Number.isFinite(nextHome[k]))) return false;
    const width = Math.round(nextHome.width), height = Math.round(nextHome.height);
    if (width <= 0 || height <= 0) return false;
    home = { x: Math.round(nextHome.x), y: Math.round(nextHome.y), width, height };
    cancelReturn();
    if (frame.phase === 'hidden') {
      // 暂时隐藏期间不现身；恢复时从新尺寸的居所重新探头。
      show({ phase: 'hidden', x: home.x, y: home.y, cut: frame.cut });
      return true;
    }
    if (!edge) {
      show({ phase: 'waiting', x: home.x, y: home.y });
      return true;
    }
    cancelWait();
    // 重新贴合窗沿：有有效窗口样本时走完整 follow（含顶部净空申请），点击自己时只按新尺寸重排。
    if (sample && sample.kind !== 'self') follow();
    else adjust();
    return true;
  }
  function temporary(pos) {
    perch(pos.x, visibleCut(home, edge, pos.cut));
  }
  function springBack(minimum = TUFT) {
    const start = frame;
    const target = { cut: visibleCut(home, edge, cut), ratio };
    const then = clock.performance.now();
    rebound = clock.setInterval(() => {
      const ms = clock.performance.now() - then;
      if (ms >= RETURN_MS) {
        cancelReturn();
        adjust();
        follow(false, minimum);
      } else temporary(returnPosition(home, edge, target, start, ms));
    }, 12);
  }
  return {
    get frame() { return frame; },
    get ratio() { return ratio; },
    get cut() { return cut; },
    get hideOnMaximize() { return hideOnMaximize; },
    setHideOnMaximize(on) {
      if (closed || flight != null) return;
      hideOnMaximize = on === true;
    },
    get flying() { return flight != null; },
    receive(value) {
      if (closed || (flight != null && !hideOnMaximize)) return;
      sample = value;
      follow();
    },
    refresh: follow,
    setRatio,
    resize,
    // 没有前台应用时用普通桌宠的拖动。拖动和回摆期间只记录最新前台，手势结束后再跟随。
    beginHomeDrag() {
      if (closed || frame.phase !== 'waiting' || flight != null || slide) return false;
      cancelWait();
      draggingHome = true;
      return true;
    },
    endHomeDrag(nextHome) {
      if (!draggingHome || closed) return;
      draggingHome = false;
      resize(nextHome);
      follow();
    },
    restoreHeight() {
      if (closed || flight != null || slide) return;
      cancelReturn();
      cut = WAIST;
      adjust();
      follow(false, WAIST);
    },
    beginSlide(cursorX, cursorY = 0, kind = 'slide') {
      // 最大化信号到达后的防抖期内，迟到的拖动消息不能取消已经排好的顶飞。
      if (closed || flight != null || !edge || slide || sample?.maximized || sample?.fullscreen) return false;
      cancelWait();
      cancelReturn();
      slide = { kind, x: cursorX, y: cursorY, left: frame.x, cut: frame.cut, preferred: cut, ratio, sample };
      return true;
    },
    moveSlide(cursorX, cursorY = 0) {
      if (!slide || closed) return;
      const dx = cursorX - slide.x, dy = cursorY - slide.y;
      if (slide.kind === 'tug') return temporary(tugPosition(home, edge, slide, dx, dy));
      if (slide.kind === 'height') cut = dragCut(slide.cut, dy, home.height);
      else ratio = slideRatio(home, edge, slide.left + dx, ratio);
      adjust();
    },
    endSlide(cancelled = false) {
      if (!slide) return;
      const start = slide;
      slide = null;
      if (cancelled) {
        // 被系统打断不等于用户确认新位置。保留上次松手的偏好，不触发揪毛回弹和额外移窗。
        cut = start.preferred;
        ratio = start.ratio;
        adjust();
        follow();
        return;
      }
      // 按头和横拖都要记住原样。揪毛的临时位移不保存，只抬高过低的回弹落点。
      if (start.kind === 'tug') {
        cut = tugReturnCut(cut);
        if (sample === start.sample || sample.kind === 'self') return springBack(CROWN);
        adjust();
      }
      // 松手前若焦点已经换到别的应用，不把原应用上的拉高请求带过去。
      const raised = start.kind === 'height' && cut > start.cut && sample === start.sample;
      // 从自动降低的位置拉起又拖回原处，不把临时高度记成新偏好。
      if (start.kind === 'height' && cut === start.cut) cut = start.preferred;
      follow(false, raised ? cut : TUFT);
    },
    stop() {
      closed = true;
      cancelWait();
      cancelReturn();
      clock.clearInterval(flight);
    },
  };
}

