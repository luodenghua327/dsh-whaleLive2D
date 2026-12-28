import { BrowserWindow, screen } from 'electron';
import { join } from 'node:path';
import { BUBBLE_SIZE, bubblePlacement } from '../runtime/speech-bubble.mjs';

// 独立透明子窗让气泡避开屏幕边缘，完全不改变角色窗口、焦点、命中区域和旋转缓冲。
export function attachBubble(parent, dir, getHead, enabled) {
  let view, loaded = false, packet, previous, expiry, fade, suspended = false;
  function close() {
    clearTimeout(expiry);
    clearTimeout(fade);
    packet = previous = undefined;
    loaded = false;
    if (view && !view.isDestroyed()) view.destroy();
    view = undefined;
  }
  function announce() {
    if (!process.connected) return;
    try { process.send({ type: 'whale:bubble-enabled', enabled }, () => {}); } catch { /* 插件退出 */ }
  }
  function place() {
    if (suspended || !view || view.isDestroyed() || parent.isDestroyed()) return;
    const bounds = parent.getContentBounds();
    const h = getHead();
    const head = { left: bounds.x + h.left, right: bounds.x + h.right, top: bounds.y + h.top, bottom: bounds.y + h.bottom };
    const display = screen.getDisplayNearestPoint({ x: Math.round((head.left + head.right) / 2), y: Math.round((head.top + head.bottom) / 2) });
    const layout = bubblePlacement(head, display.workArea);
    if (previous?.x !== layout.x || previous?.y !== layout.y) view.setPosition(layout.x, layout.y, false);
    if (loaded && (!previous || ['onLeft','below','beside'].some(k => previous[k] !== layout[k]))) {
      view.webContents.send('pet:bubble', { layout });
    }
    previous = layout;
  }
  function present() {
    if (suspended || !loaded || !packet || !view || view.isDestroyed()) return;
    place();
    view.webContents.send('pet:bubble', packet);
    if (!view.isVisible() && parent.isVisible()) view.showInactive();
  }
  function open() {
    const child = new BrowserWindow({
      parent, ...BUBBLE_SIZE, show: false, frame: false, transparent: true, thickFrame: false,
      focusable: false, skipTaskbar: true, resizable: false, hasShadow: false,
      backgroundColor: '#00000000',
      webPreferences: {
        preload: join(dir, 'bubble-preload.cjs'), sandbox: true, contextIsolation: true,
        nodeIntegration: false, spellcheck: false,
      },
    });
    view = child;
    child.setIgnoreMouseEvents(true);
    child.setAlwaysOnTop(parent.isAlwaysOnTop(), 'floating');
    child.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    child.webContents.on('will-navigate', e => e.preventDefault());
    child.loadFile(join(dir, 'bubble.html')).then(() => {
      if (child !== view || child.isDestroyed()) return;
      loaded = true;
      previous = undefined;
      present();
    }, () => { if (child === view) close(); });
  }
  function receive(message) {
    if (!enabled || message?.type !== 'whale:bubble' || parent.isDestroyed()) return;
    const { mode, text, done } = message;
    if (mode === 'clear') return close();
    if (mode === 'thinking') packet = { mode };
    else if (mode === 'reply' && typeof text === 'string' && text.trim()) packet = { mode, text: text.slice(-384) };
    else return;
    clearTimeout(expiry);
    clearTimeout(fade);
    if (!view || view.isDestroyed()) open();
    present();
    expiry = setTimeout(() => {
      if (loaded && view && !view.isDestroyed()) view.webContents.send('pet:bubble', { mode: 'clear' });
      packet = undefined;
      fade = setTimeout(close, 230);
    }, done ? 5500 : 90000);
  }
  process.on('message', receive);
  process.on('disconnect', close);
  parent.on('move', place);
  parent.on('show', present);
  parent.on('hide', close);
  parent.on('always-on-top-changed', (_e, on) => view?.setAlwaysOnTop(on, 'floating'));
  parent.once('closed', () => {
    process.off('message', receive);
    process.off('disconnect', close);
    close();
  });
  announce();
  return {
    place,
    suspend(value) {
      suspended = value;
      if (!value) present();
      else if (view && !view.isDestroyed()) view.hide();
    },
    enable(on) { enabled = on; if (!enabled) close(); announce(); },
  };
}
