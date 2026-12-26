# 素材与授权说明（MIT）

- 本插件（代码、运行时、演示页与角色美术素材）按 **MIT License** 开源发布，完整许可文本见同目录 `LICENSE`（版权行记为 `lfai-whale-live2d contributors`）。
- 角色为 DeepSeek 鲸鱼娘 Q 版形象，属**非官方**社区同人作品，与 DeepSeek 官方无关，未获得官方授权或背书；插件名称与描述中的“DeepSeek 鲸鱼娘”仅用于说明角色题材来源，不代表官方产品。
- 据素材提供方（项目贡献者）自述：本插件使用的全部美术素材均由贡献者使用 AI 图像生成工具生成，并在此基础上完成补全、拆分与新增（表情部件、大角度面对屏幕视角、整体转身视角）。本说明仅按贡献者自述记录素材来源，**不构成法律结论**。
- 素材构成与逐项来源见 [ASSETS.md](ASSETS.md)：`原有` 素材来自素材提供方交付的 `DeepSeek-Whale-Live2D` v6 交付包 `交付_v6/layers/`（本机交付路径 `D:\newgame\artwork\DeepSeek-Whale-Live2D\交付_v6\layers`，非公开路径；由提供方/贡献者提供，字节未改）；`补全`、`新增` 素材为贡献者在原有素材基础上制作。后续如引入非自生成素材，应在 `ASSETS.md` 中单独标注其来源与许可。
- **角色题材与来源**：角色为社区共同创作的“大肥鱼 / 鲸鱼娘”同人形象，没有唯一标准人设；制作时参考过社区公开资料（社区资产库、aigengtu.com 的大肥鱼三视图；该资料页把部分社区形象标注为 CC BY-NC-SA 4.0，并注明按非商业同人处理、不构成商业授权）；**本插件未直接使用上述站点的图片文件**。角色题材与参考图的第三方权利未逐一核实，不构成法律结论；详见 [PROVENANCE.md](PROVENANCE.md)。

- **头部按压效果出处**：0.1.6 起“点头部 → 全身挤压 + 回弹”的动作与手感参考自 `dsh-whale-widget` v0.4.2（作者 MeteorNOX，<https://github.com/MeteorNOX/DeepSeek-Balance-Whale-Widget>，MIT License；本机参考路径 `%USERPROFILE%\.dsh\profiles\desktop\node_modules\dsh-whale-widget`）。沿用的参数：下压到高度 88% / 宽度 105%，以脚底（底部）为支点；0.22 秒 `cubic-bezier(.34, 1.56, .64, 1)` 的带超调回弹曲线。本插件为独立的 Canvas 2D 实现（点按触发），**未使用参考项目的图片、声音或程序文件**；参考项目的代码按 MIT 许可，其美术/音效素材不在 MIT 覆盖范围（见其 `PROVENANCE.md`），本插件未使用这些素材。详见 README「致谢与出处」。
- 插件代码为零依赖的 JavaScript，可随项目自由修改、再分发与商用（遵循 MIT 许可及 `LICENSE` 中的版权与免责声明）。
- 本插件不是 Live2D Cubism 模型，不包含 `.moc3`、`.model3.json`，也不依赖 Cubism SDK 及其授权。
- 权利主张：如认为本插件中的素材侵犯了你的权利，请在发布仓库开 issue（或通过发布页提供的联系方式）说明**文件名**与**依据**；核实后会立即替换或移除，不附加其它条件。也欢迎提供可自由再分发的替代素材。
