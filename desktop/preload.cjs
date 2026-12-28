// preload.cjs —— 渲染页与 Electron 主进程之间的最小受控桥（contextIsolation 开启，window 上只暴露此对象）
const { contextBridge, ipcRenderer } = require('electron');

// 等布局实际写入并跨过一次绘制机会，再让主进程取这一版的透明帧。
let appliedRevision = 0;
ipcRenderer.on('pet:paint', (_event, ticket, preparing) => {
  requestAnimationFrame(() => {
    const revision = appliedRevision;
    const reply = () => ipcRenderer.send('pet:painted', ticket, revision);
    requestAnimationFrame(() => {
      if (preparing) requestAnimationFrame(reply);
      else reply();
    });
  });
});

const desktopApi = {
  /** 页面加载完成：把菜单数据（表情/动作/视角/姿态预设）和当前状态交给主进程构建右键菜单。 */
  ready: (payload) => ipcRenderer.send('pet:ready', payload),
  /** 菜单打开前汇报当前角色状态（用于菜单勾选）。 */
  reportState: (state) => ipcRenderer.send('pet:state', state),
  /** 右键：请求主进程弹出原生菜单。 */
  openMenu: () => ipcRenderer.send('pet:open-menu'),
  /** 左键拖动窗口：指针移动超过阈值后开始，松开结束。 */
  dragStart: (info) => ipcRenderer.send('pet:drag-start', info),
  dragEnd: cancelled => ipcRenderer.send('pet:drag-end', cancelled === true),
  onDockPointer: fn => {
    const listener = (_event,...args) => fn(...args);
    ipcRenderer.on('pet:dock-pointer',listener);
    return () => ipcRenderer.removeListener('pet:dock-pointer',listener);
  },
  gripHead: (head) => ipcRenderer.send('pet:grip-head', head),
  gripEnd: (landing) => ipcRenderer.send('pet:grip-end', landing),
  /** 桌面渲染舞台布局：基础角色画布大小 + 当前透明窗口大小（旋转时窗口会扩大以容纳整张旋转画布）。 */
  getLayout: () => ipcRenderer.sendSync('pet:get-layout'),
  layoutApplied: (revision) => { appliedRevision = revision; },
  onLayout: (fn) => {
    const listener = (_event, layout) => fn(layout);
    ipcRenderer.on('pet:stage-layout', listener);
    return () => ipcRenderer.removeListener('pet:stage-layout', listener);
  },
  /** 上报整体位移/旋转：主进程据此扩窗/移窗，让只有屏幕边界才会裁切身体。 */
  setTransform: (t) => ipcRenderer.send('pet:transform', t),
  /** 渲染页在控制桥 SSE 中看到外观变化（透明度/大小/窗口吸附）时请求主进程应用并回传实际值。 */
  applyAppearance: (patch, revs, requestToken) => ipcRenderer.send('pet:apply-appearance', patch, revs, requestToken),
  /** 同步控制桥当前外观字段版本号（未产生值差异时主进程也要更新，避免下一次本地回传被当成旧版本）。 */
  appearanceRevs: (revs) => ipcRenderer.send('pet:appearance-revs', revs),
  /** 控制桥 SSE 建立/重连成功：请主进程重新握手，避免桥端新默认值覆盖本机持久化外观。 */
  bridgeConnected: () => ipcRenderer.send('pet:bridge-connected'),
  nativeRegion: process.platform === 'win32',
  inputRegion: (revision,mode,rects) => ipcRenderer.send('pet:input-region',revision,mode,rects),
  cursorHit: (ticket,hit) => ipcRenderer.send('pet:cursor-hit',ticket,hit),
  onCursor: fn => {
    const listener = (_event,ticket,x,y) => fn(ticket,x,y);
    ipcRenderer.on('pet:cursor',listener);
    return () => ipcRenderer.removeListener('pet:cursor',listener);
  },
  /** 订阅主进程菜单动作：{type, value?}。 */
  onAction: (fn) => {
    const listener = (_event, action) => fn(action);
    ipcRenderer.on('pet:action', listener);
    return () => ipcRenderer.removeListener('pet:action', listener);
  },
};
// 仅隔离 E2E（显式环境变量）允许点击真实右键菜单模板里的条目；生产默认不暴露任何测试入口。
if (process.env.WHALE_DESKTOP_TEST_MENU === '1') {
  desktopApi.testMenuClick = (labels) => ipcRenderer.invoke('pet:test-menu-click', labels);
}
contextBridge.exposeInMainWorld('whaleDesktop', desktopApi);
