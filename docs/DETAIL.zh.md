![鲸鱼娘分层木偶：正面、抬头与侧面视角](preview.svg)

**鲸鱼娘 Live2D** 是 DeepSeek 鲸鱼娘 Q 版桌面角色（DSH 插件）：正面分层木偶与呼吸形变、12 个表情、11 个视角（大角度与整体转身）、单图姿态动画与实时位移/旋转控制。非官方社区同人作品，与 DeepSeek 官方无关。

## 启用后得到什么

- 模型可调用的工具 `dsh-whale-live2d__invoke`（参数 `{ method, args }`）：切换表情、视角（含大角度/转身）、嘴型、视线、动作，设置整体位移/旋转，播放姿态序列。所有改动只更新本地内存状态：不读写文件、不启动进程、不发起网络请求。
- cordis 服务 `ctx.whaleLive2d`：把同一套控制 API 暴露给其它插件。
- **不向 DSH 网页注入界面**，聊天页里不会出现角色。要看到角色，请另行启动：
  - 离线演示页：`npm run demo` → `http://127.0.0.1:8765/`（零依赖，Node ≥ 18）；或直接打开仓库自带的 [`demo/待机与补画.html`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/demo/待机与补画.html) / [`demo/姿态动画室.html`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/demo/姿态动画室.html)。
  - 可选的 Windows 桌面悬浮窗：[`desktop/start.cmd`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/desktop/start.cmd)（需 PATH 上有 Node ≥ 18 与 npm；首次联网安装 Electron，约 370 MB；仅 Windows）。
  - 可选的本机控制桥（默认关闭）：在 profile 的 [`cordis.patch.yml`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/cordis.patch.yml) 中按 id 覆盖本插件行的 `config: { bridgePort: 8765 }`，开放 `GET /api/state`、`GET /api/events`、`POST /api/invoke` 与 `/demo/`。

## 安装 / 更新 / 卸载

- DSH 界面：插件页 → 添加插件 → 安装第三方插件 → 填 `github:luodenghua327/dsh-whaleLive2D`（或使用 Release 里的 `dsh-whale-live2d.tgz`）。
- CLI：`dsh plugin --profile <profile> add github:luodenghua327/dsh-whaleLive2D`；卸载 `dsh plugin --profile <profile> remove dsh-whale-live2d`。
- 要求 DSH >= 0.2.2-rc.5（仅在 0.2.2-rc.5 实测；0.3 / 0.4 未实测）。零 npm 依赖、无构建脚本。
- 完整文档、截图、控制 API 表、安全说明与验证记录：<https://github.com/luodenghua327/dsh-whaleLive2D#readme>。

## 限制与许可

- 桌面悬浮窗仅 Windows；macOS / Linux 使用演示页、工具或 MCP 兜底。聊天页内始终不显示角色。
- 代码与素材按 MIT License 发布；头部按压动作与手感致谢 `dsh-whale-widget` v0.4.2（MeteorNOX，MIT）。素材由作者本人用 AI 工具绘制并补全（作者确认，非独立核实）；素材来源、角色题材来源（社区同人形象；部分社区参考资料标注 CC BY-NC-SA 4.0，本插件未使用其图片）与 takedown 政策见 [`PROVENANCE.md`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/PROVENANCE.md)、[`ASSETS.md`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/ASSETS.md)、[`LICENSE-ASSETS.md`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/LICENSE-ASSETS.md)。
