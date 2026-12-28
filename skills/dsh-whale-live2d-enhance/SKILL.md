---
name: dsh-whale-live2d-enhance
description: 操作和演示 dsh-whale-live2d（鲸鱼娘桌宠）时使用。涵盖贴合对话的表情动作、API 参数与限制、自定义姿态序列、窗口跟随与吸附演示、透明全屏大脸临时舞台、Electron 与 DPI 踩坑、验证与恢复清单。关键词：鲸鱼娘、桌宠、Live2D、窗口跟随、吸附、全屏大脸、dsh-whale-live2d。
---

# dsh-whale-live2d 增强实操手册

> 本手册随插件 0.2.16 打包（内置技能 `dsh-whale-live2d-enhance`）；内容基于 2026-12-28 对 dsh-whale-live2d **0.2.15** 的源码核对与实测（0.2.16 除打包本技能外功能与 0.2.15 相同）。升级插件后先复核关键限制（桌宠窗口宽上限 640、姿态帧上限 240 等）。插件自带 `README.md` 是 API 全表，本手册补充使用心得、上手顺序和可复制配方。

## 0. 通用纪律

- **先 `getState`**，确认 `desktop.running` / `desktop.connected`，并记下需要恢复的 `dock`、`size`、`opacity`、`view`、`expression`、`transform`、`sequence`。回执只说明控制器收到了指令；断线或桌宠没启动时不要声称“已经显示”。
- 工具名 `dsh-whale-live2d__invoke`，参数一般写成 `{"method":"...","args":{...}}`（无参方法可省 `args`）。不确定的枚举值先用 `listExpressions` / `listViews` / `listMotions` / `listMouths` / `listParams` / `listSequences` 查。
- 用户说“别动 / 只要文字 / 保持姿势”时暂停主动互动；之后不要顺手换姿态。也不要调用会退出当前姿态序列或改变吸附的方法。
- 通常每轮最多一个贴切表情或短动作，别每个工作步骤都调用、别机械重复；随语气换，平静后回 `neutral`。正文自然回答，不用旁白复述动作。
- 调用失败就继续用文字回答，不伪造成功。重要演示后用 `getState` 和截图确认结果。
- 长任务时写简短阶段性正文：气泡在“回复中”会滚动显示**可见回复**的最新三行；“思考中”只显示本地随机短词，不会显示隐藏推理。
- 吸附开启时不要播 `spin` / `jump`（会被吞掉），也不要期待姿态序列；序列在进入吸附时会被结束。

## 1. API 速查与边界

- **表情** `setExpression {name}`：`neutral`、`happy`、`smile`、`surprised`、`sad`、`angry`、`shy`、`sleepy`、`wink`、`troubled`、`blink`、`talk_open`。表情只在正面（`front`）分层待机中可见；切到侧/背或播放姿态序列时表情不可见。
- **视角** `setView {name}`：`front`；大角度 `angle_look_up`、`angle_look_down`、`angle_turn_left_face_viewer`、`angle_turn_right_face_viewer`；转身 `turn_three_quarter_left`、`turn_three_quarter_right`、`turn_side_left`、`turn_side_right`、`turn_back_three_quarter`、`turn_back`。`setView` 会退出姿态序列。
- **嘴型** `setMouth {mouth}`：`omega`、`closed`、`smile`、`frown`、`wavy`、`open_small`、`open_wide`、`grin`、`pout`、`auto`，或 0–1 数值。
- **实时参数** `setParams {params}`（也可直接传参数对象）：`lookX`、`lookY`、`bodyX`（-1..1）；`mouthOpen`、`eyeOpen`、`breath`（0..1）；`hairSway`、`handSway`、`tailSway`（0..1.5）。超界自动夹取。`lookAt {x,y}` 是视线快捷方式，`blink` 眨一下，`setAutoBlink` / `setIdle` / `setTalking` 用 `{enabled}`。`setTalking` 只是做嘴型，不发声也不判断是否有真实语音。
- **动作** `playMotion {name, duration?}`：`idle`（停止当前动作）、`nod`（默认 1.2s）、`shake`（1.4s）、`wave`（2s）、`jump`（0.9s）、`spin`（3.2s）。`duration` 100–10000ms；每次独立，新动作替换旧动作，非法时长（`bad_duration`）不打断当前动作。动作结束自动回待机。
- **外观**：
  - `setOpacity {opacity}`：0.2–1，默认 1，保留三位小数（`bad_opacity`）。
  - `setSize {size}` 或 `{width}`：180–640px，取整，默认 360（`bad_size`）。桌宠窗口高 = 宽 × 1280/720（约 1.778 倍）。
  - `setDock {enabled}`：严格布尔（`bad_dock`）。桌宠未启动时也会记录，等桌宠连上/重连时生效。
  - `resetAppearance`：只恢复 opacity=1、width=360；不影响吸附、表情、动作、整体位移。
  - `reset`：清整体位移/旋转、恢复默认透明度/大小、关闭吸附（不会顺带切换视角或表情）。
- **整体变换**：`setTransform {x?, y?, rotation?}`，x/y 为显示宽高百分比 -100..100（右/下为正），rotation 顺时针 -360..360，可只传部分字段；头部始终会夹在渲染范围内，身体/裙摆/尾可能被裁切。`nudgeTransform {dx?, dy?, drotation?}` 是增量；`resetTransform` 只清零位移/旋转。
- **姿态序列** `playSequence`：见第 2 节。
- **桌面窗口的硬限制**：宽度最多 640，没有全屏/最大化 API；不要用 Win32 直接拉大桌宠窗口来伪装全屏（渲染尺寸由插件管理，画面会裁切）。要整屏效果用第 4 节的临时 overlay。`getState().sequence` 可看 `position` / `duration` / `playing` / `sample` / `clip`。

## 2. 自定义姿态序列（无需改插件）

内置预设（`listSequences`）：`hello`、`hop`、`pirouette`、`flash`、`tumble`、`drift`，单个约 2.2–4.1s。

**调用**

```json
{"method":"playSequence","args":{"preset":"wave-not-exist"}}
```

- 可用 `{"preset":"hello","loop":false}`，或 `{"preset":"hello","duration":1500}`（总毫秒），或 `{"preset":"hello","speed":1.2}`。`speed`（0.1–8）与 `duration` 二选一，同时给报 `bad_duration`。
- 省略 `loop` 时预设会循环；传 `loop:false` 只播一次，停在末帧；要恢复原视角/表情用 `stopSequence`。桌面右键菜单里的预设只播一次并自动恢复（和工具/API 的单次语义不同）。
- `pauseSequence`、`resumeSequence`、`seekSequence {ms}`、`stopSequence` 可控制播放；`setView`、`playMotion`、进入吸附也会退出序列。
- 工具 `playSequence` 也可以直接接收完整动作对象（内联 `frames`）。

**动作对象字段（0.2.15 起校验过的范围）**

| 字段 | 说明 |
| --- | --- |
| `frames` | 1–240 帧；`view` 必填（来自 `listViews`） |
| `duration`（帧） | 整数毫秒 16–60000，默认 350；是该帧起点到下一帧的过渡时长 |
| `x` / `y` | 舞台宽/高的百分比 -150..150，原点中心，右/下为正 |
| `scale` | 0.05–5，默认 1 |
| `rotation` | -3600..3600，顺时针正；0→360 转一圈 |
| `arc` | -100..100，舞台高百分比，正值向上抛 |
| `ease` | `smooth` / `linear` / `in` / `out` / `step` |
| `teleport` / `flip` | 布尔开关（瞬移 / 水平镜像） |
| `loop` | 自定义默认 false，预设默认 true |
| `speed` / `duration`（clip 级） | 二选一；speed 0.1–8；总时长 `duration` 必须在（帧总时长/8 .. 帧总时长/0.1）毫秒内 |

- 每帧的值是**该帧起点**的值；`duration` 是走向下一帧的时间。每时刻只画一张静态姿态图，所以自定义序列只能做整图的位移/缩放/旋转/换图，不能逐肢动画。
- 连续两帧保持 `view` 才能只做位移/缩放/旋转；`teleport:true` 跳过过渡瞬移到目标，下一帧视图才切换。
- 播放序列时表达式层和呼吸等实时变化不显示；要恢复表情先 `stopSequence`，再 `setExpression`。
- 做展示务必在末尾加回到原大小/原视角的收尾帧，否则会停在末帧。
- 桌宠内置预设会在桌宠页启用额外舞台留白；自定义序列用基础舞台，不会自动为了留白缩放。范围/枚举以 `src/pose-sequence.mjs` 为准（`normalizeSequence`；`src/controller.mjs:419` 的 `playSequence`）。

**几何（实测）**

- 姿态定位单位 `unit = min(H*0.72, W*0.9) / 1333`；锚点 `(x, y) = (W*(0.5+x/100), H*(0.5+y/100))`；正面头部中心大约在锚点上方 337.5 个模型像素。
- 在 1920×1080 舞台上（unit=0.5833），正面脸居中于 `x=0`、`scale=4` 时需要 `y≈73`。通用近似（高度主导时）：`y ≈ 33750 * scale * unit / H`。
- 桌面桌宠窗口（例如 360×640）无法展示整张 4 倍脸；不要把 overlay 的 `bigface.json` 当成桌宠窗口内的全屏效果。

**“大脸贴贴”动作（1920×1080 全屏 overlay 实测，总 3400ms）**

```json
{
  "name": "大脸贴贴",
  "loop": false,
  "speed": 1,
  "frames": [
    { "view": "front", "duration": 350, "x": 0, "y": 0, "scale": 0.85 },
    { "view": "front", "duration": 650, "ease": "in", "x": 0, "y": 0, "scale": 0.85 },
    { "view": "front", "duration": 1400, "ease": "smooth", "x": 0, "y": 73, "scale": 4 },
    { "view": "front", "duration": 600, "ease": "in", "x": 0, "y": 73, "scale": 4 },
    { "view": "front", "duration": 400, "x": 0, "y": 0, "scale": 0.85 }
  ]
}
```

满屏大约出现在开始后 1000–3000ms。换分辨率后要重新算 `y`；在不同 DPI 的显示器上要确认 Electron 的 DIP 坐标和物理像素的对应关系。

## 3. 窗口跟随（吸附）演示

插件自身不提供“把桌宠贴到指定窗口”的接口；`setDock(true)` 开启后，桌面端跟随**当前前台的非桌宠普通窗口**。要指定跟随目标，把目标窗口放到前台即可。

1. `getState` 记录原来的 `dock`、窗口矩形（目标应用）等；先确保没有在播姿态序列。
2. 用 Win32 `EnumWindows` / `GetWindowText` / `GetWindowThreadProcessId` 找到要演示的目标窗口（例如 DSH 主窗口）。**不要**把桌宠自己的 Electron 窗口（桌宠、气泡、主窗口）当成目标。插件本身不会移动别的窗口；外部可用 `SetWindowPos` 操作目标。
3. 调 `setDock(true)`，然后把目标窗口激活到前台。等一段时间（桌面端会周期采样前台窗口）。若桌宠自己的窗口成了前台，吸附会停在等待状态；重新把目标窗口放回前台。`getState().dock` 只能说明控制器状态，位置要看窗口/截图。
4. 移动/缩放目标时用 `SetWindowPos(..., SWP_NOACTIVATE)`，避免切换前台；桌宠会贴在目标上沿。最大化或全屏时：默认会触发“顶飞”并结束吸附（之后按 `getState` 判断是否要重新 `setDock(true)`）；用户勾选了“最大化或全屏时暂时隐藏”（`hideOnMaximize`）时会隐藏并在还原后继续跟随。
5. 演示完：`setDock(false)`，恢复目标窗口原来的矩形；看 `getState` 并确认桌宠回到普通位置。被移动的目标窗口不恢复会留下真实影响。

踩坑/细节：

- 桌宠吸附时会隐藏裙摆、腿、鞋、尾，露出高度由 `dockCut`（480–1170）决定，头部往下拖可只露头；桌宠本体保留表情/呼吸/说话/视点/点头/摇头/挥手和气泡，但暂停切视角、整体变换、跳跃、转身、姿态序列。
- 吸附中 `setSize`、`setOpacity` 仍有效，并会按比例保留露出高度。
- 右键开启的吸附不会持久化；AI / 控制桥的 `setDock(true)` 会被控制器记住，在桌宠启动/重连握手时重新下发。
- 系统桌面/任务栏/最小化窗口不是跟随目标；独占全屏、受保护桌面、更高权限应用可能挡住显示。
- 用 `Get-CimInstance Win32_Process` 查桌宠进程（命令行包含 `dsh-whale-live2d\desktop\main.mjs` 的 `electron.exe`）可帮助区分桌宠窗口。
- 0.2.15 修复过“恢复后左键丢失”；升级后如果桌宠对鼠标无响应，先看版本。
- 演示时不要把插件没有的能力说成有：插件只做吸附/跟随，移动其他窗口是我们额外做的。

## 4. 透明全屏大脸临时舞台（overlay）

桌面桌宠最大只有 640px 宽。要短暂盖满一块 1920×1080 屏幕、并保持背景透明，**不要改插件文件**，而是起一个临时的 Electron 窗口复用插件渲染器（`runtime/whale-puppet.mjs`）和资源：

- 窗口透明、无边框、不抢焦点、鼠标穿透、最上层、不占任务栏，播完自动退出。
- 复用插件渲染器的好处：同一套模型、姿态规则、`playSequence`；插件升级后自动跟着变。
- 需要插件目录和本地 Electron 缓存：
  - 插件：`%DSH_PROFILE_DIR%\node_modules\dsh-whale-live2d`（没设 `DSH_PROFILE_DIR` 时，常见位置是 `%USERPROFILE%\.dsh\profiles\desktop\node_modules\dsh-whale-live2d`）
  - Electron：`%LOCALAPPDATA%\dsh-whale-live2d\electron\dist\electron.exe`
- 下面 4 个文件放在一个临时目录（参考实测用 `%TEMP%\whale-bigface`）。不要放进插件包或 DSH 安装目录。

**package.json**

```json
{"name":"whale-bigface-overlay","version":"0.0.0","private":true,"main":"main.cjs"}
```

**bigface.json**：见第 2 节的“大脸贴贴”动作。

**index.html**

```html
<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>鲸鱼娘 · 大脸贴贴</title>
<style>
  html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: transparent; }
  #stage { display: block; width: 100vw; height: 100vh; }
</style>
</head>
<body>
<canvas id="stage"></canvas>
<script type="module">
import { WhalePuppet } from 'whale://plugin/runtime/whale-puppet.mjs';

const canvas = document.getElementById('stage');
const dpr = window.devicePixelRatio || 1;
canvas.width = Math.round(window.innerWidth * dpr);
canvas.height = Math.round(window.innerHeight * dpr);

const puppet = new WhalePuppet(canvas, 'whale://plugin/');
await puppet.load();
const ctl = puppet.controller;
ctl.setView('front');
ctl.setExpression('smile');
puppet.draw();
puppet.start();

window.startBigFace = async () => {
  const clip = await (await fetch('whale://app/bigface.json')).json();
  ctl.playSequence(clip);
  console.log('BIGFACE_PLAY ' + JSON.stringify(clip));
};
console.log('BIGFACE_READY');
</script>
</body>
</html>
```

**main.cjs**（已在 Windows 透明模式实际跑通；改动作时长时记得同步 `SHOT` 截图时间和 3650ms 关闭时间）

```js
const { app, BrowserWindow, protocol, screen } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

const APP_DIR = __dirname;
const PLUGIN = process.env.WHALE_PLUGIN || '';
const LOG = path.join(APP_DIR, 'run.log');
const SHOT = process.env.WHALE_SHOT || '';
function log(msg) {
  try { fs.appendFileSync(LOG, new Date().toISOString() + ' ' + msg + '\n'); } catch {}
}
process.on('uncaughtException', (err) => { log('uncaught ' + (err && err.stack || err)); app.quit(); });

protocol.registerSchemesAsPrivileged([
  { scheme: 'whale', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, bypassCSP: true } }
]);

const MIME = {
  '.html': 'text/html; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.cjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml',
  '.css': 'text/css; charset=utf-8', '.woff': 'font/woff', '.woff2': 'font/woff2'
};

app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');

app.whenReady().then(async () => {
  if (!PLUGIN || !fs.existsSync(PLUGIN)) {
    log('missing WHALE_PLUGIN: ' + PLUGIN);
    app.quit();
    return;
  }
  function resolveTarget(rawUrl) {
    const url = new URL(rawUrl);
    const base = url.hostname === 'plugin' ? PLUGIN : APP_DIR;
    const baseResolved = path.resolve(base);
    const rel = decodeURIComponent(url.pathname).replace(/^\/+/, '');
    const target = path.resolve(baseResolved, rel);
    if (target !== baseResolved && !target.startsWith(baseResolved + path.sep)) return null;
    return {
      data: fs.readFileSync(target),
      mime: MIME[path.extname(target).toLowerCase()] || 'application/octet-stream'
    };
  }
  if (typeof protocol.handle === 'function') {
    log('protocol: handle');
    protocol.handle('whale', (request) => {
      try {
        const r = resolveTarget(request.url);
        if (!r) return new Response('forbidden', { status: 403 });
        return new Response(r.data, { status: 200, headers: { 'content-type': r.mime } });
      } catch (err) {
        log('protocol error ' + request.url + ' : ' + err.message);
        return new Response('not found', { status: 404 });
      }
    });
  } else {
    log('protocol: registerBufferProtocol');
    protocol.registerBufferProtocol('whale', (request, callback) => {
      try {
        const r = resolveTarget(request.url);
        if (!r) return callback({ error: -6 });
        callback({ mimeType: r.mime, data: r.data });
      } catch (err) {
        log('protocol error ' + request.url + ' : ' + err.message);
        callback({ error: -6 });
      }
    });
  }

  const displays = screen.getAllDisplays();
  const target = displays.find(d => d.bounds.width === 1920 && d.bounds.height === 1080)
    || displays.find(d => d.bounds.width >= 1920 && d.bounds.height >= 1080)
    || screen.getPrimaryDisplay();
  log('displays ' + JSON.stringify(displays.map(d => ({ bounds: d.bounds, scale: d.scaleFactor }))) + ' -> ' + JSON.stringify(target.bounds));

  const win = new BrowserWindow({
    x: target.bounds.x, y: target.bounds.y,
    width: target.bounds.width, height: target.bounds.height,
    frame: false, show: false, focusable: false, skipTaskbar: true,
    resizable: false, movable: false, minimizable: false, maximizable: false,
    fullscreenable: false, hasShadow: false, transparent: true, backgroundColor: '#00000000',
    webPreferences: { backgroundThrottling: false, contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setIgnoreMouseEvents(true);
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.setMenuBarVisibility(false);

  win.webContents.on('console-message', (...args) => {
    let message = args[2];
    if (args[1] && typeof args[1] === 'object') message = args[1].message;
    log('console: ' + message);
  });
  win.webContents.on('did-fail-load', (_e, code, desc) => log('did-fail-load ' + code + ' ' + desc));

  const hardGuard = setTimeout(() => { log('hard guard quit'); app.quit(); }, 12000);

  win.webContents.once('did-finish-load', async () => {
    log('did-finish-load');
    let ready = false;
    for (let i = 0; i < 80; i++) {
      try {
        if (await win.webContents.executeJavaScript('Boolean(window.startBigFace)')) { ready = true; break; }
      } catch (err) { log('poll err ' + err.message); }
      await new Promise(r => setTimeout(r, 100));
    }
    if (!ready) { log('page never became ready'); app.quit(); return; }
    win.showInactive();
    log('shown');
    await new Promise(r => setTimeout(r, 250));
    try {
      await win.webContents.executeJavaScript('window.startBigFace()');
      log('sequence started');
    } catch (err) { log('start err ' + (err && err.stack || err)); }
    if (SHOT) {
      setTimeout(async () => {
        try {
          const image = await win.webContents.capturePage();
          fs.writeFileSync(SHOT, image.toPNG());
          log('screenshot saved ' + SHOT);
        } catch (err) { log('shot err ' + err.message); }
      }, 2100);
    }
    setTimeout(() => { log('closing'); clearTimeout(hardGuard); win.destroy(); app.quit(); }, 3650);
  });

  win.loadURL('whale://app/index.html');
});

app.on('window-all-closed', () => app.quit());
```

**启动（PowerShell）**

```powershell
$app = Join-Path $env:TEMP 'whale-bigface'
# 先确保上面四个文件已写到 $app：
# package.json / main.cjs / index.html / bigface.json
$profileDir = $env:DSH_PROFILE_DIR
if (-not $profileDir) { $profileDir = Join-Path $env:USERPROFILE '.dsh\profiles\desktop' }
$env:WHALE_PLUGIN = Join-Path $profileDir 'node_modules\dsh-whale-live2d'
$env:WHALE_SHOT = Join-Path $app 'shot.png'
# 关键：本会话 shell 里通常有 ELECTRON_RUN_AS_NODE=1；不清掉 Electron 会当 Node 跑
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
$exe = Join-Path $env:LOCALAPPDATA 'dsh-whale-live2d\electron\dist\electron.exe'
$p = Start-Process -FilePath $exe -Arguments @($app, '--enable-logging', "--user-data-dir=$app\ud") -WindowStyle Hidden -PassThru
$p.WaitForExit(15000) | Out-Null
Get-Content (Join-Path $app 'run.log') -Tail 20
```

**启动/排障坑**

- **`ELECTRON_RUN_AS_NODE=1`**：不清掉时 Electron 进程作为 Node 运行，常见表现是静默退出（exit 9、无日志），或直接报 `Cannot find module 'electron'`。当时 `electron.exe --version` 输出的 `v24.24.0` 是 Node 版本，不是 Electron 版本。设好环境后要重开进程，`run.log` 有 `protocol: handle` / `shown` / `sequence started` 才算成功。
- **窗口透明**：`transparent:true`、`backgroundColor:'#00000000'` 和页面 html/body `background: transparent` 缺一不可；不要给 body/#stage 画不透明背景。模板里 `#stage` 是 100vw×100vh 的透明画布。
- **目标屏幕**：模板按 Electron 的 `screen.getAllDisplays()` 的 DIP 边界找 `1920×1080` 的显示器（作者机器上是第二屏）；找不到会退到第一个 ≥1920×1080 或主屏。换显示器布局时改选择条件。Electron 坐标是 DIP，物理像素和它可能不同。
- **截图**：`WHALE_SHOT` 用的是 `webContents.capturePage()`，只能验证渲染器内容，不能证明桌面合成/透明。要证明透明，必须做 OS 级实屏截图（见下）；要证明整屏覆盖，确认目标显示器的物理边界。
- **CPU/点击**：`setIgnoreMouseEvents(true)` 让临时舞台点击穿透；别忘了 3650ms 关闭和 12s 防呆，不能留下常驻窗口。
- **隐私**：透明舞台下面的桌面/窗口会被实屏截图拍到；验证截图只作为临时证据，不上传、不写进长期仓库。
- 若你沿用过作者机器上的 `%TEMP%\whale-bigface`，里面可能还有当时的工作副本和截图（`shot.png`、`direct2.png`、`external.png`、`run.log`），但临时目录会被清理；以本手册的模板为准。

**OS 实屏验证（踩过的 DPI 坑）**

```powershell
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class DpiAwareness {
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr value);
}
'@
[DpiAwareness]::SetProcessDpiAwarenessContext([IntPtr](-4)) | Out-Null
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$screen = [System.Windows.Forms.Screen]::AllScreens |
  Where-Object { $_.Bounds.Width -eq 1920 -and $_.Bounds.Height -eq 1080 } |
  Select-Object -First 1
$b = $screen.Bounds
$bmp = [System.Drawing.Bitmap]::new($b.Width, $b.Height)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)
$bmp.Save((Join-Path $env:TEMP 'whale-bigface\direct2.png'), [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $bmp.Dispose()
```

- 要先在加载 WinForms/System.Drawing **之前**调用 `SetProcessDpiAwarenessContext(-4)`（PER_MONITOR_AWARE_V2）。只用 `SetProcessDPIAware()` 会拿到被系统虚拟化的坐标：作者机器曾得到 DISPLAY2 `3840,0 2880×1620`，与实际的 `2560,0 1920×1080` 不一致，截屏会错位。
- 参考实测：Electron `getAllDisplays()` 报第一屏 DIP `{0,0,1707,1067}`、scale 1.5，第二屏 `{1707,0,1920,1080}`、scale 1；per-monitor-v2 物理坐标第一屏 `0,0 2560×1600`、第二屏 `2560,0 1920×1080`。这些值会随显示设置变化，使用前重新查询。
- 成功的透明效果：`direct2.png` 中能看到桌面和 DSH 窗口从鲸鱼娘周围透出，说明 `transparent` 合成成立，而不仅仅是 renderer 截图透明。

## 5. 验证、记录与恢复清单

- 对话用表情/动作：改完 `getState` 看重连、绑定是否还在；如果只做短动作，不用把每个动作都 `getState` 一遍，但重要演示要确认。
- 序列：`getState().sequence.playing`，结束用 `stopSequence`；需要保留某帧时记得 `stopSequence` 后的视角/表情恢复。
- 外观：`setSize` 后检查 `getState().size`；恢复用记录的原值，不要盲用 `reset`（会顺带清位移和吸附）。
- 吸附：结束 `setDock(false)`，还原目标窗口矩形；如果之前动过目标窗口，别忘恢复；桌宠窗口位置本身由插件管理。
- 改过桌面状态或进行全屏 overlay：确认没有残留 Electron/overlay 进程，目标显示器和桌宠本体表现正常后再向用户汇报。
- 同一次会话里跑过 `WhalePuppet` overlay 后，桌宠本体（desktop profile 自带的实例）不会被重启，也不必重启；两者互相独立。

## 6. 核对值与资料位置（作者机器 2026-12-28，可能变化）

- DSH profile：`desktop`；profile 目录 `%USERPROFILE%\.dsh\profiles\desktop`；插件目录 `%USERPROFILE%\.dsh\profiles\desktop\node_modules\dsh-whale-live2d`；版本 0.2.16（功能基线 0.2.15）；仓库 github.com/luodenghua327/dsh-whaleLive2D。
- 内置 `README.md`：AI/Fn/MCP API 在约 407–495 行；自定义动作格式在约 199–289 行；桌面吸附说明在 `desktop/README.md` 1–162 行；0.2.16 的更新说明在 README 顶部（L7–13）。
- 源码关键点（做扩展或升级复核时用）：`src/pose-sequence.mjs:5` 的 `PLAYBACK_SPEED_SPEC`、`normalizeSequence`；`src/controller.mjs:419` 的 `playSequence`；`desktop/main.mjs:22` 的 `ASPECT = 1280 / 720` 与 `:143-145` 的 `windowSize(width)`；桌宠窗口宽度校验在 `desktop/main.mjs:400` / `:667` / `:682`。
- 控制桥地址：`http://127.0.0.1:8765`（`pilosa.plugin.json` 的 `bridgePort` 默认 null = 默认端口；可通过 profile 配置改）。桌宠进程通常由 DSH 桌面插件自动启动：`electron.exe ...\desktop\main.mjs --bridge http://127.0.0.1:8765`。Electron 可执行文件在 `%LOCALAPPDATA%\dsh-whale-live2d\electron\dist\electron.exe`。
- 桌面端状态文件：`%APPDATA%\dsh-whale-live2d-desktop\desktop-state.json`，存普通位置、width、opacity、dockRatio、dockCut（480–1170）、keepDockOnPull、hideOnMaximize；不要和 DSH profile 的配置文件混淆。
- 作者机器旧实测工件（可能被清理）：`%TEMP%\whale-bigface\`，内含 overlay 的 main.cjs / index.html / bigface.json / shot.png / direct2.png / external.png / run.log。
- 数据边界：不要改官方 `~\.dsh` 与 DSH 安装目录；测试/演示用独立目录与隔离 profile，结束清理；用户数据（`%APPDATA%\dsh-whale-live2d-desktop`、`%LOCALAPPDATA%\dsh-whale-live2d`）与 DSH profile 配置不要混淆。
