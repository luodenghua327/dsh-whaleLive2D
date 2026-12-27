![鲸鱼娘分层木偶：正面、抬头与侧面视角](preview.svg)

**鲸鱼娘 Live2D** 是 DeepSeek 鲸鱼娘 Q 版桌面角色（DSH 插件）：正面分层木偶与呼吸形变、12 个表情、11 个视角（大角度与整体转身）、单图姿态动画与实时位移/旋转控制。非官方社区同人作品，与 DeepSeek 官方无关。

## 启用后得到什么

- AI 通过 `dsh-whale-live2d__invoke` 切换表情、视角、嘴型、视线和动作，或控制位置、旋转和姿态序列。工具只更新本地角色状态。
- 主对话中，指引鼓励 AI 在问好时挥手、认同时点头、被夸时露出害羞的表情。通常一轮选一个反应。说“只要文字”或“保持姿势”，可让 AI 暂停主动互动。待机动画仍按原设置运行。
- cordis 服务 `ctx.whaleLive2d`：把同一套控制 API 暴露给其它插件。
- DSH 右下角的鲸鱼按钮可以启动或停止桌宠、打开演示页和查看本机控制桥状态。要看 AI 互动，请打开挂件里的演示页或 Windows 桌宠。
- Windows 默认自动启动桌宠，首次可能需要下载约 150 MB 的 Electron。控制桥默认从 `127.0.0.1:8765` 开始选择空闲端口。

## 聊天和鼠标互动

- 插件启动的 Windows 桌宠默认显示对话气泡，右键「对话气泡」可以关闭。思考时只轮换本地中文短词。回复时气泡持续更新，显示最新三行，结束后约 5.5 秒淡出。
- 气泡使用私有进程通道。插件不读取推理正文，气泡功能不记录回复，也不向网页或控制桥发送回复。独立启动的桌宠没有此通道，网页只试播示例文字。
- 在桌宠或网页主演示页的正面分层视角轻点呆毛或尾巴，只有点中的部位会弹动。按住呆毛左右拖动再停住，鲸鱼娘会惊讶地张嘴，身体来回摆动，发梢慢半拍跟上。松手后约 2.8 秒停稳。
- 快速拖动、突然加速时会自动限制摆动和滑行。桌宠右键菜单和网页「正面待机」里有「分层惯性」，默认关闭。打开后，躯干、整条裙子和双脚各自回摆，围裙随裙面运动。桌宠会记住选择。
- 提起尾巴时她会脸红、眯眼，悬停时身体侧倾约 76°。松手后她先绕重心回正，双脚落稳后身体还会晃几下。快速甩动时会顺势滑一小段。靠近边缘时优先保留完整头部。整图视角和单图预设仍可普通拖动。

## 安装 / 更新 / 卸载

- DSH 界面：插件页 → 添加插件 → 安装第三方插件 → 填 `github:luodenghua327/dsh-whaleLive2D`（或使用 Release 里的 `dsh-whale-live2d.tgz`）。
- CLI：`dsh plugin --profile <profile> add github:luodenghua327/dsh-whaleLive2D`；卸载 `dsh plugin --profile <profile> remove dsh-whale-live2d`。
- 要求 DSH >= 0.2.2-rc.5（仅在 0.2.2-rc.5 实测；0.3 / 0.4 未实测）。零 npm 依赖、无构建脚本。
- 完整文档、截图、控制 API 表、安全说明与验证记录：<https://github.com/luodenghua327/dsh-whaleLive2D#readme>。

## 限制与许可

- 桌面悬浮窗仅 Windows；macOS / Linux 使用演示页、工具或 MCP 兜底。聊天页内始终不显示角色。
- 代码与素材按 MIT License 发布；头部按压动作与手感致谢 `dsh-whale-widget` v0.4.2（MeteorNOX，MIT）。素材由作者本人用 AI 工具绘制并补全（作者确认，非独立核实）；素材来源、角色题材来源（社区同人形象；部分社区参考资料标注 CC BY-NC-SA 4.0，本插件未使用其图片）与 takedown 政策见 [`PROVENANCE.md`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/PROVENANCE.md)、[`ASSETS.md`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/ASSETS.md)、[`LICENSE-ASSETS.md`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/LICENSE-ASSETS.md)。
