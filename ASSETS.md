# 素材来源清单

标记说明：
- **原有**：来自作者本人的 `DeepSeek-Whale-Live2D` v6 交付包 `交付_v6/layers/`（本机交付路径 `D:\newgame\artwork\DeepSeek-Whale-Live2D\交付_v6\layers`，不随仓库发布），字节未改。
- **补全**：在原有图层上拆分或修补得到，用于补齐原素材缺失的部分。
- **新增**：本次新制作，原素材中不存在。

## 0.1.6 头部点击

点击时在角色绘制坐标中做一次全身缩放，所有素材与 0.1.5 一致。

**出处**：头部“下压挤压 + 回弹”的动作与手感参考自 `dsh-whale-widget` v0.4.2（作者 MeteorNOX，<https://github.com/MeteorNOX/DeepSeek-Balance-Whale-Widget>，MIT License；本机参考路径 `%USERPROFILE%\.dsh\profiles\desktop\node_modules\dsh-whale-widget`）。沿用的参数：下压到高度 88% / 宽度 105%、以脚底（底部）为支点、0.22 秒 `cubic-bezier(.34, 1.56, .64, 1)` 的带超调回弹曲线。本插件按自己的时钟与 Canvas 2D 变换独立实现（点按触发：按下即完整播放下压 + 回弹），**未引入参考项目的图片、声音或程序文件**；参考项目的交互是“按住保持压扁、松开回弹”，与本插件的点按行为不同。参考项目的代码按 MIT 许可，其美术/音效素材不在 MIT 覆盖范围（见其 [`PROVENANCE.md`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/PROVENANCE.md)），本插件未使用这些素材。详见 [README「致谢与出处」](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/README.md#致谢与出处) 与 [LICENSE-ASSETS.md](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/LICENSE-ASSETS.md)。

## 0.1.5 正面补画

以旧版正面分层、合成图和 0.1.3 的独立眼睛为参照。保留原画可用的部分，根据相邻色块、描边和褶皱重建被遮挡的地方。看不到的部分属于推绘。所有左右方向按画面划分。

![补画区域检查](https://github.com/luodenghua327/dsh-whaleLive2D/raw/main/demo/screenshots/13_underpaint.png)

### 新贴图（assets/idle/）

| 文件名（均为 PNG） | 数量 | 拆分与补画内容 |
|---|---:|---|
| Face、Fringe、Fringe_Shadow | 3 | 额头、双颊与眼眶下的肤色连续。前发、投影和脸底分开，投影在眼睛下面，刘海盖在眼睛上面 |
| Hair_Back、Hair_Side_L、Hair_Side_R、Lock_L、Lock_R | 5 | 补齐后脑和肩后长发，去除后发上的五官与发饰残留。两束鬓发单独摆动 |
| Ahoge、Ribbon_L、Ribbon_R、Fin_L、Fin_R | 5 | 重建呆毛根部、左右发带和两侧鱼鳍的边缘。鱼鳍向头后延伸 |
| Bodice、Bow | 2 | 延长颈部，补出衣领、肩带、衣身和金边。领结及胸针独立，补齐原先压在手掌下面的折面 |
| Sleeve_L、Sleeve_R、Hand_L、Hand_R | 4 | 左右手各自闭合描边，补齐下方的袖口、内部折影和肩袖。手掌与领结分开 |
| Apron、Skirt、Legs、Tail | 4 | 补齐腰结、围裙后的裙面与褶皱、裙下腿部和尾根，保留裙摆花边与尾鳍高光 |

共 23 张透明贴图。原始画布为 1152 × 2048。贴图按内容裁切，四边各留 2 像素透明区。[`runtime/model.json`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/runtime/model.json) 的 `idleLayers` 按从后到前排列，`at` 为贴图左上角坐标，`size` 为裁切尺寸。另复用旧鞋子和两个动态绘制区域，其中 `Features` 组合腮红和眼部，`Accents` 组合嘴型和特效。表情对应的眼珠、眼眶、睫毛、嘴型及特效仍取自下方清单。

### 美术修改与导出

运行插件不需要 Python。使用工具时在插件目录运行，需 Pillow，重绘时另需 NumPy。

- `python tools/export_idle_art.py --out neutral.psd` 或 `python tools/export_idle_art.py --out neutral.ora` 导出默认静止正面的 30 个可编辑像素层。图层用中文和素材名标注，保留位置与透明度。导出工具拒绝覆盖已有文件。文件只含默认表情，其他眼型和嘴型在 `assets/expr/`。
- 手工修改时，保留贴图文件名、大小及透明边距。将编辑后的部件按 `at` 和 `size` 裁回原范围，再替换对应 PNG。修改前先备份。若需要扩大边界，需同步修改坐标和尺寸，检查动作范围。
- `python tools/preview_expr.py` 输出新版 12 表情预览。加 `--classic` 预览原分层。`npm run build:idle` 把修改后的贴图和程序装入离线检查页。修改分层稿不会自动改变插件。
- `python tools/complete_idle_art.py` 仅报告拟生成的图层和范围。加 `--write` 会根据脚本重新生成全部 23 张补画并更新模型中的 `idleLayers`，会覆盖手工修改的同名贴图。此步骤不改原始眼睛、旧分层、表情或姿态图。

## 原分层与复用图层（assets/layers/）

| 文件 | 标记 | 说明 |
|---|---|---|
| Ahoge.png, Apron.png, Arm_L.png, Arm_R.png, Body.png, Eyes.png, Face.png, Fin_R.png, Hair_Back.png, Hair_Side_L.png, Hair_Side_R.png, Hand_L.png, Hand_R.png, Legs.png, Ribbon_L.png, Ribbon_R.png, Shoes.png, Skirt.png, Tail.png | 原有 | 与交付_v6 原文件逐字节一致。Eyes.png、Face.png、Body.png、Apron.png 保留作对照，运行时不用 |
| Face_Base.png | 补全 | 从原 Face 中去掉 ω 嘴，嘴部区域补成肤色。保留作对照，运行时改用 Face_NoEyes.png |
| Face_NoEyes.png | 补全 | 从 Face_Base 去掉眼睛，重新补齐眼眶和眼珠原来覆盖的肤色区域，保留发际线和脸部阴影 |
| Eyes_Open.png | 补全 | 默认睁眼的眼白和睑下灰影 |
| Eyes_Iris.png | 补全 | 默认蓝色眼珠和高光，视线变化时只移动这一层 |
| Eyes_Orbit.png | 补全 | 默认固定眼眶的黑边。它不随视线移动，避免眼珠移动时出现第二圈黑边 |
| Eyes_Lash_L.png, Eyes_Lash_R.png | 补全 | 默认左眼和右眼各一层睫毛，包含统一厚度的上弧和眼角收尖 |
| Eyes_Socket.png | 补全 | 旧版眼窝蒙版，仅供对照。0.1.3 眨眼改用三档独立眼型 |
| Face_Bangs.png | 补全 | 从 Face_Base 分离的刘海，画在眼睛和眼部表情之后，避免表情盖住刘海 |
| Mouth_Omega.png | 补全 | 从原 Face 中分离出的 ω 嘴 |
| Fin_L.png | 补全 | 原 Fin_L 带一块多余的蓝色碎片，已清除 |
| Sleeve_L.png, Sleeve_R.png | 补全 | 原素材手臂只有一小段袖子，这里把左右袖子拆成独立图层 |
| Body_nosleeve.png, Apron_nosleeve.png | 补全 | 从 Body / Apron 中按蒙版去掉袖子区域，其余像素不变 |
| Arms_Underpaint.png | 补全 | 袖子底下的补色层。袖子摆动时不会露出空洞；静止姿势与原合成图一致 |
| front_composite.png | 原有 | 交付_v6 的正面合成图，与 views/front.png 相同 |

## 表情部件（assets/expr/）

| 文件 | 标记 | 用途 |
|---|---|---|
| mouth_omega.png | 补全 | 与 Mouth_Omega.png 相同 |
| mouth_closed.png, mouth_smile.png, mouth_frown.png, mouth_wavy.png, mouth_open_small.png, mouth_open_wide.png, mouth_grin.png, mouth_pout.png | 新增 | 替换嘴型 |
| eyes_closed.png, eyes_happy.png, eyes_wink_l.png, eyes_wink_r.png | 新增 | 闭合侧只绘制加粗的弧线与外眼角。左右按画面方向区分 |
| eyes_sad.png, eyes_angry.png, eyes_sleepy.png | 新增 | 难过、生气和困倦各自的眼白、眼眶和上睫毛 |
| eyes_blink_high.png, eyes_blink_mid.png, eyes_blink_low.png | 新增 | 眨眼依次经过的三档眼型 |
| iris_angry.png, iris_sad.png, iris_sleepy.png, iris_blink_high.png, iris_blink_mid.png, iris_blink_low.png | 新增 | 与各自眼型配套的蓝色虹膜和反光。眼眶固定，高光跟随视线 |
| blush_soft.png, blush_strong.png | 新增 | 腮红 |
| fx_anger.png, fx_sweat.png, fx_tear.png | 新增 | 怒气、汗滴、泪滴 |

表情组合：默认 neutral、闭眼 blink、说话 talk_open 沿用原素材已有的状态；开心 happy、微笑 smile、惊讶 surprised、难过 sad、生气 angry、害羞 shy、困倦 sleepy、眨眼俏皮 wink、困扰 troubled 为新增的 9 个表情。

## 视角素材（assets/views/）

| 文件 | 集合 | 标记 | 说明 |
|---|---|---|---|
| front.png | 正面 | 原有 | 交付_v6 正面合成图 |
| angle_look_up.png | 大角度面对屏幕 | 新增 | 仰头向上看 |
| angle_look_down.png | 大角度面对屏幕 | 新增 | 低头向下看 |
| angle_turn_left_face_viewer.png | 大角度面对屏幕 | 新增 | 身体向左转，脸仍面向屏幕 |
| angle_turn_right_face_viewer.png | 大角度面对屏幕 | 新增 | 身体向右转，脸仍面向屏幕 |
| turn_three_quarter_left.png | 整体转身 | 新增 | 左前四分之三 |
| turn_three_quarter_right.png | 整体转身 | 新增 | 右前四分之三 |
| turn_side_left.png | 整体转身 | 新增 | 左侧 |
| turn_side_right.png | 整体转身 | 新增 | 右侧 |
| turn_back_three_quarter.png | 整体转身 | 新增 | 后四分之三 |
| turn_back.png | 整体转身 | 新增 | 背面 |

视角素材是按 v6 Q 版鲸鱼娘的形象用图像生成制作、再抠出透明背景并统一到 1152×2048 画布的整图，不是分层。

## 0.1.4 单图动作的素材使用方式

动画室和插件播放序列时共用上表 11 张现有 PNG。源图和 0.1.3 眼部图层均未改动。正面在序列中直接使用 `front.png`，退出序列后恢复原有分层绘制。

每张图的躯干中心记录在 [`runtime/model.json`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/runtime/model.json) 的 `views.<id>.anchor` 中，单位是原图像素。位置、旋转和缩放围绕它计算，避免各个视角因尾巴朝向和透明边距不同而左右跳位。侧背只有一张 `turn_back_three_quarter.png`，另一方向通过水平镜像取得，衣饰等不对称细节也会随之翻转。

六个预设在同文件的 [`sequences`](https://github.com/luodenghua327/dsh-whaleLive2D/tree/main/demo/sequences) 中。六连演示单独存为 [`demo/sequences/showcase.json`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/demo/sequences/showcase.json)。浅海背景、气泡与波浪由编辑器绘制，可切换到白色或透明背景。独立版 [`demo/姿态动画室.html`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/demo/姿态动画室.html) 内嵌这 11 张图片、动作配置和编辑器代码。含角色的文件（含本页内嵌的图片与导出结果）随插件按 MIT License 发布；再分发请保留 [`LICENSE`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/LICENSE)、[`LICENSE-ASSETS.md`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/LICENSE-ASSETS.md) 与非官方同人声明。

## 生成脚本（tools/）

0.1.3 的眼部素材由 draw_eyes.py 生成。它从 Face_Base 和 Hair_Back 取材，补绘原来被眼睛遮住的脸底。STYLES 中每个眼型分别指定眼睑位置、斜率、弧度、睫毛宽度、眼眶宽度和眼眶底部位置。直接运行只列出范围，加 --write 才会替换派生图层，保留原始 Eyes.png。依赖 Pillow 和 NumPy。

preview_expr.py 用 Pillow 按 runtime/model.json 生成 12 个静态表情的预览。旧版 make_expressions.py 只供追溯，生成的旧眼型不能覆盖本版素材。其他历史制作脚本保留在 tools/ 下。运行插件无需 Python。

## 许可、出处与权利主张

- 本插件代码与美术素材按 **MIT License** 发布，见 [LICENSE](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/LICENSE)；素材与授权说明见 [LICENSE-ASSETS.md](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/LICENSE-ASSETS.md)。角色为非官方社区同人形象，与 DeepSeek 官方无关，未获得官方授权或背书。
- `原有` 素材为作者本人 `DeepSeek-Whale-Live2D` v6 交付包中的 `交付_v6\layers`（本机交付路径 `D:\newgame\artwork\DeepSeek-Whale-Live2D\交付_v6\layers`，不随仓库发布；字节未改）；补全、拆分与新增素材由作者本人完成。作者本人（仓库维护者）确认：角色美术素材由作者使用 AI 图像生成工具绘制，并在此基础上完成补全、拆分与新增（非独立核实，不构成法律结论）。本清单保留上述来源路径与标记以便追溯。
- 角色题材与来源：角色为社区共同创作的“大肥鱼 / 鲸鱼娘”同人形象，没有唯一标准人设；制作时参考过社区公开资料（社区资产库与 aigengtu.com 的大肥鱼三视图；该资料页把部分社区形象标注为 CC BY-NC-SA 4.0，并注明按非商业同人处理、不构成商业授权）。**本插件未直接使用上述站点的图片文件**；原始层来自作者本人交付包（19 个分层 PNG 与交付一致），补画与新增为作者本人所为。MIT 仅覆盖作者有权许可的部分；角色题材与参考图的第三方权利未逐一核实，不构成法律结论；权利人可按 takedown 流程提出，核实后替换或移除。详见 PROVENANCE.md。
- 0.1.6 头部按压的出处：动作与手感参考 `dsh-whale-widget` v0.4.2（MeteorNOX，<https://github.com/MeteorNOX/DeepSeek-Balance-Whale-Widget>，MIT License），沿用下压比例（0.88 高 / 1.05 宽）、底部支点与 0.22 秒 `cubic-bezier(.34, 1.56, .64, 1)` 回弹手感；未引入参考项目的图片、声音或程序文件。参考项目交互为“按住保持压扁、松开回弹”，与本插件的点按触发不同。详见 README「致谢与出处」。
- 如认为本插件中的素材侵犯了你的权利，请在发布仓库开 issue（或通过发布页提供的联系方式）说明**文件名**与**依据**；核实后会立即替换或移除，不附加其它条件。也欢迎提供可自由再分发的替代素材。
