# Provenance and licensing

This file records where the code and art in this repository come from and how they may be used. It is the project's own provenance record, not a legal opinion.

## Code

- `src/`, `runtime/`, `mcp/`, `scripts/`, `tools/`, `test/`, `desktop/`, [`demo/*.mjs`](https://github.com/luodenghua327/dsh-whaleLive2D/tree/main/demo), [`demo/*.html`](https://github.com/luodenghua327/dsh-whaleLive2D/tree/main/demo), [`demo/*.css`](https://github.com/luodenghua327/dsh-whaleLive2D/tree/main/demo), [`cordis.patch.yml`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/cordis.patch.yml), [`package.json`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/package.json), `build-idle` / `build-studio` outputs — original work by the dsh-whale-live2d contributors, released under the MIT License (see [`LICENSE`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/LICENSE)).
- Head-press squeeze/rebound effect (0.1.6) was inspired by `dsh-whale-widget` v0.4.2 by MeteorNOX (<https://github.com/MeteorNOX/DeepSeek-Balance-Whale-Widget>, MIT License). Only the press ratio (0.88 height / 1.05 width), bottom pivot and the 0.22 s `cubic-bezier(.34, 1.56, .64, 1)` rebound feel are reused; the implementation here is an independent Canvas 2D state machine in [`runtime/head-press.mjs`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/runtime/head-press.mjs). No image, sound or program file from that project is included. The reference project's interaction is press-and-hold; this plugin is tap-triggered. See the "致谢与出处" section in [`README.md`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/README.md).
- Runtime: zero npm dependencies. On the DSH host side it is a plain cordis plugin (`apply`, `ctx.provide`, optional `ctx.tools.register`); see [`src/index.mjs`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/src/index.mjs). The MCP fallback ([`mcp/server.mjs`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/mcp/server.mjs)) is stdio JSON-RPC and also has no dependencies.

## Art and assets

- `assets/layers/`, `assets/views/`, `assets/expr/`, `assets/idle/` — layered whale-girl artwork and derived layers. The "原有" (original) material comes from the author's own DeepSeek-Whale-Live2D v6 delivery (`交付_v6/layers/`); the rest (underpaint, new expressions, large-angle views, turnaround views, idle layers) was added by the author. The author confirms that the artwork was produced with AI image-generation tools and then completed, split and extended by hand (not independently verified; not a legal conclusion). [`ASSETS.md`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/ASSETS.md) lists the files and marks originals / additions; [`LICENSE-ASSETS.md`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/LICENSE-ASSETS.md) states the licensing position.
- [`assets/icon.png`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/assets/icon.png) and [`docs/preview.svg`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/docs/preview.svg) — derived from the same artwork (a head crop; three poses on a gradient banner) for the DSH plugin icon and detail page. Same MIT terms as the art.
- `demo/screenshots/` — screenshots of this plugin's own pages.
- `desktop/` — optional Windows Electron overlay. Electron is not part of this repository: [`desktop/start.cmd`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/desktop/start.cmd) installs it on first run (the `desktop/node_modules/` directory, if present locally, is git-ignored). Electron itself is MIT-licensed; its license ships with the installed package.
- No TohsakaRin or other "local only / no redistribution" material is included.

## Character concept and sources

- The character is the community-created "DeepSeek whale girl / dafeiyu" (大肥鱼 / 鲸鱼娘), a fan character with no single canonical design. This project is an unofficial fan work and is not affiliated with or endorsed by DeepSeek.
- The artwork here was produced from the author's own `DeepSeek-Whale-Live2D` v6 delivery (source.png 1152×2048, 20-layer PSD, 19 layer PNGs; see [`ASSETS.md`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/ASSETS.md)). The author confirms it was generated with AI image tools (Qwen/Bailian, Magnific/SUPIR upscaling according to the project's notes; a "豆包AI生成" mark and a forwarded claim of Seedream 5.5 are unverified context) and then manually split, inpainted and extended (not independently verified).
- Community reference material consulted while designing the character includes the community asset library and the dafeiyu turnaround sheet on aigengtu.com; some community images there are marked CC BY-NC-SA 4.0 and described as non-commercial fan work. **No image files from those sites are included in this plugin**: the 19 original layer PNGs match the provider delivery byte-for-byte (SHA-256 checked), and the 115 images carry no text metadata.
- The MIT license covers what the author is entitled to license. Third-party rights in the character concept and reference images have not been individually verified, and this record is not a legal conclusion. Rights holders may open a takedown issue and we will replace or remove the material after review.
- 中文要点：角色为社区共同创作的“DeepSeek 鲸鱼娘 / 大肥鱼”同人题材，没有唯一标准人设；本插件为非官方同人，与 DeepSeek 官方无关。美术来自作者本人的 `DeepSeek-Whale-Live2D` v6 交付包；作者确认由 AI 图像工具生成后人工拆分/补画/新增（生成工具与线索为项目工作记录，未独立核实）。制作时参考过社区公开资料（社区资产库、aigengtu.com 的大肥鱼三视图）；该资料页把部分社区形象标注为 CC BY-NC-SA 4.0，并注明按非商业同人处理、不构成商业授权；**本插件未直接使用这些站点的图片文件**。MIT 仅覆盖作者有权许可的部分；角色题材与参考图的第三方权利未逐一核实，不构成法律结论；权利人可按 takedown 流程提 issue，核实后替换或移除。

## Non-official fan work

This is an unofficial community fan work. It is not affiliated with, endorsed by, or sponsored by DeepSeek. "DeepSeek" and the whale-girl character are used only to describe the subject matter.

## Takedown

If you believe a file here infringes your rights, open an issue at <https://github.com/luodenghua327/dsh-whaleLive2D/issues> (or use the contact listed on the release page) naming the file and the basis. Verified claims are handled by replacing or removing the file, with no other conditions.
