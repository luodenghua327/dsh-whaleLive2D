# DeepSeek 鲸鱼娘 Q 版分层木偶 · 0.2.4

插件基于用户提供的鲸鱼娘 v6 同人素材，可在本机预览分层呼吸、检查补画、编辑单图动作，或从插件接口控制角色。

正面木偶使用 WebGL 2 和 Canvas 2D，独立运行，无需 Cubism Editor 或 SDK。包内无 `.moc3` 及 `.model3.json`。本插件为非官方社区同人作品（与 DeepSeek 官方无关），代码与素材均按 MIT License 开源，详见 [LICENSE](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/LICENSE) 与 [LICENSE-ASSETS.md](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/LICENSE-ASSETS.md)。

## 0.2.4 新增：对话气泡、鼠标牵引、分层惯性、预设大小与主动互动

基于 0.2.3 的发布树继续开发，DSH 适配（`dsh.bundle` 组合包层、DSH 右下角 🐳 挂件、控制桥、Electron 外部缓存安装与自动启动、安全栅栏）全部保留；新增功能：

- **对话气泡**：桌宠随对话显示白底蓝边气泡（思考中显示本地随机短词；回复中滚动显示最新三行）；只走父子进程私有通道，不经控制桥/网页传输，不记录正文，右键可关。
- **鼠标牵引**：正面分层下轻点或按住拖动呆毛/尾鳍，角色绕抓点摆动、回弹与落地；贴边时优先保留头部。
- **分层惯性**（可选，默认关）：整条裙子从裙腰到花边、腿脚按不同节奏跟摆，围裙随裙面弯曲；桌宠会记住选择。
- **预设动作与待机大小对齐**：六个内置预设按当前待机大小起步并收尾回同一倍率。
- **主动互动指引**：DSH 主对话能使用本插件工具时，通过 `systemPrompt.section` 注入“按回复语气选表情/短动作、尊重用户保持姿势”的短指引；不读取对话正文、不含实时状态；停用插件或工具被隐藏时自动撤下。
- 验证：源码与解包 `npm test` 各 140/140；开发版 Harness 0.2.2-rc.5 / Cordis 4.1.0 的互动指引 24/24、气泡 28/28；Electron 45.8.2 在 100% / 125% / 150% 缩放下完成牵引、落地、开关与预设检查；网页 14/14、离线互动页 53/53、快拖录制 14/14、局部渲染 29/29。测量与边界见 `归档清单-DSH鲸鱼娘分层惯性-2026-12-27.md` 与下文“验证记录”。

## 对话气泡与鼠标互动

让插件自动启动 Windows 桌宠，或在 DSH 右下角的鲸鱼挂件里点「启动桌宠」。对话时，白底蓝边的气泡会跟着头部移动。右键「对话气泡」可以随时关闭，再次启动时会沿用这一选择。共享屏幕前可以先关掉气泡。

- **思考中**会轮换「找线索」「理清思路」等本地短词。它们是随机提示，插件不读取推理正文，也不需要模型多生成一段说明。
- **回复中**显示助手正在输出的可见文字，长回复自动滚到最新三行。回复完成约 5.5 秒后淡出。多段对话同时进行时，最近开始的主对话接管气泡。子任务、工具参数和用户输入不会单独送到气泡。
- **隐私与连接**。气泡默认开启。插件仅通过父子进程之间的私有通道发送显示内容，气泡功能不记录正文，也不经控制桥、MCP 或网页传输。独立双击桌宠启动脚本时没有这条通道，右键开关会置灰。网页主演示页的「试播对话气泡」使用示例文字。

在桌宠或网页主演示页切回**正面分层**，对准露出的呆毛或尾鳍试试。按住左键移动超过 4 像素才会触发牵引。

| 部位 | 轻点 | 按住拖动 |
|---|---|---|
| 头顶呆毛 | 发梢弯曲后弹回 | 身体像吊在呆毛下一样左右摆，睁大眼睛、张嘴冒汗 |
| 右侧尾巴 | 尾鳍甩动后回弹 | 尾巴带着身体侧倾，脸红、眯眼，嘴巴变成波浪形 |

左右甩动呆毛后停住鼠标，身体还会来回摆几次。发根贴住头部，发束中段和发梢依次跟上。网页主演示页的「发梢摆动」调到 0 可关闭这层跟随。松手后的回摆逐渐减弱，约 2.8 秒结束，期间可以换抓另一处。

快拖、突然加速或反复换向时，身体摆幅和松手后的滑行会逐渐受到限制。普通慢拖仍然跟手。这个调整一直生效。

**分层惯性**默认关闭。在桌宠右键菜单或网页主演示页的「正面待机」中勾选后，腰身先动，整条裙子从裙腰到花边依次跟上，围裙贴着裙面一起摆。双脚有自己的节奏，落地站稳后裙子还能再晃几下。桌宠会记住选择，网页只在当前页面生效。重置角色保留此选项。Canvas 2D 兼容模式下，布料弯曲和腿部动作会简化。

提起尾巴时身体会大幅侧倾，静止悬挂约 76°。松开后，身体先绕重心回正，再以双脚为支点晃几下。停稳再松手时，脚落在离手时的重心下方。甩出去时会顺着力道滑一小段。贴边时优先保留完整头部。

两种牵引表情只在本地临时显示，结束后恢复控制器最新的表情和口型。点脸仍会全身回弹。侧面、背面、整图转身或单图姿态序列播放时，鼠标沿用普通点击和拖动。

## 预设动作与待机大小

桌宠和网页演示页的六个内置预设都按当前待机大小起步，收尾时回到同一倍率。原地转身、蹦跳回身等动作保留下蹲、跳跃、转圈和靠近镜头时的相对缩放。切到单张姿态图时，呆毛和裙摆的轮廓可能与呼吸中的分层形象略有不同。

桌面右键选择预设只播放一次，结束后恢复原视角和表情。AI、MCP 和网页继续按各自的循环设置播放。姿态动画室与导入的自定义关键帧保留原有构图和缩放值。

## 0.2.3 修复：热更新时控制桥端口回收与顺延

- 插件禁用 / 重载 / 升级时**关闭本实例的控制桥**。0.2.0–0.2.2 热更新后旧实例的桥会继续占着 `8765` 并持有旧的控制器：新实例绑不上端口、桌宠连到的还是旧桥 → **AI 指令不同步**（0.2.2 首次热更新即会遇到）。
- 控制桥端口被占用时自动**顺延**（`8765` → `8766` …，最多 +9；`bridgePort: 0` 由系统分配、不回退）；桌宠与挂件按实际端口连接，热更新后即使旧桥尚未释放，新实例也能立刻工作（挂件里显示实际端口）。
- 已验证：`test/bridge-fence.test.mjs` F11（关闭后同端口复用 + EADDRINUSE 顺延）；`npm test` 97/97。升级 0.2.3 后**重启一次 DSH** 可让旧桥彻底释放、端口回到 8765。

## 0.2.2 修复：Electron 移出插件目录（解决 DSH 更新/卸载卡死与“安装超时”）

- 根因：插件把 Electron 装在 `desktop/node_modules` 里（Electron 自带约 110 KB 的 `default_app.asar`）。DSH 内置的 Electron 运行时跑 pnpm 时，`fs` 会把任何 `*.asar` 当虚拟目录并**锁住该文件直到进程结束**（Electron 45 在 Windows 上的已知行为）；pnpm v11 的 `fs.rm` 在 Windows 上重试没有固定上限 → `pnpm remove` / 更新时删不掉 `.asar` → 卡死 → DSH 约 5 分钟后报“安装超时”。
- 修复：Electron 改安装到用户缓存目录 `%LOCALAPPDATA%\dsh-whale-live2d\electron`（`WHALE_ELECTRON_DIR` 可覆盖），**插件目录不再含 `.asar`**；[`desktop/install-electron.mjs`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/desktop/install-electron.mjs) 支持 `--target` / `--run`；`desktop/package.json` 用 `electronVersion` 指定版本（45.8.2），`start` 与 [`desktop/start.cmd`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/desktop/start.cmd) 走安装器 `--run`。
- 升级：从 0.2.0 / 0.2.1 升到 0.2.2 时，外部 Electron 就绪后插件首次加载会用 `rmdir` 清掉旧的 `desktop/node_modules`（只尝试一次，失败不影响使用，也不会再挡住 pnpm 更新）；已装好的外部 Electron 直接复用。
- 若你已在旧版上遇到“安装超时”：结束卡住的 pnpm 进程，删掉 `profiles\<profile>\node_modules\dsh-whale-live2d`，再装 `dsh-whale-live2d@0.2.2`（或在重开 DSH 后于插件页添加 `dsh-whale-live2d@0.2.2`）。
- 实测（2026-12-26 晚）：临时目录直连安装外部 Electron（151.3 MB / 32 s / 解压 357.7 MB）；`start()`/`stop()` 真实外部 electron 拉起与停止；`npm test` 96/96（新增 M12 旧目录清理、E1–E4 安装器）。

## 0.2.1 修复：Electron 安装改为直连下载（不再依赖 npm）

- 0.2.0 的桌面组件安装走 `npm install`，而 `desktop/package-lock.json` 的 `resolved` 指向 npmmirror；本机 npm registry 不是 npmmirror 时，npm 12 会把它们当“remote 包”拒绝（`Fetching packages of type "remote" have been disabled`）→ 改为**直连下载 Electron 官方 ZIP 并解压**（`desktop/install-electron.mjs`），**不再依赖 npm、不再带 lockfile**。
- 下载源自动回退：`npmmirror.com/mirrors/electron` → `registry.npmmirror.com/-/binary/electron` → `github.com/electron/electron/releases/download`；`WHALE_ELECTRON_MIRROR` 可指定自定义源。ZIP 约 150 MB、解压后约 360 MB（1–3 分钟），挂件会显示下载百分比。
- 已安装的桌面组件（`desktop/node_modules/electron/dist/electron.exe` 存在）直接复用；挂件「启动桌宠」、`desktop/start.cmd`、`npm --prefix desktop start` 走同一安装器。`desktop/package-lock.json` 已移除，`files` 白名单加入 `desktop/install-electron.mjs`。
- 实测（2026-12-26 本机）：临时桌面目录从 npmmirror 下载 `electron-v45.8.2-win32-x64.zip` 151.3 MB / 32.3 s → 解压 357.7 MB → `electron.exe` 可运行；`npm test` 95/95。

## 0.2.0 DSH 界面挂件 + 自动启动桌宠（零配置）

启用插件后，DSH 页面**右下角会出现 🐳 按钮**（注入式浮动挂件，仿 dsh-whale-widget 的注入方式；Web 与桌面端都生效）。点开即可：

- 看到 **桌宠** 与 **控制桥** 状态；按钮：**启动桌宠 / 停止桌宠 / 打开演示页 / 刷新**。
- **无需写任何配置**：控制桥默认开在 `127.0.0.1:8765`；Windows 上启用插件后**自动启动桌面悬浮窗**——若本机还没有 Electron，0.2.1 起首次会自动直连下载 Electron 官方 ZIP 并解压（约 150 MB、解压后约 360 MB，不依赖 npm；可用 `WHALE_ELECTRON_MIRROR` 覆盖镜像；之后离线可用）。桌宠默认连本机控制桥，AI 的表情/视角/动作/位移指令会实时同步到桌面角色。
- 桌宠已运行（例如你已手动用 [`desktop/start.cmd`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/desktop/start.cmd) 启动）时不会重复拉起；插件停用/宿主退出时只关闭本插件拉起或接管的桌宠，不动外部手动启动的。
- 想关掉自动启动：在 profile 的 [`cordis.patch.yml`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/cordis.patch.yml) 里覆盖本插件行 `config: { autoStartDesktop: false }`；临时全关设环境变量 `WHALE_DESKTOP_DISABLE=1`。桥端口/主机可用同处 `bridgePort` / `bridgeHost` 覆盖（`bridgePort: 0` 随机，`false` / `null` 关闭；环境变量 `DSH_WHALE_BRIDGE_PORT` 也可）。
- 挂件不保存配置、不写用户数据；所有操作走宿主路由 `/dsh-whale-live2d/api/*`（Host 回环/受信 + 跨站拒绝 + 写操作仅回环，见 [安全说明](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/README.md#安全说明)）。

## 0.1.9 文档与链接修复

README 与随包文档里的文件、图片与锚点引用全部改为绝对 GitHub 链接（在 GitHub、npm 包页、DSH 详情页 / dshmarket 等渲染处都可点击；0.1.8 在 npm 包页上的相对链接会 404）。「目录」改为可点击列表，截图表格补上源文件链接，正文里的文件名、脚本名也都成了链接。功能、素材与运行行为与 0.1.8 相同。

## 0.1.8 桌面右键菜单单次播放

右键选择「姿态动画」中的预设后只播放一遍，随后恢复之前的视角、表情和待机状态。再次选择可以重播。网页动画室和 MCP 仍按各自的循环选项播放。

## 0.1.7 桌面瞬时旋转

Windows 悬浮窗现在先按新角度计算头部边界，再一次调整位置和大小。切换时用同一个透明缓冲层显示前后两幅完整画面，避免旧画面被新窗口裁断。仍绕头部旋转，复位后回到原有位置和尺寸。连续发送指令时会合并尚未显示的中间目标。详见 [桌面组件说明](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/desktop/README.md)。

## 0.1.6 点头部，全身回弹

双击 [待机与补画.html](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/demo/待机与补画.html)，用鼠标左键点鲸鱼娘的头发顶部或脸。她会以脚底为支点，全身一起压扁、略微撑宽，再向上轻弹一次。动作约 0.29 秒，连点时从当前形状继续，松开或移出画面都能自动恢复。点身体、尾巴或透明处不会触发。

![点头部后全身压下、回弹和恢复的四帧](https://github.com/luodenghua327/dsh-whaleLive2D/raw/main/demo/screenshots/14_head_press.png)

主页面的 11 个视角和单图播放都支持点击，原有姿态、表情、呼吸、播放进度和暂停状态保持不变。独立预览的并排对比会同时展示两侧的反应。单层检查及新版隐藏头部时不触发该角色的点击。姿态动画室保留拖动编辑操作。

按下时用 68 毫秒将全身高度压到 88%，再用 220 毫秒回弹。通常宽度增至 105%，俯仰视角和高幅度摆尾时会减少横向扩张，防止尾尖超出画面。交互仅影响当前页面的绘制，不写入动作文件。时间和点击范围见 [`runtime/head-press.mjs`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/runtime/head-press.mjs)。

头部按压的动作与手感参考自 [dsh-whale-widget](https://github.com/MeteorNOX/DeepSeek-Balance-Whale-Widget)（MIT），参数与出处说明见 [致谢与出处](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/README.md#致谢与出处)。

## 0.1.5 正面待机与美术补画

**双击 [待机与补画.html](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/demo/待机与补画.html)** 即可离线预览。默认正面会自动呼吸，18 秒内有 4 次略有差别的起伏、5 次眨眼。肩胸先抬起，手腕、袖口和发梢稍晚跟上。脚底保持原位，只有跳跃等主动动作会带动脚底。可以边播放边切换表情、转头、点头或挥手。

1. 点 **并排对比**，左边为原分层，右边为补画后。两侧共用眨眼时刻、表情与动作指令。点 **头发** 看发根、发梢与刘海投影，点 **手和袖口** 看手掌、袖口及胸针。
2. 点 **移开刘海** 或 **查看脸底** 检查额头和眼眶下的肤色。点 **移开双手** 看袖口，点 **移开双袖** 看肩带、领口和上衣，点 **移开围裙** 看裙褶。**查看后发** 会临时隐藏前发、脸和装饰。并排时只移开右边的遮挡物。
3. **单层查看** 可选 23 张补画贴图。单层的 **保存原图层** 提供未变形的透明 PNG，原点和尺寸见下拉框下方。组合模式的 **保存透明图** 保存当前取景，背景不进图。按 **显示全部** 恢复遮挡，按 **复位** 恢复默认并继续播放。
4. 拖动时间条可暂停在一帧，速度可降到 ¼ 倍。呼吸幅度设为 0 会停住自主摆动，自动眨眼和说话有各自的开关。发梢、手腕和尾鳍可分别调到 0–150%，0 表示关闭该部位额外的摆动，仍保留身体带动和手动动作。

![原分层与补画后的待机对比](https://github.com/luodenghua327/dsh-whaleLive2D/raw/main/demo/screenshots/12_idle_compare.png)

正面默认优先用 WebGL 2 对各个部件做局部网格形变。设备不支持或图形上下文丢失时，自动用 Canvas 2D 对同一套补画做逐层变换，弯曲细节会减少。补画素材缺失时，插件主页面会退回原分层。独立的补画检查页会提示素材不完整。

补画依据已有轮廓、阴影和颜色推绘。详情见 [素材清单与分层稿导出方法](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/ASSETS.md) 和 [12 个表情](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/demo/screenshots/11_idle_expressions.png)。这套分层仅用于正面木偶。其余 10 个视角仍为整图。播放下方单图动作时，包括正面在内，每一帧仍只使用所选的那张图。

```js
// whale 为 createWhaleLive2d() 的返回值。默认已开启正面待机。
whale.setIdle(true);
whale.setParams({ breath: 0.85, hairSway: 1.2, handSway: 0.8, tailSway: 1 });
```

修改贴图、模型、待机页面或渲染器后，用 `npm run build:idle` 重建离线预览。启动 `npm run demo` 后，`/demo/idle.html` 使用本地源文件，主页面可用 `/?rig=classic` 对照原分层。

## 0.1.4 单图姿态动画

**解压后双击 [姿态动画室.html](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/demo/姿态动画室.html)**。11 张姿态图和动作设置都装在这一个文件里。可以单独复制到本机其他目录，用最新版 Edge 或 Chrome 离线打开，无需安装软件或启动服务。

### 先看一段完整动作

点 **串联动作 → 载入六连演示**，再点 **预览** 放大观看。空格或点击放大的画面可以暂停、继续，按 Esc 回到编辑器。[六连演示 JSON](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/demo/sequences/showcase.json) 含 84 个关键帧，时间轴长 18.385 秒。载入演示会替换当前动作，可撤销。

| 播放顺序 | 预设 | 适合观察的细节 |
|---|---|---|
| 1 | 探头问好 `hello` | 左右探身，低头蓄力，抬头靠近镜头 |
| 2 | 蹦跳回身 `hop` | 先收身，再沿弧线跃起，回程从侧面转到背面 |
| 3 | 原地转身 `pirouette` | 依次切换斜身、侧面、侧背和背面 |
| 4 | 闪现捉迷藏 `flash` | 先缩小，到点瞬移到另一侧，再放大 |
| 5 | 空中翻转 `tumble` | 腾空时顺时针翻转一周，落地后回位 |
| 6 | 起伏漂游 `drift` | 沿缓弧上下移动，配合侧身与倾斜 |

![姿态动画室界面](https://github.com/luodenghua327/dsh-whaleLive2D/raw/main/demo/screenshots/10_pose_studio.png)

### 编排自己的动作

1. 选中上方预设即可播放，也可点 **新建** 从一帧正面开始。点击帧卡片选帧，双击更换姿态。用 **插入帧** 或 **复制帧** 在当前帧后面加一帧。拖动卡片或点前移、后移调整顺序。
2. 拖动舞台上的角色调整位置。滚轮缩放，Shift 加滚轮旋转。右侧也可以直接输入精确值。打开 **轨迹** 可以看到移动路径，橙色虚线标记瞬移或整帧跳切。手机上的帧属性在时间轴下方。
3. 设定当前帧的时长。要每 120 毫秒换一次图，就填入 `120` 再点 **统一帧长**。也可以让蓄力、起跳、落地各有不同的停留时间。倍速作用于整段动作，时间轴显示原始时长。
4. 选择从本帧到下一帧的过渡方式。**位置瞬移** 会让位置在换图时跳到下一点，缩放和角度仍会逐渐变化。**定住后切换** 会让位置、大小、角度和图片一起在边界切换。做单图连续运动时，让连续两帧使用同一张图，给后一帧设置不同的位置或角度。
5. **串联动作** 可在末尾追加预设，或用 **追加动作文件** 接上自己保存的 JSON。保留各帧的时长和变换，整段沿用当前的倍速和循环开关。串联时对齐等价角度，避免在空翻之后多转一圈。顶部 **导入** 会整体替换当前动作。
6. 空格播放或暂停，左右方向键逐帧查看，Delete 删除帧。Ctrl+Z 撤销，Ctrl+Shift+Z 重做，Ctrl+S 保存动作文件。浏览器允许时会在本机保存最近一份草稿。更换浏览器、移动 HTML 或清理浏览数据前，请导出 JSON 备份。

### 导出和回放

- **动作文件 JSON** 保存关键帧与播放设置，使用已有姿态 ID，不包含图片和舞台背景。可以回到动画室继续编辑，也可以在原插件演示页点 **播放动作文件 · JSON**。导入上限为 1 MB。
- **当前画面 PNG** 保存 1600 × 1000 画面，不含轨迹和辅助线。选棋盘格背景可以得到透明图。
- **录制一遍** 按当前倍速从头录制一遍无声视频。请将页面保持在前台，切到后台会取消录制。支持录制的浏览器会按可用格式保存 WebM 或 MP4。透明背景录制时使用白底。实时录制受浏览器帧率影响。
- 插件页面点 **返回木偶** 可恢复原来的分层表情和口型。在单图动作中，连正面也使用 [`assets/views/front.png`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/assets/views/front.png)。每个时刻只绘制一张完整姿态图，图片和镜像在换帧时切换。两张图之间只对整体位置、角度和缩放做连续变换，原图中的五官与四肢保持原样。

### 关键帧参数

每个动作有 1–240 个关键帧。每帧的数值表示该帧起点，时长决定何时换到下一张图。单次播放在末帧停住，循环播放由末帧衔接首帧。自定义动作默认单次播放，六个预设默认循环。

| 参数 | 含义 |
|---|---|
| `view` | 必填，取自 `listViews()` 的姿态 ID |
| `duration` | 16–60000 的整数，单位为毫秒，省略时为 350 |
| `x`、`y` | 以舞台中心为原点，按宽度、高度的百分比偏移，均为 −150 到 150，向右和向下为正 |
| `scale` | 0.05–5 倍，默认 1 |
| `rotation` | −3600° 到 3600°，顺时针为正。显式关键帧 0° → 360° 会转满一圈，0° → −720° 会反转两圈。循环末帧自动接回首帧时取就近角度 |
| `arc` | −100 到 100，按舞台高度百分比计算。正值上抛，负值下弯，瞬移时忽略 |
| `ease` | `smooth` 平滑、`linear` 匀速、`in` 加速、`out` 减速、`step` 定住后切换 |
| `teleport`、`flip` | 分别控制到下一帧的位置瞬移和本帧的水平镜像，默认均为 false |
| `speed`、`loop` | 整段动作的倍速（0.1–4）和循环开关，放在 `frames` 数组外 |

以下动作从左边起跳，落在右边，再瞬移回中央。可以直接导入随包的 [跳过去再闪回](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/demo/sequences/jump-flash.json)，也可以把下面的内容保存为 JSON。

```json
{
  "name": "跳过去再闪回",
  "loop": true,
  "speed": 1,
  "frames": [
    { "view": "front", "duration": 320, "x": -18, "y": 4, "scale": 0.9 },
    { "view": "angle_look_down", "duration": 150, "x": -18, "y": 7, "scale": 0.8, "rotation": -6 },
    { "view": "turn_side_right", "duration": 530, "x": -18, "y": 4, "scale": 0.9, "rotation": 10, "arc": 13, "ease": "linear" },
    { "view": "turn_three_quarter_right", "duration": 180, "x": 18, "y": 4, "scale": 0.9, "rotation": -5 },
    { "view": "front", "duration": 350, "x": 18, "y": 4, "scale": 0.9, "teleport": true },
    { "view": "front", "duration": 650, "x": 0, "y": 4, "scale": 0.78 }
  ]
}
```

### 在插件里调用

```js
import { readFileSync } from 'node:fs';
import { createWhaleLive2d } from './src/index.mjs';

const whale = createWhaleLive2d();
whale.playSequence({ preset: 'hop', speed: 1.25, loop: true });
whale.pauseSequence();
whale.seekSequence(680);   // 时间轴上的毫秒位置
whale.resumeSequence();
whale.stopSequence();

const clip = JSON.parse(readFileSync('./demo/sequences/showcase.json', 'utf8'));
whale.playSequence(clip);
```

插件服务的 `getState().sequence` 提供 `position`、`duration`、`playing`、`sample` 和 `clip`。用 `sample.view` 读取正在展示的图片。停止序列、手动切换视角、启动木偶动作或复位都会退出序列。MCP 可调用 `whale_play_sequence` 并传入 `{"preset":"flash","loop":false}` 或完整的动作 JSON。暂停、继续等操作通过 `whale_invoke` 调用，例如 `{"method":"seekSequence","args":{"ms":680}}`。

修改姿态、锚点、预设、示例、时间轴或编辑器源码后，在插件目录运行 `npm run build:studio` 更新独立 HTML。用 `npm run demo` 启动服务后，可访问 `/demo/studio.html?preset=tumble&play=1`。原演示页的 `/?sequence=flash&ms=720` 会停在动作的第 720 毫秒。

## 原分层、表情与视角的制作记录

| 类别 | 内容 | 标记 |
|---|---|---|
| 素材补全 | 嘴从 Face 中分离（Face_Base + Mouth_Omega），嘴可以单独替换和开合 | 补全 |
| 素材补全 | 眼睛从脸中分离（Face_NoEyes + Eyes_Open + Eyes_Iris + Eyes_Orbit + Face_Bangs）。常态、表情眼眶和虹膜分开，刘海画在眼睛之上 | 补全 |
| 素材补全 | 默认睫毛按画面左右各一层。闭眼和开心只画闭眼线，单眼眨眼保留睁开侧的眼眶与睫毛 | 补全 |
| 素材补全 | 难过、生气、困倦和半眨眼使用独立的眼珠及眼眶图层，高光随眼珠移动，固定眼眶不会重复叠线 | 补全 |
| 素材补全 | 左右袖子拆成独立图层，并补上袖子底下的补色层，袖子摆动时不露空洞 | 补全 |
| 素材补全 | 清除 Fin_L 上多余的蓝色碎片 | 补全 |
| 新增表情 | 开心、微笑、惊讶、难过、生气、害羞、困倦、眨眼俏皮、困扰（共 9 个）；加上原有的默认、闭眼、说话，共 12 个 | 新增 |
| 视角一：大角度面对屏幕 | 仰头向上看、低头向下看、身体向左转仍面向屏幕、身体向右转仍面向屏幕（共 4 个） | 新增 |
| 视角二：整体转身 | 左前四分之三、右前四分之三、左侧、右侧、后四分之三、背面（共 6 个；正面用原有分层木偶） | 新增 |

每个素材文件的来源见 [ASSETS.md](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/ASSETS.md)。演示页里标红“新”的按钮就是新增素材。

**普通木偶模式的视角限制**　 正面是分层木偶，有待机、眨眼、视线、头发、鱼鳍、尾巴等动作。大角度和转身视角是整张静态 PNG（只有轻微的呼吸起伏），这些视角下不能切换表情、眨眼或张嘴。转身动作 `spin` 会依次切换转身视角，模拟转一圈。

## 0.1.3 眼部绘制

正面用独立的眼白、蓝色虹膜、眼眶和左右睫毛组成常态眼睛。切换为难过、生气或困倦时，整组替换为配套的眼型和虹膜。难过使用较低的双高光，生气使用较小的斜高光。上睫毛主体约 16–19 像素，侧边与下眼眶约 10–11 像素，均按原画尺寸计算。原始 Eyes.png 保留作对照。

沿用默认睁眼的表情支持自动眨眼和 eyeOpen 控制。眨眼经过三档半睁眼型，闭合量超过 0.55 后只显示闭眼线。其他表情优先使用指定眼型。眼睛始终画在刘海下方。详见 [眼部制作说明](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/ASSETS.md)。

## 目录

- [`package.json`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/package.json) — DSH 插件清单（`name: dsh-whale-live2d`；`dsh.bundle.patch`；`files` 白名单）
- [`pilosa.plugin.json`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/pilosa.plugin.json) — pilosa 客户端声明文件（plugin-templates.md 建议项；DSH 宿主忽略）
- [`src/index.mjs`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/src/index.mjs) — 插件入口 `apply(ctx, config)`；服务 `whaleLive2d`；本机控制桥
- [`src/pose-sequence.mjs`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/src/pose-sequence.mjs) — 单图姿态时间轴、变换和绘制
- [`src/controller.mjs`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/src/controller.mjs) — 控制核心 `WhaleController`（AI API 与 MCP 共用）
- [`runtime/model.json`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/runtime/model.json) — 图层、锚点、表情、视角、动作定义
- [`runtime/whale-puppet.mjs`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/runtime/whale-puppet.mjs) — 浏览器端分层木偶渲染器
- [`runtime/idle-pose.mjs`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/runtime/idle-pose.mjs) — 正面呼吸、眨眼与各部件的变换
- [`runtime/idle-rig.mjs`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/runtime/idle-rig.mjs) — WebGL 2 网格与 Canvas 2D 兼容绘制
- [`runtime/head-press.mjs`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/runtime/head-press.mjs) — 头部点击判定、全身挤压与回弹
- [`demo/待机与补画.html`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/demo/待机与补画.html) — 独立预览与图层检查
- [`scripts/build-idle.mjs`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/scripts/build-idle.mjs) — 离线待机页生成脚本
- [`mcp/server.mjs`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/mcp/server.mjs) — MCP 兜底服务（stdio，零依赖）
- [`demo/index.html`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/demo/index.html) — 本地演示页（网页容器，支持拖动角色自由移动）
- [`demo/page-drag.mjs`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/demo/page-drag.mjs) — 网页容器内拖动移动与头部边界约束（纯函数可单测）
- [`desktop/`](https://github.com/luodenghua327/dsh-whaleLive2D/tree/main/desktop) — Windows 桌面透明置顶悬浮窗（Electron 可选组件：[`main.mjs`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/desktop/main.mjs) / [`stage.mjs`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/desktop/stage.mjs) / [`rotation-buffer.mjs`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/desktop/rotation-buffer.mjs) / [`pet.html`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/desktop/pet.html) / [`preload.cjs`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/desktop/preload.cjs) / [`start.cmd`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/desktop/start.cmd)；详见 [`desktop/README.md`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/desktop/README.md)）
- [`demo/姿态动画室.html`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/demo/姿态动画室.html) — 双击即可使用的独立编辑器
- [`demo/studio.html`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/demo/studio.html) · [`demo/studio.css`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/demo/studio.css) · [`demo/studio.mjs`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/demo/studio.mjs) — 编辑器页面、样式与逻辑
- [`demo/sequences/`](https://github.com/luodenghua327/dsh-whaleLive2D/tree/main/demo/sequences) — 可导入的动作文件（[`showcase.json`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/demo/sequences/showcase.json)、[`jump-flash.json`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/demo/sequences/jump-flash.json)）
- [`scripts/build-studio.mjs`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/scripts/build-studio.mjs) — 离线编辑器生成脚本
- [`demo/screenshots/`](https://github.com/luodenghua327/dsh-whaleLive2D/tree/main/demo/screenshots) — 演示截图（见下方截图清单）
- [`scripts/serve-demo.mjs`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/scripts/serve-demo.mjs) — 启动演示与控制桥
- [`assets/`](https://github.com/luodenghua327/dsh-whaleLive2D/tree/main/assets) — 补画、原分层、表情和整图（[`assets/idle`](https://github.com/luodenghua327/dsh-whaleLive2D/tree/main/assets/idle)、[`assets/layers`](https://github.com/luodenghua327/dsh-whaleLive2D/tree/main/assets/layers)、[`assets/expr`](https://github.com/luodenghua327/dsh-whaleLive2D/tree/main/assets/expr)、[`assets/views`](https://github.com/luodenghua327/dsh-whaleLive2D/tree/main/assets/views)）
- [`test/`](https://github.com/luodenghua327/dsh-whaleLive2D/tree/main/test) — 测试
- [`tools/`](https://github.com/luodenghua327/dsh-whaleLive2D/tree/main/tools) — 素材制作脚本（追溯用）
- [`ASSETS.md`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/ASSETS.md) — 素材来源清单
- [`LICENSE`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/LICENSE) — MIT 许可全文
- [`LICENSE-ASSETS.md`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/LICENSE-ASSETS.md) — 素材来源自述与 MIT 授权说明
- [`PROVENANCE.md`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/PROVENANCE.md) — 代码/素材来源、致谢与 takedown 说明
- [`cordis.patch.yml`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/cordis.patch.yml) — DSH 组合包层（[`package.json`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/package.json) 的 `dsh.bundle.patch` 引用）
- [`locale/`](https://github.com/luodenghua327/dsh-whaleLive2D/tree/main/locale) — DSH 展示元信息（en/zh：标题、描述、详情页路径）
- [`docs/`](https://github.com/luodenghua327/dsh-whaleLive2D/tree/main/docs) — DSH 详情页图（[`docs/preview.svg`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/docs/preview.svg)）与 [`docs/DETAIL.md`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/docs/DETAIL.md) / [`docs/DETAIL.zh.md`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/docs/DETAIL.zh.md)
- [`screenshots.json`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/screenshots.json) — 市场截图清单（`demo/screenshots/` 下 6 张）
- [`README.md`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/README.md) — 本文件

## 在 DSH 中安装（推荐）

**要求**：DSH `0.2.2-rc.5` 实测（[`package.json`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/package.json) 声明 `engines.dsh: ">=0.2.2-rc.5"`；0.3 / 0.4 未实测）。插件本体零 npm 依赖、无构建脚本，从 npm 或 GitHub 安装都不需要允许构建脚本（allowBuilds）。**发布渠道**：npm 包 `dsh-whale-live2d` 与 GitHub 仓库 `luodenghua327/dsh-whaleLive2D` 内容一致（同一 `files` 白名单），任选其一安装即可。

**方式 A（DSH Desktop / Web 界面）**：插件页 → **添加插件** → **安装第三方插件** → 填 `dsh-whale-live2d`（npm 包名，推荐；发布不足 24 小时时填 `dsh-whale-live2d@0.2.3`）或 `github:luodenghua327/dsh-whaleLive2D`（或完整仓库 URL）→ 安装 → 启用；安装/启用后重启 DSH 或按页面提示激活。

**方式 B（CLI）**：

```sh
dsh plugin --profile <profile> add dsh-whale-live2d                       # npm 包（推荐）
dsh plugin --profile <profile> add dsh-whale-live2d@0.2.3                 # 刚发布不足 24 小时时写版本号（PNPM 会静默跳过 24h 内的新版本）
dsh plugin --profile <profile> add github:luodenghua327/dsh-whaleLive2D   # 或从 GitHub 源码安装
dsh --profile <profile> --dump-config     # 应看到 "# == dsh-whale-live2d" 这一层
```

`<profile>` 换成你的 profile（例如 `web`；桌面版通常是 [`desktop`](https://github.com/luodenghua327/dsh-whaleLive2D/tree/main/desktop)）。撤销：`dsh plugin --profile <profile> remove dsh-whale-live2d`（同时移除依赖与层）。

**方式 C（本地目录 / 离线）**：`dsh plugin --profile <profile> add <本目录绝对路径>`（以 link 方式装本目录），或按“其他宿主”一节把目录放进宿主插件目录。

**说明（安装内容）**：npm 包与 `github:` 安装的内容一致，都按 [`package.json`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/package.json) 的 `files` 白名单打包：含 `src/`、`runtime/`、`assets/`、`mcp/`、`scripts/`、`tools/`、`locale/`、`docs/`、`test/`、`demo/`（含截图与两个离线单文件页）、`desktop/` 源码与 0.2.0 起新增的 `client/client.js`（DSH 界面挂件）；**不含** `desktop/node_modules`（Electron 由安装器装在用户缓存目录 `%LOCALAPPDATA%\dsh-whale-live2d\electron`（0.2.2 起），不进插件目录）与 `.git`。完整仓库（`git clone`）另带 [`.gitignore`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/.gitignore) 与提交历史。

**启用后得到什么**
- AI 工具 `dsh-whale-live2d__invoke`：`{method, args}`，可切表情、视角（大角度/转身）、嘴型、视线、动作、整体位移/旋转、播放姿态序列（方法表见 [AI 控制 API](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/README.md#ai-控制-api)）。
- 服务 `ctx.whaleLive2d`（cordis `provide`；`getState()` 里的 `toolRegistered` 可自查工具是否登记成功）。
- **DSH 界面挂件（0.2.0+）**：右下角 🐳 按钮（注入式浮动面板，见 [0.2.0 说明](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/README.md#020-dsh-界面挂件--自动启动桌宠零配置)），可启动/停止桌宠、打开演示页、看状态；聊天页正文里不会直接出现角色本体。角色显示走任一方式：
  1. 离线演示页：`npm run demo` → 打开 `http://127.0.0.1:8765/`（零依赖，Node ≥18）；或直接双击 [`demo/待机与补画.html`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/demo/待机与补画.html)、[`demo/姿态动画室.html`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/demo/姿态动画室.html)（两个离线单文件随仓库提供）。
  2. Windows 桌面透明置顶悬浮窗：**插件启用后自动启动**（0.2.0+；首次自动直连下载 Electron，约 150 MB；0.2.2 起装在 `%LOCALAPPDATA%\dsh-whale-live2d\electron`，不进插件目录）。也可手动 [`desktop/start.cmd`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/desktop/start.cmd)（或 `npm --prefix desktop start`；仅 Windows）。`desktop/` 源码随仓库与 `github:` 安装提供；`desktop/node_modules` 不入包；Electron 解压后约 360 MB，装在 `%LOCALAPPDATA%\dsh-whale-live2d\electron`（0.2.2 起），装好后离线可用。默认连 `http://127.0.0.1:8765` 的本机控制桥，可用 `--bridge <url>` / `--no-bridge` 调整；需先开桥（见下一条）才有 AI 同步。
  3. 本机控制桥（0.2.0 起默认开启，`127.0.0.1:8765`；`GET /api/state`、`GET /api/events`、`POST /api/invoke`、`/demo/`）：改端口/主机或关闭时，在你 profile 的 [`cordis.patch.yml`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/cordis.patch.yml) 里按 id 覆盖本插件行的 `config`（**不要改本仓库的 [`cordis.patch.yml`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/cordis.patch.yml)**）：
     ```yaml
     - id: dsh-whale-live2d
       name: dsh-whale-live2d
       config: { bridgePort: 8765 }
     ```
     桥只监听 `127.0.0.1`，默认拒绝浏览器跨站访问，见 [安全说明](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/README.md#安全说明)。

**卸载**：插件页停用/卸载，或 `dsh plugin --profile <profile> remove dsh-whale-live2d`。停用/卸载/宿主退出时会关闭本插件拉起或接管的桌宠（外部手动启动的不动）；插件不写配置/用户数据；关闭后不再注册工具与服务、不再注入挂件与路由。

**局限（如实）**
- 跨平台：工具、演示页、MCP 在 Windows / macOS / Linux 都可用（Node ≥18）；桌面悬浮窗仅 Windows（Electron）；macOS / Linux 上挂件仍显示状态并提示“仅 Windows”。
- 自动安装 Electron 只需 PATH 上有 Node.js（0.2.1 起不再需要 npm；DSH 桌面内置运行时不含 npm 也能装）；下载约 150 MB（解压后约 360 MB），失败时挂件会显示原因与日志，可重试或手动运行 [`desktop/start.cmd`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/desktop/start.cmd)。
- 没有 DSH 内嵌 UI / 侧栏入口；要在 DSH 页面里直接看到角色，目前请用独立演示页或桌面悬浮窗。
- 头部按压为点按触发、自动回弹；不是“按住保持”（与参考的 dsh-whale-widget 不同，出处见 [致谢与出处](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/README.md#致谢与出处)）。

## 其他宿主 / 直接引用（pilosa / 旧 lfai 等）

需要时也可把本目录放入项目的插件目录（例如 `plugins/dsh-whale-live2d/`），按宿主的插件装载方式加载。插件核心零 npm 依赖；Windows 桌面悬浮窗为可选组件（见下文，需要 Electron；0.2.1 起首次自动直连下载安装，约 150 MB）。

```js
import { apply } from './plugins/dsh-whale-live2d/src/index.mjs';
const whale = apply(ctx, { bridgePort: false, autoStartDesktop: false });
```

`apply` 向宿主提供 `whaleLive2d` 服务，并通过可用的 `ctx.tools`、`ctx.pilosa.tools` 或旧式 `ctx.lfai.tools` 登记 `dsh-whale-live2d__invoke`。上例仅使用控制接口，显式关闭控制桥和桌宠自启。省略这两项配置时，插件默认开启本机控制桥，在 Windows 上自动启动桌宠。`config.enabled === false` 时不加载。

本插件按 dsh / cordis 兼容形态导出：只导出命名 `apply` 与 `export const inject = []`，不导出 `default`（dsh/cordis 对带 `default` 的模块会忽略命名 `export const inject`）；`pilosa` / `lfai` / [`tools`](https://github.com/luodenghua327/dsh-whaleLive2D/tree/main/tools) 服务均按可选注入守卫读取，不依赖任何必需服务，可被原版 DSH 组合包挂载（隔离 profile 的 link 与 `github:` 直装均已实测；pilosa 客户端自带插件版 `pilosa-whale-live2d` 未用本包单独实测；[`pilosa.plugin.json`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/pilosa.plugin.json) 为 pilosa 客户端声明文件，DSH 宿主忽略）。插件分级标记为可选档：`feature` 回执固定五字段 `{ id: "WHALE-LIVE2D", tier: "optional", optional: true, defaultEnabled: false, enabled }`，`getState()` / `getFeature()` 均带该标记（`enabled` 如实反映当前配置是否启用）。

## AI 控制 API

### 聊天时的主动互动

你可以直接和 AI 聊天。问好时她可以挥手，认同时点头，被夸时露出害羞的表情，庆祝时也可以开心地跳一下。指引鼓励 AI 配合回复的语气选动作，通常一轮选一个，避免每做一步都重复触发。动作由模型选择，插件不会按消息数自动播放。

说“接下来只要文字”或“保持这个姿势”，会提示 AI 暂停主动互动。已有的呼吸、自动眨眼和正在播放的动画仍按原设置运行。需要结束姿态动画时，可以直接说“停止姿态动画，恢复原视角”。

| 想要的效果 | 传给 `dsh-whale-live2d__invoke` 的参数 | 结束方式 |
|---|---|---|
| 微笑 | `{"method":"setExpression","args":{"name":"smile"}}` | 表情保持，换回 `neutral` 可恢复默认表情 |
| 挥手一次 | `{"method":"playMotion","args":{"name":"wave"}}` | 短动作自行结束，表情保留 |
| 蹦跳回身一次 | `{"method":"playSequence","args":{"preset":"hop","loop":false}}` | 停在末帧，用 `stopSequence` 返回原视角。预设省略 `loop` 会循环 |

表情只在正面分层木偶上可见。`setView` 和 `playMotion` 都会退出姿态序列，主动互动应尊重用户已有的姿势。工具回执说明控制器收到了指令，桌宠是否显示还取决于窗口和控制桥的连接。

DSH 主对话当前能使用本插件工具时，插件才通过 `systemPrompt.section` 提供主动互动指引。子任务、工具被隐藏或同名覆盖时会略过。停用插件或卸载工具服务会同时撤下指引。缺少提示服务的宿主仍可登记工具。指引不含对话正文或实时状态。

常用动作的原生工具文字回执只列出表情、视角、动作和必要的播放信息。完整结果仍可用 `getState` 查询，结构化返回值、MCP 和本机控制桥的格式保持原样。

### 方法表

所有方法都可以通过 `whale.invoke(method, args)` 调用，也可以直接调用同名方法。

| 方法 | 参数 | 说明 |
|---|---|---|
| getState | — | 当前表情、视角、嘴型、参数、动作 |
| listExpressions | — | 表情列表（含 origin：original / new） |
| listViews | — | 视角列表（含 set：base / large_angle / turnaround，及 origin） |
| listMotions / listMouths / listParams | — | 动作、嘴型、参数说明 |
| setExpression | `{name}` | neutral, happy, smile, surprised, sad, angry, shy, sleepy, wink, troubled, blink, talk_open |
| setView | `{name}` | front；大角度 angle_look_up, angle_look_down, angle_turn_left_face_viewer, angle_turn_right_face_viewer；转身 turn_three_quarter_left, turn_three_quarter_right, turn_side_left, turn_side_right, turn_back_three_quarter, turn_back |
| setMouth | `{mouth}` | omega, closed, smile, frown, wavy, open_small, open_wide, grin, pout，或 auto；也可传 0–1 的数字 |
| setParams | `{params}` 或直接给参数对象 | lookX, lookY, bodyX（-1..1），mouthOpen, eyeOpen, breath（0..1），hairSway, handSway, tailSway（0..1.5）。超出范围会夹取 |
| lookAt | `{x, y}` | 设置视线 |
| blink | — | 眨一下 |
| setAutoBlink / setIdle / setTalking | `{enabled}` | 开关自动眨眼、待机动作、说话口型 |
| playMotion | `{name}` | idle, nod, shake, wave, jump, spin |
| listSequences | — | 列出六个预设的 ID、名称、帧数和原始时长 |
| playSequence | {preset, speed?, loop?} 或完整动作对象 | 开始单图姿态动画 |
| pauseSequence / resumeSequence | — | 暂停或继续，单次播放完毕后继续可重播 |
| seekSequence | {ms} | 按毫秒定位到时间轴上的位置 |
| stopSequence | — | 退出单图播放，恢复原视角 |
| setTransform | `{x?, y?, rotation?}` | 整体图像实时位移/旋转：对整个画面做真实几何变换（CSS translate + rotate，不是切换视角）。x/y 为画布显示宽高百分比（-100..100，右/下为正），rotation 为顺时针角度（-360..360）；可只传部分字段。渲染时始终约束整张头部留在渲染范围内，身体/裙摆/尾巴允许超出被裁切 |
| nudgeTransform | `{dx?, dy?, drotation?}` | 在当前整体位移/旋转上做相对增量调整，便于连续实时转动/移动 |
| resetTransform | — | 把整体位移/旋转复位为 0（不影响表情/视角/动作） |
| reset | — | 回到默认（同时清零整体位移/旋转） |

设置整体变换后，`getState().transform` 返回当前 `{x, y, rotation}`；网页演示页与桌面悬浮窗都按该状态渲染。

示例：

```js
whale.invoke('setExpression', { name: 'happy' });
whale.invoke('setView', { name: 'angle_look_up' });      // 大角度面对屏幕
whale.invoke('setView', { name: 'turn_back' });          // 整体转身：背面
whale.invoke('playMotion', { name: 'spin' });            // 转身一周
```

参数错误会抛出带 `code` 的错误（如 `unknown_view`），并附上 `available` 可选项。

### 本机控制桥（可选）

`config.bridgePort` 设为端口号后，插件在 `127.0.0.1` 上提供：

- `GET /api/state`：当前状态
- `GET /api/events`：SSE 状态推送，演示页用它跟随 AI / MCP 的控制
- `POST /api/invoke`：`{"method":"setView","args":{"name":"turn_side_left"}}`
- `/` 或 `/demo/`：演示页

## MCP 兜底

宿主不能直接调用插件服务时，用独立进程的 MCP 服务（stdio，JSON-RPC 按行分隔）：

```bash
node mcp/server.mjs                                   # 独立状态
node mcp/server.mjs --bridge http://127.0.0.1:8765     # 转发到插件控制桥，与插件和演示页共享状态
```

工具（共 10 个）：`whale_invoke(method, args)`、`whale_get_state()`、`whale_list()`、`whale_set_expression(name)`、`whale_set_view(name)`、`whale_play_motion(name)`、`whale_play_sequence({preset|frames, ...})`、`whale_set_transform({x?,y?,rotation?})`、`whale_nudge_transform({dx?,dy?,drotation?})`、`whale_reset_transform()`。`whale_list` 会返回表情、视角、木偶动作、单图动作预设与 `transform` 规格。`whale_set_transform` / `whale_nudge_transform` 的未知字段会报错，越界值夹取到 `TRANSFORM_SPEC` 范围。

示例：聊天 AI 通过 MCP 做实时旋转与预制动画：

```json
// whale_set_transform: 整图顺时针旋转 90°并向右下移动
{"x": 30, "y": 25, "rotation": 90}
// whale_nudge_transform: 在当前位置继续转 45°
{"drotation": 45}
// whale_play_motion / whale_play_sequence: 播放预制动画
{"name": "wave"}
{"preset": "hop", "loop": true}
```

MCP 客户端配置示例：

```json
{ "mcpServers": { "whale-live2d": { "command": "node", "args": ["<插件目录>/mcp/server.mjs"] } } }
```

## 本地演示

```bash
npm run demo            # 或 node scripts/serve-demo.mjs 8765
# 浏览器打开 http://127.0.0.1:8765/
```

演示页右侧可以切换表情、大角度视角、转身视角和动作，也可以拖动视线和嘴部滑块。页面默认连接控制桥，AI 或 MCP 改了状态，页面会跟着变。

### 网页容器内拖动角色自由移动（以头部外接框为边界约束）

主演示页（[`demo/index.html`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/demo/index.html)）的舞台（`#stage`）是网页容器。用鼠标左键 / 触屏按住角色拖动，角色会跟随指针自由移动；松手停在当前位置。边界约束以 **头部外接框** 为准：**头部四边全程留在舞台内可见**，拖到四边时头部贴边即止；身体、裙子、尾巴等可以正常超出舞台并被 `#stage` 裁切。

- 正面头部外接框取呆毛 / 后发 / 脸 / 刘海 / 鲸鱼耳鳍的透明通道并集 `(139,400)-(966,1057)`（模型 1152×2048 坐标），四周预留 `HEAD_PAD = 24` 模型像素余量以覆盖呼吸、摆动与轻转头，归一化后为 `FRONT_HEAD_BOX`（定义见 [`demo/page-drag.mjs`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/demo/page-drag.mjs)）。
- 窗口大小、视角或动作改变时，页面会重新检查头部是否在舞台内。点击「复位」可让角色回到中央。其他视角用 [`runtime/head-press.mjs`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/runtime/head-press.mjs) 的 `HEAD_AREAS` 估算头部范围。六个内置预设各自按整段动作的头部活动范围留出空间，结束后回到原位置。播放中拖过角色时，以新位置为准。自定义动作按整张画布约束。头部活动范围超过舞台时，页面会将它居中。
- 实现见 [`demo/page-drag.mjs`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/demo/page-drag.mjs)（`headRect` / `computeBounds` / `clampPosition` 纯几何函数 + `createPageDrag` 指针绑定，零依赖），测试见 [`test/page-drag.test.mjs`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/test/page-drag.test.mjs)（P1–P9：整框回退、头部纯几何夹取、拖出身体头部不裁切、头部贴边即止、缩窗重夹、超大头部居中、复位、动态头部框、`object-fit: contain` 内容区）。

交互验证方式（本机）：

1. `npm run demo`（或 `node scripts/serve-demo.mjs 8765`），浏览器打开 `http://127.0.0.1:8765/`。
2. 在左侧舞台按住鲸鱼娘向任意方向拖动：角色跟随指针，松手后停留；向舞台右下继续猛拖，**头部右下贴舞台边即止**，腿、裙摆、尾巴被舞台下/右边界裁掉但头部完整可见；向左上猛拖，头部左上贴舞台边即止；缩窄浏览器窗口后位置自动重新夹取，头部仍完整在舞台内。
3. 点右侧 `复位`：角色回到舞台中央。拖动阈值 4px 内的点击不移动角色，仍可点头部触发回弹。
4. 自动化：`node test/page-drag.test.mjs`（9/9）覆盖上述几何与指针行为；`node work\w8-live2d\cdp-drag-test.mjs` 用 Headless Edge + CDP 真浏览器派发鼠标事件，断言头部约束框与实际头部轮廓始终完整在 `#stage` 内、角色元素右下/左上超出被裁切、缩窗重夹与复位，并输出截图 `drag-test-bottom-right.png`（头部在右下、身体被裁切）与 `drag-test-head-top-left.png`（头部在左上）。

### 整体图像实时位移/旋转（MCP 控制，头部不越界、身体可裁切）

`setTransform` / `nudgeTransform` 对整个画面施加真实的 CSS `translate(tx, ty) rotate(deg)`（`transform-origin: 50% 50%`），不是切换预置视角或旋转状态；`rotation` 顺时针为正。渲染层用 [`src/transform-bounds.mjs`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/src/transform-bounds.mjs) 的 `rotatedHeadAabb` / `transformBounds` / `resolveTransformPixels` 计算旋转后的头部外接框 AABB，并夹取整体平移，保证整个头部始终完整留在舞台（网页 `#stage`）或窗口内；身体、裙摆、尾巴可以超出渲染范围被裁切。头部 AABB 比渲染范围还大时把头部居中。网页演示页的鼠标拖动位移（`createPageDrag.state`）与 AI 整体变换叠加，拖动边界同样按旋转后的头部 AABB 重新计算；`resetTransform` 归零时网页同时把拖动位移复位回默认位置。桌面悬浮窗升级为“屏幕工作区即渲染范围”：以头部框中心为旋转锚点（`HEAD_ANCHOR`），旋转只对画布做 CSS `rotate()`，主进程按绕锚点旋转后的包围盒实时扩缩透明窗口（90°→640×360，135°→708×708），画布在窗口内按 `canvasLeft/canvasTop` 摆放；x/y 百分比位移改为移动窗口；头部 AABB 夹在屏幕工作区内，身体只可能被屏幕边缘裁切；透明区域鼠标穿透（仅角色实体像素接收拖动/右键）。

交互验证方式（本机）：

1. `npm run demo`（或 `node scripts/serve-demo.mjs 8765`），浏览器打开 `http://127.0.0.1:8765/`；启动桌面悬浮窗（默认连接 `http://127.0.0.1:8765`）。
2. 用任意 MCP 客户端连接 `node mcp/server.mjs --bridge http://127.0.0.1:8765`，调用 `whale_set_transform {"x":30,"y":25,"rotation":90}`：网页/桌面角色整体真实旋转 90°并平移；调用 `whale_set_transform {"x":100,"y":100,"rotation":135}`：头部被夹取仍完整留在舞台/窗口内，身体/裙摆/尾巴超出被裁切；调用 `whale_nudge_transform {"drotation":45}` 可连续调整；调用 `whale_play_motion {"name":"spin"}` 或 `whale_play_sequence {"preset":"hop"}` 播放预制动画。
3. 自动化：`node test/transform.test.mjs`（T1–T5 几何/控制器/page-drag）与插件全套 `node --test test/*.test.mjs`（当时 71/71）；端到端 `node work\w8-live2d\cdp-transform-e2e.mjs`（MCP→桥→Headless Edge 网页，16/16）与 `node work\w8-live2d\electron-mcp-e2e.mjs`（MCP→桥→Electron 桌面悬浮窗，27/27），桌面断言含：头部锚点稳定、90°/135° 旋转时窗口扩为 640×360 / 708×708 且整张旋转画布完整在窗口内（不被小窗裁切）、平移为窗口移动、头部始终在屏幕工作区、复位回 360×640 基础位置、预制动作/姿态序列可触发；证据 `work\w8-live2d\transform-e2e-results.json`、`electron-mcp-e2e-results.json` 及截图。

4. 在项目根目录运行 `node work\w8-live2d\electron-rotation-frames.mjs`，用独立测试窗采集切换期间的画布边界和桌面像素。原 27 项检查保留，单次刷新中出现的旧布局、残帧、空白和回跳由这项补充测试检查。

### Windows 桌面透明置顶悬浮窗（可选组件 `desktop/`）

在 Windows 桌面显示透明无边框、默认置顶的鲸鱼娘悬浮窗；左键按住角色可拖动整个窗口（整个头部始终完整留在当前屏幕工作区内，身体/裙摆/尾巴可被屏幕边缘裁切，松手停留并记住位置；4px 内轻点仍触发点头回弹）。窗口不占任务栏，单实例；位置、置顶状态与大小保存在 `%APPDATA%\dsh-whale-live2d-desktop\desktop-state.json`。默认连接本机控制桥 `http://127.0.0.1:8765`（`--bridge <url>` 覆盖，`--no-bridge` 关闭），连接后聊天 AI 通过 MCP / 控制桥发出的整体位移/旋转（绕头部锚点旋转、透明窗口自动扩窗容纳整张旋转画布、位移即移窗、头部留在屏幕工作区）、表情、视角、动作与姿态序列会实时同步到悬浮窗；透明区域鼠标穿透；`WHALE_DESKTOP_USER_DATA` 可指定独立用户数据目录做隔离测试。

**右键原生菜单**包含置顶显示、对话气泡、表情（12 项）、动作（6 项）、视角（基础/大角度/转身）、姿态动画（6 个预设 + 停止）、大小（小 280 / 中 360 / 大 450 宽）、回到右下角、重置角色和退出。

启动方式：双击 [`desktop/start.cmd`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/desktop/start.cmd)（需 PATH 上有 Node ≥ 18；0.2.1 起首次自动直连下载 Electron 官方 ZIP 并解压，约 150 MB、解压后约 360 MB，不依赖 npm；之后离线运行）；或在插件根目录执行 `npm --prefix desktop start`。细节见 [desktop/README.md](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/desktop/README.md)。桌面悬浮窗是可选组件，不影响插件核心零依赖与既有网页演示。

URL 参数可用于截图：`?expression=angry`、`?view=turn_back`、`?lookX=0.5&lookY=-0.3`、`?mouthOpen=1`、`?talking=1`、`?blink=1`、`?motion=spin`、`?t=1.0`（固定时间）、`?idle=0`、`?panel=0`（隐藏面板）。带预设参数时页面不跟随控制桥，加 `&bridge=1` 可以恢复跟随。

截图在 `demo/screenshots/`：

| 文件 | 内容 |
|---|---|
| [01_default_front.png](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/demo/screenshots/01_default_front.png) | 0.1.3 默认正面（原分层） |
| [02_new_expression_angry.png](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/demo/screenshots/02_new_expression_angry.png) | 新增表情：生气 |
| [03_new_large_angle_look_up.png](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/demo/screenshots/03_new_large_angle_look_up.png) | 新增大角度：仰头向上看 |
| [04_new_large_angle_turn_right_face_viewer.png](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/demo/screenshots/04_new_large_angle_turn_right_face_viewer.png) | 新增大角度：身体向右转仍面向屏幕 |
| [05_new_turnaround_side_left.png](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/demo/screenshots/05_new_turnaround_side_left.png) | 新增转身：左侧 |
| [06_new_turnaround_back.png](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/demo/screenshots/06_new_turnaround_back.png) | 新增转身：背面 |
| [07_expressions_grid.png](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/demo/screenshots/07_expressions_grid.png) | 12 个表情总览 |
| [08_views_grid_large_angle_and_turnaround.png](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/demo/screenshots/08_views_grid_large_angle_and_turnaround.png) | 正面 + 4 个大角度 + 6 个转身视角总览 |
| [09_blink_look_mouth.png](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/demo/screenshots/09_blink_look_mouth.png) | 眨眼、视线、张嘴 |
| [10_pose_studio.png](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/demo/screenshots/10_pose_studio.png) | 姿态动画室与关键帧时间轴 |
| [11_idle_expressions.png](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/demo/screenshots/11_idle_expressions.png) | 0.1.5 补画后 12 个表情 |
| [12_idle_compare.png](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/demo/screenshots/12_idle_compare.png) | 正面待机原分层与新版并排对比 |
| [13_underpaint.png](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/demo/screenshots/13_underpaint.png) | 移开遮挡物后可见的补画 |
| [14_head_press.png](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/demo/screenshots/14_head_press.png) | 点击头部后的全身压缩、回弹与复位 |
| [expr_sheet_split.png](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/demo/screenshots/expr_sheet_split.png) | 0.1.3 眼睛与脸分离后的 12 个表情头部预览 |

> 说明：01–06、09 等早期截图摄于 0.1.3 版，画面顶部仍带旧版“仅限非商业使用”文案；0.1.6 起页面文案与素材授权已改为 MIT 开源，以 [`demo/index.html`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/demo/index.html)、[`LICENSE-ASSETS.md`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/LICENSE-ASSETS.md) 为准。

主页面的 `?rig=canvas` 可测试兼容模式。`?expression=blink` 和 `?expression=closed` 都能预览闭眼，插件 API 中的表情名仍为 `blink`。用 `?expression=sad&hairSway=1.25&handSway=0.8&tailSway=1&t=1.14` 可在同一时刻核对补画。连接本机控制桥时，主页面同步单图序列、木偶动作、手动眨眼和待机参数。双击打开的独立预览只由本地页面控制。

## 测试

```bash
npm test
```

覆盖单图换帧时序、位置瞬移、弧线缩放、旋转、串联、播放控制、非法输入、左右眼显隐、表情眼眶、分档眨眼、原始眼睛素材完整性、控制 API（表情、两套视角、参数夹取、错误码、pilosa / 旧 lfai apply、整体图像位移/旋转与边界）、dsh 兼容形态（无 default 导出、inject 声明、provide 先行、可选服务守卫、dsh ToolDefinition 工具登记与调用、指引可见性、工具服务重载、精简回执、bridgePort 默认开启及显式关闭）、网页容器拖动移动与头部外接框边界约束（P1–P9：头部贴边即止、身体可裁切、缩窗重夹、复位、动态头部框）、整体旋转几何与旋转后头部 AABB 边界（T1–T5）、分级标记（可选档）和 MCP（初始化、工具列表、切换视角、整体变换工具、通过控制桥共享状态）。

正面待机测试还检查补画尺寸和顺序、脚底锚点、局部弯曲、手腕跟随、眨眼过渡、循环边界、极限姿态下的网格方向及单图动作和木偶模式的切换。

说明：其它小节提到的 `work\w8-live2d\...` 端到端脚本（CDP / Electron 像素级）是原 lfai 工程的开发期脚本，未随本仓库发布（原工程已改名/移出）；本仓库自带 `test/` 单测（`npm test`）与 `demo/` 页面，`node --test test/*.test.mjs` 可直接复跑。

## 安全说明

- **控制桥默认开启（0.2.0 起）**：默认监听 `127.0.0.1:8765`；`bridgePort` 设 `null` / `false` 时关闭；只监听回环地址（`bridgeHost` 应保持回环，非回环 Host 请求会被 403 拒绝）。
- **DSH 界面挂件路由（0.2.0 起，`/dsh-whale-live2d/*`）**：Host 必须回环或受信；写操作（`POST /api/desktop`）仅回环；跨站 `Origin` / `Sec-Fetch-Site: cross-site` 拒绝；`Origin: null` 仅 GET；宿主提供 `connection.requestRejection` 时一并委托（异常 fail-closed）；只返回状态/客户端脚本/图标与启停桌宠，不暴露文件系统。
- **浏览器跨站防护**（发布前加固，F1–F10 测试覆盖）：Host 必须是回环地址（防 DNS rebinding），并校验 TCP 远端为回环地址（`forbidden_remote`）；带 `Origin` 的跨站请求一律 403 `forbidden_origin`；`Origin: null` 只允许 GET（[`desktop/pet.html`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/desktop/pet.html) 以 `file://` 打开后经 SSE 读状态），`POST /api/invoke` 拒绝 `Origin: null`（防沙箱 iframe / 本机任意网页调用控制接口），请求体上限 64 KiB（超限 413 `payload_too_large`）；静态文件仅限包内路径（前缀带路径分隔符）；同源 `/demo/` 页面与不带 `Origin` 的 MCP / curl / 测试请求照常。**这不是身份认证**：同一台机器上的其它本地进程仍可调用控制桥（本机回环桥的固有限制）；不需要桥时保持关闭即可。
- **网络使用** 模型控制工具只更新本地角色状态，控制桥默认监听回环地址。Windows 首次启动桌宠可能需要联网下载 Electron。
- 工具 `dsh-whale-live2d__invoke` 只改内存里的角色状态，不读写文件、不启动进程；`risk: 'low'` 不是 DSH 0.2.2-rc.5 的工具策略字段（`ctx.tools.register` 会忽略它）；需要审批/拦截请用 DSH 自身的工具策略。
- 桌面悬浮窗（`desktop/`）：Electron 单实例、无边框透明、默认置顶；只连本机回环桥；只读写 `%APPDATA%\dsh-whale-live2d-desktop`。

## 验证记录

- **主动互动（2026-12-27，随 0.2.4 发布）** 在 0.2.3 基础上新增 6 项提示词测试，`npm test` 共 103 项通过。使用开发版附带的 Harness 0.2.2-rc.5 与 Cordis 4.1.0 隔离验证两种加载顺序，覆盖提示组装、原生调用与错误、TypeScript / Python 工具说明、权限过滤、子任务、服务重载和插件停用。未调用真实模型，尚未实测聊天中的选动作频率。已发布的 0.2.3 包不包含这次预览改动。
- **仓库**：<https://github.com/luodenghua327/dsh-whaleLive2D>（`main`；2026-12-26 命名对齐后的 0.1.8；0.1.9 为文档与链接修复版，功能同 0.1.8）；Release `v0.1.8`：<https://github.com/luodenghua327/dsh-whaleLive2D/releases/tag/v0.1.8>（附 `dsh-whale-live2d.tgz`，约 37 MB，`npm pack` 产物，供无 npm 时的 tarball 安装/离线安装）；Release `v0.1.9`：<https://github.com/luodenghua327/dsh-whaleLive2D/releases/tag/v0.1.9>（附同名 `dsh-whale-live2d.tgz`，与 npm 0.1.9 同内容）；最新 Release `v0.2.4`：<https://github.com/luodenghua327/dsh-whaleLive2D/releases/tag/v0.2.4>（附 `dsh-whale-live2d.tgz`，与 npm 0.2.4 同内容）；awesome-dsh-plugin 收录 PR [#26846](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/26846) 已提（`category: fun`，已按 npm 源更新：去掉 `tarball` 行、无 `npm:` 键；`check` 通过，仅 `Submission gate` 因仓库未满 1 天为红，2026-12-27 20:19 HKT 后自动重跑）。
- **npm 发布**（2026-12-26）：`dsh-whale-live2d@0.1.8` 于 20:33 首次上线（tarball SHA1 `19616bb8d1fd5d2c32687082435b8e0204d25d2b`，37,076,866 B）；`0.1.9` 为修复 README/文档绝对链接后重发；`0.2.0` 为 DSH 界面挂件 + 自动启动桌宠版（2026-12-26 晚发布）；`0.2.1` 为 Electron 直连安装修复版（shasum `6f9af175ad1512a28a1ca1c76029422337c1f39b`，193 files / 37.1 MB）；`0.2.2` 为 Electron 移出插件目录修复版（shasum `ba38caa0dfa012886aa7c796b9b3403f03469394`；解决 DSH 更新/卸载卡死与“安装超时”）；`0.2.3` 为热更新控制桥回收 / 端口顺延修复版；`0.2.4` 为对话气泡、鼠标牵引、分层惯性、预设大小与主动互动版（当前 `latest`；npmmirror 已同步）。隔离 profile `npm-test` 用 `dsh plugin --profile npm-test add dsh-whale-live2d@0.1.8` 安装（5.7 s），`--dump-config` 显示 `# == dsh-whale-live2d, patched by ...`；启动后 `/api/state` 返回 `toolRegistered: true`、演示页 200、跨站 `Origin` 403。注：发布不足 24 小时时 `dsh plugin add dsh-whale-live2d` 会被 PNPM 跳过，需写 `dsh-whale-live2d@0.2.4`。
- **隔离 DSH 装载实测**（2026-12-26，DSH 0.2.2-rc.5，`DSH_HOME` 指向独立目录，未触碰官方 profile）：`dsh plugin --profile whale-link add <本目录>`（link 安装）成功；`--dump-config` 显示 `# == dsh-whale-live2d` 层与 `config: {}`；在 profile 的 [`cordis.patch.yml`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/cordis.patch.yml) 按 id 覆盖为 `{ bridgePort: 63998 }` 后 `--dump-config` 显示 `# == dsh-whale-live2d, patched by ...`；启动 web profile 后 `GET /api/state` 返回 `toolRegistered: true`（真实 `ctx.tools` 登记成功）、`feature.enabled: true`；本机桥 10/10 探测通过（状态 / 演示页 / 同源 POST / 无 Origin POST / 跨站 GET+POST 403 / `Origin: null` GET 200 + ACAO `*` / `Origin: null` POST 403 / 非回环 Host 403）。
- **GitHub 直装实测**（2026-12-26，隔离 `DSH_HOME` + 新 profile）：命名对齐前（`lfai-whale-live2d`）与命名对齐后（`dsh-whale-live2d`）均用 `dsh plugin --profile <新 profile> add github:luodenghua327/dsh-whaleLive2D` 安装成功（pnpm 11.28.5）；对齐后装入 `dsh-whale-live2d` 文件（含 `desktop/` 源码与 `demo/screenshots/`，不含 `desktop/node_modules`）；`--dump-config` 显示 `# == dsh-whale-live2d, patched by ...`；启动 web profile 后桥 `GET /api/state` 返回 `toolRegistered: true`、`GET /` 演示页 200、跨站 `Origin` 请求 403。
- **0.2.3 发布时的自动化测试** `node --test test/*.test.mjs` 共 97 项全部通过（含控制桥安全栅栏 F1–F11、挂件安全栅栏 P1–P7、桌面管理 M1–M12、Electron 安装器 E1–E4、DSH 兼容形态 D1–D6、demo 构建、MCP、桌面舞台）；[`demo/待机与补画.html`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/demo/待机与补画.html) 重建后用 Headless Edge 实测加载 0 异常、canvas 正常、点击头部交互文案在位。
- **命名对齐（2026-12-26 晚）**：发布包、DSH 层 id、工具名、桌面组件、版权行统一为 `dsh-whale-live2d`（仓库名保持 `dsh-whaleLive2D`；[`pilosa.plugin.json`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/pilosa.plugin.json) 的 id/command 同步；服务回退 pilosa → lfai → tools）；素材来源改为作者本人确认（AI 绘制 + 人工补全；非独立核实）；本机路径清理为 `%USERPROFILE%`；仓库目录改为 `D:\LinuxForAi\dsh-whale-live2d`。
- **收尾加固（2026-12-26 晚）**：[`docs/DETAIL*.md`](https://github.com/luodenghua327/dsh-whaleLive2D/tree/main/docs) 写成完整详情页（头图 [`preview.svg`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/docs/preview.svg)）；[`PROVENANCE.md`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/PROVENANCE.md)、[`README.md`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/README.md)、[`LICENSE-ASSETS.md`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/LICENSE-ASSETS.md)、[`ASSETS.md`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/ASSETS.md) 增加“角色题材与来源”（社区共同创作的“大肥鱼 / 鲸鱼娘”同人形象；参考过社区资料与 aigengtu 三视图，其中部分社区图标注 CC BY-NC-SA 4.0；**未直接使用站点图片**；角色题材与参考图第三方权利未逐一核实；素材为作者本人 AI 绘制/补全，作者确认）；清理本机路径（改为 `%USERPROFILE%`）；[`pilosa.plugin.json`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/pilosa.plugin.json) 进包；控制桥加远端回环校验、请求体上限、静态路径前缀分隔符；[`PROVENANCE.md`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/PROVENANCE.md)/[`LICENSE-ASSETS.md`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/LICENSE-ASSETS.md)/[`desktop/README.md`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/desktop/README.md) 的转义反引号清理；Release 资产按新 commit 重新打包。
- **链接修复（2026-12-26 晚）**：README 与随包文档里的文件、图片、锚点引用全部改为绝对 GitHub 链接（`https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/...`；GitHub、npm 包页、DSH 详情页 / dshmarket 等渲染处都可点）；目录改为可点击列表、截图表格加源文件链接；[`docs/DETAIL.md`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/docs/DETAIL.md) / [`docs/DETAIL.zh.md`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/docs/DETAIL.zh.md) 的头图 `preview.svg` 保持相对路径（DSH 详情页按包内相对路径解析）。已随 0.1.9 发布同步到 npm 包页。
- **0.2.0 挂件与自动启桌宠实测**（2026-12-26，隔离 `DSH_HOME` + profile `dsh-final` link 本仓库；`WHALE_DESKTOP_USER_DATA` 隔离）：启动后 web index 注入 `/dsh-whale-live2d/client.js`；`GET /dsh-whale-live2d/api/status` 返回 `ok: true`、`bridge` 63997、`desktop: { supported: true, installed: true, running: true, pid, owner: "dsh-whale-live2d-plugin" }`（**自动启动桌宠成功**；Electron 4 进程、`instance.json` 就位）；页面 200、`client.js`/`icon` 200；`POST /api/desktop {action:"stop"}` → 200 `running: false`、Electron 进程归零、`error` 为空。挂件在浏览器里的实际渲染/点击未用 headless 验证（本机 headless Edge `--dump-dom` 卡住，未出结果）；由用户 DSH 界面确认。
- **0.2.1 安装器实测**（2026-12-26 晚）：`desktop/install-electron.mjs` 在临时桌面目录从 `npmmirror.com/mirrors/electron` 下载 `electron-v45.8.2-win32-x64.zip` 151.3 MB（32.3 s）→ 解压 357.7 MB → `electron.exe` 可运行；`npm test` 95/95（新增 `test/electron-install.test.mjs` E1–E4：纯函数、本地 HTTP 假 ZIP 安装/进度/跳过、换源、全失败；`desktop-manager` M2/M8 改为安装器路径）。0.2.0 的 `dsh` 隔离 profile 自动启动桌宠实测覆盖 manager 的真实 spawn 路径；用户 DSH Desktop 端挂件已实测显示（2026-12-26 截图确认，0.2.0 安装）。

- **0.2.2 修复实测**（2026-12-26 晚）：根因定位（Restart Manager 锁定者 = 卡住的 pnpm 自己；`default_app.asar` 被 Electron fs 锁住，pnpm remove 删不掉 → DSH 约 5 分钟超时）；Electron 改装到外部缓存目录：临时外部目录直连安装成功（151.3 MB / 32.3 s / 解压 357.7 MB），`createDesktopManager` 真实 `start()`/`stop()` 拉起与停止外部 electron.exe（`instance.json`、进程归零）；旧 `desktop/node_modules` 由 `cleanupLegacy()` 清理（M12）；`npm test` 96/96。原 0.2.0 隔离 DSH 自动启动链路不变（Electron 路径改为外部缓存，复用已装的 Electron）。
- **0.2.3 热更新修复实测**（2026-12-26 晚）：插件清理时关闭控制桥（`ctx.effect` 收尾，含未就绪即卸载的 `disposed` 分支）+ 端口被占用时顺延（`8765`→`8766`…，最多 +9）；`test/bridge-fence.test.mjs` F11 通过；`npm test` 97/97。用户桌面 DSH 热更新（旧 0.2.2 桥占 8765 → 0.2.3 自动顺延 8766）后 AI 指令与桌宠同步恢复；重启 DSH 后回到 8765。
- **0.2.4 验证**（2026-12-27，源码与解包）：`npm test` 140/140（新增 `ai-prompt` 6 项、`bubbles`、`grip`、`preset-scale` 及扩展后的 `page-drag`/`mcp`/`desktop-manager` 等）；开发版 Harness 0.2.2-rc.5 与 Cordis 4.1.0 隔离检查：互动指引 24/24、气泡 28/28、两种加载顺序与控制桥事件；Electron 45.8.2 三档缩放各完成基本交互 39 项、中断与换抓 35 项、落地 52 项、开关与重启 26 项、预设 198 项；网页 14/14、离线互动页 53/53、快拖录制 14/14、局部渲染 29/29；测量（240 ms 右快拖呆毛峰值 54.00°→34.46°，突加速 42.76°→20.29°，松尾停稳双脚横差 < 1 逻辑像素）。未测：真实模型对话中 AI 的实际选择与端到端链路、可见 Windows 桌面的系统合成、实体鼠标手感；见 `归档清单-DSH鲸鱼娘分层惯性-2026-12-27.md`。
- **未测 / 待补**：DSH 0.3 / 0.4；macOS / Linux 桌面悬浮窗（Windows-only）；0.2.4 的可见桌面系统合成与实体鼠标手感（合成输入/事件已测）；真实模型对话中由 AI 自动调用 `dsh-whale-live2d__invoke` 的端到端链路（已验证到装载、工具登记、`/api/invoke` 与 `/api/state` 直接调用）；awesome-dsh-plugin PR #26846 的合并（已提、gate 等仓库满 1 天自动重跑）；dshmarket 安装本包（npm 源，0.2.0+ 挂件）未单独实测；Electron 在干净 profile 下由挂件自动下载安装的整链路（0.2.1 安装器与 0.2.2 外部安装路径已在本机临时目录实测直连下载/解压/运行，manager 的 `start()`/`stop()` 已用真实外部 Electron 实测；干净 profile 首装未单独实测）；DSH 桌面端（Electron 壳）内的挂件显示未在本机验证（隔离实测为 web 模式；用户桌面端 0.2.0 已实测显示挂件，截图确认）。

## 致谢与出处

- **dsh-whale-widget**（v0.4.2，作者 MeteorNOX，<https://github.com/MeteorNOX/DeepSeek-Balance-Whale-Widget>，MIT License）：本插件 0.1.6 起“点头部 → 全身挤压 + 回弹”的动作与手感参考了它；0.2.0 的 DSH 界面挂件形态（右下角浮动按钮 + 面板、`webserver/index-inject` 行注入、`tapIndex`、`ctx.webServer.register`、`connection.requestRejection` 的用法）也参考了它的实现方式，代码为本项目独立编写，未使用其代码/图片/声音。沿用的参数：下压到高度 88% / 宽度 105%，以脚底（底部）为支点；0.22 秒 `cubic-bezier(.34, 1.56, .64, 1)` 的带超调回弹曲线。参考项目在本机的安装位置为 `%USERPROFILE%\.dsh\profiles\desktop\node_modules\dsh-whale-widget`。
  - 本插件为独立的 Canvas 2D 实现（点按触发：按下即完整播放 68ms 下压 + 220ms 回弹；松手不影响），**未使用参考项目的图片、声音或程序文件**。参考项目的交互是“按住保持压扁、松开回弹”，与本插件的点按行为不同。
  - 参考项目的代码按 MIT 许可；其美术/音效素材不在 MIT 覆盖范围（见其 [`PROVENANCE.md`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/PROVENANCE.md)），本插件未使用这些素材。
  - 更细的来源记录见 [ASSETS.md](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/ASSETS.md) 与 [LICENSE-ASSETS.md](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/LICENSE-ASSETS.md)。
- 角色素材来自作者本人的“DeepSeek 鲸鱼娘 v6”同人素材（AI 图像生成 + 手工补全/拆分/新增）；补画、拆分与新增素材的来源见 [ASSETS.md](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/ASSETS.md) 与 [PROVENANCE.md](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/PROVENANCE.md)。

## 授权

**MIT License**。本项目为非官方社区同人作品，与 DeepSeek 官方无关，未获得官方授权或背书。作者本人（仓库维护者）确认：角色美术素材由作者使用 AI 图像生成工具绘制，并在此基础上完成补全、拆分与新增（非独立核实，不构成法律结论）；代码与素材按 MIT 开源，版权行记为 `dsh-whale-live2d contributors`。详见 [LICENSE](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/LICENSE) 与 [LICENSE-ASSETS.md](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/LICENSE-ASSETS.md)。

**角色题材与来源**：角色为社区共同创作的“大肥鱼 / 鲸鱼娘”同人形象，没有唯一标准人设；制作时参考过社区公开资料（社区资产库与 aigengtu.com 的大肥鱼三视图；该资料页把部分社区形象标注为 CC BY-NC-SA 4.0，并注明按非商业同人处理、不构成商业授权）。**本插件未直接使用上述站点的图片文件**；`assets/` 的原始层来自作者本人 `DeepSeek-Whale-Live2D` v6 交付包（19 个分层 PNG 与交付一致），补画与新增为作者本人所为；由 AI 图像工具生成后人工拆分补画（作者确认，非独立核实）。MIT 仅覆盖作者有权许可的部分；角色题材与参考图的第三方权利未逐一核实，不构成法律结论；权利人可按 takedown 流程提出，核实后替换或移除。详见 [PROVENANCE.md](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/PROVENANCE.md)。
