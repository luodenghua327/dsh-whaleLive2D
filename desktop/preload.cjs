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

contextBridge.exposeInMainWorld('whaleDesktop', {
  /** 页面加载完成：把菜单数据（表情/动作/视角/姿态预设）和当前状态交给主进程构建右键菜单。 */
  ready: (payload) => ipcRenderer.send('pet:ready', payload),
  /** 菜单打开前汇报当前角色状态（用于菜单勾选）。 */
  reportState: (state) => ipcRenderer.send('pet:state', state),
  /** 右键：请求主进程弹出原生菜单。 */
  openMenu: () => ipcRenderer.send('pet:open-menu'),
  /** 左键拖动窗口：指针移动超过阈值后开始，松开结束。 */
  dragStart: (info) => ipcRenderer.send('pet:drag-start', info),
  dragEnd: () => ipcRenderer.send('pet:drag-end'),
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
  /** 透明区点击穿透开关（true=鼠标穿透到桌面，false=角色区域正常接收拖动/右键）。 */
  setIgnoreMouse: (ignore) => ipcRenderer.send('pet:ignore-mouse', Boolean(ignore)),
  /** 订阅主进程菜单动作：{type, value?}。 */
  onAction: (fn) => {
    const listener = (_event, action) => fn(action);
    ipcRenderer.on('pet:action', listener);
    return () => ipcRenderer.removeListener('pet:action', listener);
  },
});
