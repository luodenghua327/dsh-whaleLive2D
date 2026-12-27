// Windows 的透明窗口会在 Chromium 提交新表面前，先把旧表面裁到新边界。
// 用一个不接收输入的原生 ImageView 接力。切换角度期间它的窗口位置和尺寸保持不变。
// 只抓当前角色的 webContents，不读桌面。没有第二个渲染进程，也不在待机时持续抓帧。
import { BaseWindow, ImageView, nativeImage, screen } from 'electron';
import { bufferLayout } from './stage.mjs';

function deadline(promise) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('透明帧未就绪')), 500);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export function createRotationBuffer(win) {
  const wc = win.webContents;
  const layer = new BaseWindow({
    ...win.getBounds(), frame: false, transparent: true, show: false, opacity: 0,
    resizable: false, enableLargerThanScreen: true, hasShadow: false, backgroundColor: '#00000000',
    focusable: false, skipTaskbar: true, alwaysOnTop: win.isAlwaysOnTop(),
  });
  win.once('closed', () => { if (!layer.isDestroyed()) layer.destroy(); });
  layer.setIgnoreMouseEvents(true);
  const view = new ImageView();
  layer.contentView.addChildView(view);
  // 预先完成 Windows 的首次显示动画。内容仅在交接期间可见。
  layer.showInactive();

  let ticket = 0;
  async function painted(revision, preparing = false) {
    const id = ++ticket;
    let receive;
    const ack = new Promise(resolve => {
      receive = (_event, reply, applied) => {
        if (id !== reply) return;
        if (applied === revision) resolve();
        else wc.send('pet:paint', id, preparing);
      };
    });
    const ipc = wc.ipc;
    ipc.on('pet:painted', receive);
    try {
      wc.send('pet:paint', id, preparing);
      await deadline(ack);
    } finally {
      ipc.removeListener('pet:painted', receive);
    }
  }

  async function copyFrame(rect, scaleFactor) {
    const image = await deadline(wc.capturePage());
    if (image.isEmpty()) throw new Error('无法读取角色画面');
    // capturePage 返回的是物理像素，原生 ImageView 使用 DIP。
    const frame = scaleFactor === 1 ? image :
      nativeImage.createFromBitmap(image.toBitmap(), { ...image.getSize(), scaleFactor });
    view.setBounds(rect);
    view.setImage(frame);
  }

  async function transition(before, after, revision, commit, superseded, followDrag = false) {
    const display = screen.getDisplayMatching(before);
    const target = screen.getDisplayMatching(after);
    const layout = bufferLayout(before, after, display);
    if (win.isAlwaysOnTop() !== layer.isAlwaysOnTop()) {
      layer.setAlwaysOnTop(win.isAlwaysOnTop(), 'floating');
    }
    layer.setBounds(layout.bounds);
    await copyFrame(layout.before, display.scaleFactor);
    // 缓冲窗的重新布局和贴图分别经过原生合成，不能在第一轮绘制尚未结束时交接。
    await painted(revision, true);
    if (win.isDestroyed() || superseded()) return;
    // 牵引时准备缓冲帧也会移动窗口。只跟随额外的拖动量，扣掉扩窗留白带来的原点变化。
    // 普通的瞬时旋转仍然使用固定缓冲窗。
    const destination = { ...after };
    let origin = before;
    function follow() {
      if (win.isDestroyed() || layer.isDestroyed()) return;
      const b = win.getBounds();
      layer.setPosition(layout.bounds.x + b.x - origin.x, layout.bounds.y + b.y - origin.y, false);
    }
    try {
      if (followDrag) {
        win.on('move', follow);
        follow();
      }
      layer.setOpacity(1);
      win.setOpacity(0);
      origin = destination;
      const next = commit();
      if (followDrag) follow();
      await painted(next);
      await copyFrame(layout.after, target.scaleFactor);
      // 新旧两次交接都显示同一幅图。角度变化只发生在位置固定的缓冲层里。
      await painted(next);
    } finally {
      if (followDrag) win.off('move', follow);
      try {
        if (!win.isDestroyed()) win.setOpacity(1);
      } finally {
        if (!layer.isDestroyed()) layer.setOpacity(0);
      }
    }
  }
  return transition;
}
