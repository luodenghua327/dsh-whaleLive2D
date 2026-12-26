# 鲸鱼娘 · Windows 桌面透明置顶悬浮窗

独立于网页演示页的桌面悬浮窗（Electron，本地离线运行，不联网）：

- **透明无边框、默认置顶**：窗口背景透明，只显示鲸鱼娘角色。
- **自由拖动**：左键按住角色拖动即可移动整个窗口；整个头部始终完整留在当前屏幕工作区内，身体/裙摆/尾巴可被屏幕边缘自然裁切。松手后停留，位置自动记住。
- **透明区域点击穿透**：鼠标不在角色实体像素上时窗口不吃桌面点击，移到角色上时恢复正常交互（可拖动、右键菜单）；拖动过程中保持捕获。
- **轻点头部回弹**：保留原插件的头部点击挤压回弹效果（移动超过 4px 才算拖动窗口）。
- **右键原生菜单**：
  - 置顶显示（开关）
  - 表情 / 动作 / 视角 / 姿态动画。选择动作或姿态预设时播放一次，播完自动回到原视角和表情下的待机。再次点击同一预设会从头重播，也可以选择「停止姿态动画」提前结束。
  - 大小（小 280 / 中 360 / 大 450 宽）
  - 回到右下角
  - 重置角色
  - 退出
- **不占任务栏**；单实例运行，重复启动会唤回已有窗口。
- 窗口位置、置顶状态、大小保存在用户数据目录 `desktop-state.json`（`%APPDATA%\dsh-whale-live2d-desktop`）。
- **MCP / 控制桥联动**：默认连接本机控制桥 `http://127.0.0.1:8765`（`--bridge <url>` 覆盖，`--no-bridge` 关闭）。启动 `node scripts/serve-demo.mjs 8765` 与 `node mcp/server.mjs --bridge http://127.0.0.1:8765` 后，聊天 AI 可调用 `whale_set_transform` / `whale_nudge_transform` / `whale_reset_transform` 对整个画面做实时位移与旋转：桌面以**头部锚点**为旋转中心，旋转时透明窗口自动扩大到刚好容纳旋转后的整张画布（例如 360×640 旋转 90° 为 640×360、135° 约 708×708），画布保持基础尺寸只做 CSS 旋转，所以身体不再被小悬浮窗边缘裁切、只有屏幕边界会裁切；x/y 百分比位移改为移动整个窗口；头部外接框始终夹在屏幕工作区内。也可调用 `whale_play_motion` / `whale_play_sequence` 播放预制动画；SSE 状态同步到悬浮窗。测试可用环境变量 `WHALE_DESKTOP_USER_DATA` 指定独立 userData 目录，避免与常驻实例冲突。

## 启动

双击 [`start.cmd`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/desktop/start.cmd)；或在当前目录执行：

```powershell
npm start
```

首次运行 [`start.cmd`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/desktop/start.cmd) 会自动直连下载 Electron 官方 ZIP 并解压（0.2.1 起不依赖 npm；需要网络，约 150 MB、解压后约 360 MB；之后完全离线）。也可在插件根目录执行：

```powershell
npm --prefix desktop start
```

## 说明

- 桌面悬浮窗是可选能力；插件核心（`src/`、`runtime/`、`demo/`）仍为零 npm 依赖。
- 依赖仅为 Electron（MIT）；鲸鱼娘素材按插件根 [`LICENSE`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/LICENSE)/[`LICENSE-ASSETS.md`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/LICENSE-ASSETS.md) 为 MIT 开源（素材为作者本人用 AI 绘制并补全，作者确认；非官方、与 DeepSeek 官方无关）。

## 右键菜单播放

桌面组件 0.1.2 中，右键「姿态动画」会覆盖预设自带的循环开关，按片段实际进度结束播放。结束后释放整图，继续原来的呼吸和眨眼设置。切换预设、手动停止、重置和来自控制桥的新动画都会取消旧动画的结束处理。网页动画室和 MCP 的循环、暂停和末帧行为保持原样。

右键菜单回放由离线页面与桌面逻辑保证；原 lfai 工程的 `work\w8-live2d` 端到端脚本（如 `electron-menu-playback.mjs`）未随本仓库发布。

## 瞬时旋转与复位

- [`stage.mjs`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/desktop/stage.mjs) 从正面头部框推导旋转中心。主进程根据最新视角、姿态和角度计算画布及头部外接框，先把头部限制在工作区内，再对角色窗口执行至多一次 `setBounds`。拖动时暂缓更新，松手后再应用最新目标。
- [`pet.html`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/desktop/pet.html) 只在窗口尺寸与目标匹配时同步更新画布偏移、大小和角度。回报的布局序号由 [`preload.cjs`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/desktop/preload.cjs) 校验，过期回报无法覆盖当前画面。透明像素命中测试采用正在显示的角度。
- Windows 的透明窗口可能先显示旧表面，再收到新一帧。[`rotation-buffer.mjs`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/desktop/rotation-buffer.mjs) 使用一个不接收输入的原生 `BaseWindow` 和 `ImageView`。缓冲窗口覆盖前后位置的并集，转动时保持固定，等新帧绘制完成再交还角色窗口。仅在切换时读取角色页面的透明图像，图像只在内存中使用。无需额外渲染进程或 npm 依赖。
- 纯平移直接移窗。旋转涉及移窗或尺寸变化时，画面会比直接移窗多等几个刷新周期。连发期间合并待处理的指令，保留最终角度。任一抓帧或绘制回报超过 500 毫秒会恢复主窗口并退回直接布局，此时仍可能看到原生窗口重绘。
- 更新时需先从旧悬浮窗右键菜单选择「退出」，再运行 [`start.cmd`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/desktop/start.cmd)。单实例模式下直接重复启动只会唤回旧窗口。

## 本地回归

本仓库自带 `test/` 单测（`node --test test/*.test.mjs`，含桌面舞台 [`test/desktop-stage.test.mjs`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/test/desktop-stage.test.mjs)）。原 lfai 工程的 `work\w8-live2d` 端到端脚本（`electron-mcp-e2e.mjs`、`electron-rotation-frames.mjs`、`electron-menu-playback.mjs` 等，CDP / Electron 像素级）未随本仓库发布；这些脚本需要 Windows 可见桌面、Pillow/NumPy 与 `WHALE_TEST_PYTHON`，会在 `work\w8-live2d\rotation-check` 留下截图证据，需要时请到原工程工作目录取用。
