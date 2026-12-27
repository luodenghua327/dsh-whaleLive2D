# 鲸鱼娘 · Windows 桌面透明置顶悬浮窗

独立于网页演示页的桌面悬浮窗（Electron，本地离线运行，不联网）：

- **透明无边框、默认置顶**：窗口背景透明，只显示鲸鱼娘角色。
- **自由拖动**：左键按住角色拖动即可移动整个窗口；整个头部始终完整留在当前屏幕工作区内，身体/裙摆/尾巴可被屏幕边缘自然裁切。松手后停留，位置自动记住。
- **透明区域点击穿透**：鼠标不在角色实体像素上时窗口不吃桌面点击，移到角色上时恢复正常交互（可拖动、右键菜单）；拖动过程中保持捕获。
- **轻点头部回弹**：保留原插件的头部点击挤压回弹效果（移动超过 4px 才算拖动窗口）。
- **呆毛和尾巴**在正面分层时可以分别轻点或揪住。轻点只扭动对应部位。拖动呆毛时会睁眼、张嘴冒汗，提尾巴时会脸红、眯眼、抿出波浪嘴。
- **右键原生菜单**：
  - 置顶显示（开关）
  - 对话气泡（默认开启，仅在本插件启动的桌宠上可用）
  - 分层惯性（默认关闭，独立启动也可用）
  - 表情 / 动作 / 视角 / 姿态动画。选择动作或姿态预设时播放一次，播完自动回到原视角和表情下的待机。再次点击同一预设会从头重播，也可以选择「停止姿态动画」提前结束。
  - 大小（小 280 / 中 360 / 大 450 宽）
  - 回到右下角
  - 重置角色
  - 退出
- **不占任务栏**；单实例运行，重复启动会唤回已有窗口。
- 窗口位置、置顶状态、大小、气泡和分层惯性开关保存在用户数据目录 `desktop-state.json`（`%APPDATA%\dsh-whale-live2d-desktop`）。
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

## 试用对话气泡

使用 DSH 自动拉起的桌宠，或在 DSH 的鲸鱼挂件中点「启动桌宠」。如果已经独立运行，请先从那个窗口右键退出。单独双击 `start.cmd` 可以体验鼠标互动，无法接收对话内容。

思考时约每 2.4 秒换一个随机中文短词。助手的可见回复通过专用进程通道持续更新，显示最新三行。气泡约在回复完成 5.5 秒后消失，超过 90 秒没有活动也会收起。气泡窗口不获取焦点，鼠标可穿透。它会跟随头部，靠近屏幕顶边时优先移到侧面。

右键取消「对话气泡」会立即关闭气泡并断开文字传送。再次开启后从下一次回复开始显示。气泡不读取推理正文，不展示工具参数或子任务消息。正文只在内存中短暂保留，气泡功能不将其写进状态文件、日志、URL 或控制桥。

## 揪住呆毛或尾巴

按住左键移动超过 4 像素，鲸鱼娘会绕抓点摆动。停住鼠标后身体继续往返，长发中段和发梢先后跟上。松手后的回摆会在约 2.8 秒内逐渐停止。牵引表情会提前结束，恢复控制器最新的表情。

快速拖动、突然加速和反复换向时，摆动和滑行会自动收小。勾选右键菜单里的「分层惯性」，可让腰身、整条裙子和腿脚以不同节奏摆动。裙腰跟着上衣，围裙随裙面摆，花边稍后折返。松尾时双脚先收稳，裙子继续轻晃。重置角色保留开关。Canvas 2D 兼容模式下，腿鞋共用一个变换，布料弯曲会简化。

提尾巴时，身体可以摆过水平，停稳后约倾斜 76°。松手瞬间改绕重心回正，约三分之一秒后用双脚支撑余下的摆动。快速甩动会让落点顺势移一小段。桌宠会记住落脚位置，临时扩大的透明窗口随即收回。

直立时，屏幕底边会限制这次松手带来的额外下落。手动拖到屏幕外的部分仍允许裁切。靠近边缘时优先让头部留在工作区内，指针可能越过抓点。已有的整体旋转会保留，落脚方向也随之旋转。

正面分层按当前变形后的贴图判定点击位置，透明处和被头发遮住的尾巴不响应牵引。整张姿态图、其它视角、转身动作和原分层对照模式保留普通拖动。扩窗只给摆动留出透明空间，保持角色大小。窗口缓冲层跟随拖动，回摆结束再收回临时空间。

## 右键菜单播放

六个内置预设共用待机时的缩放倍率和躯干支点。小、中、大三档切换时，动作跟随当前档位。蓄力、起跳、探头和瞬移仍保留各自的大小变化。靠近屏幕边缘时，桌宠会按整段动作的头部活动范围临时调整位置。

中档待机窗口为 360×640，预设播放时会临时扩展为 600×720，四周增加透明空间以容纳横移和翻转。整体旋转仍绕原头部中心，百分比位移仍按 360×640 计算。退出预设后恢复基础窗口，临时扩展的尺寸不会写入设置。自定义动作继续按原画布构图播放。

桌面组件 0.1.2 中，右键「姿态动画」会覆盖预设自带的循环开关，按片段实际进度结束播放。结束后释放整图，继续原来的呼吸和眨眼设置。切换预设、手动停止、重置和来自控制桥的新动画都会取消旧动画的结束处理。网页动画室和 MCP 的循环、暂停和末帧行为保持原样。

右键菜单回放由离线页面与桌面逻辑保证；原 lfai 工程的 `work\w8-live2d` 端到端脚本（如 `electron-menu-playback.mjs`）未随本仓库发布。

## 瞬时旋转与复位

- [`stage.mjs`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/desktop/stage.mjs) 从正面头部框推导旋转中心。主进程根据最新视角、姿态和角度计算画布及头部外接框，先把头部限制在工作区内，再对角色窗口执行至多一次 `setBounds`。拖动时暂缓更新，松手后再应用最新目标。
- [`pet.html`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/desktop/pet.html) 在进入或退出预设时立即调整画布留白，按当前支点摆放角色。视口与目标尺寸匹配时再应用新窗口布局和角度。[`preload.cjs`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/desktop/preload.cjs) 回报布局序号，过期回报无法覆盖当前画面。透明像素命中测试采用正在显示的角度和留白。
- Windows 的透明窗口可能先显示旧表面，再收到新一帧。[`rotation-buffer.mjs`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/desktop/rotation-buffer.mjs) 使用一个不接收输入的原生 `BaseWindow` 和 `ImageView`。缓冲窗口覆盖前后位置的并集，转动时保持固定，等新帧绘制完成再交还角色窗口。仅在切换时读取角色页面的透明图像，图像只在内存中使用。无需额外渲染进程或 npm 依赖。
- 纯平移直接移窗。旋转涉及移窗或尺寸变化时，画面会比直接移窗多等几个刷新周期。连发期间合并待处理的指令，保留最终角度。任一抓帧或绘制回报超过 500 毫秒会恢复主窗口并退回直接布局，此时仍可能看到原生窗口重绘。
- 更新时需先从旧悬浮窗右键菜单选择「退出」，再运行 [`start.cmd`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/desktop/start.cmd)。单实例模式下直接重复启动只会唤回旧窗口。

## 本地回归

本仓库自带 `test/` 单测（`node --test test/*.test.mjs`，含桌面舞台 [`test/desktop-stage.test.mjs`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/test/desktop-stage.test.mjs)）。原 lfai 工程的 `work\w8-live2d` 端到端脚本（`electron-mcp-e2e.mjs`、`electron-rotation-frames.mjs`、`electron-menu-playback.mjs` 等，CDP / Electron 像素级）未随本仓库发布；这些脚本需要 Windows 可见桌面、Pillow/NumPy 与 `WHALE_TEST_PYTHON`，会在 `work\w8-live2d\rotation-check` 留下截图证据，需要时请到原工程工作目录取用。
