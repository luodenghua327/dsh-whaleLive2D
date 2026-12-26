# Provenance and licensing

This file records where the code and art in this repository come from and how they may be used. It is the project's own provenance record, not a legal opinion.

## Code

- `src/`, `runtime/`, `mcp/`, `scripts/`, `tools/`, `test/`, `desktop/`, `demo/*.mjs`, `demo/*.html`, `demo/*.css`, `cordis.patch.yml`, `package.json`, `build-idle` / `build-studio` outputs — original work by the lfai-whale-live2d contributors, released under the MIT License (see `LICENSE`).
- Head-press squeeze/rebound effect (0.1.6) was inspired by `dsh-whale-widget` v0.4.2 by MeteorNOX (<https://github.com/MeteorNOX/DeepSeek-Balance-Whale-Widget>, MIT License). Only the press ratio (0.88 height / 1.05 width), bottom pivot and the 0.22 s `cubic-bezier(.34, 1.56, .64, 1)` rebound feel are reused; the implementation here is an independent Canvas 2D state machine in `runtime/head-press.mjs`. No image, sound or program file from that project is included. The reference project's interaction is press-and-hold; this plugin is tap-triggered. See the "致谢与出处" section in `README.md`.
- Runtime: zero npm dependencies. On the DSH host side it is a plain cordis plugin (`apply`, `ctx.provide`, optional `ctx.tools.register`); see `src/index.mjs`. The MCP fallback (`mcp/server.mjs`) is stdio JSON-RPC and also has no dependencies.

## Art and assets

- `assets/layers/`, `assets/views/`, `assets/expr/`, `assets/idle/` — layered whale-girl artwork and derived layers. The "原有" (original) material comes from the provider's DeepSeek-Whale-Live2D v6 delivery (`交付_v6/layers/`); the rest (underpaint, new expressions, large-angle views, turnaround views, idle layers) was added by the contributors. Per the contributors' statement, the artwork was produced with AI image-generation tools and then completed, split and extended by hand; this is recorded as a self-report and is not a legal conclusion. `ASSETS.md` lists the files and marks originals / additions; `LICENSE-ASSETS.md` states the licensing position.
- `assets/icon.png` and `docs/preview.svg` — derived from the same artwork (a head crop; three poses on a gradient banner) for the DSH plugin icon and detail page. Same MIT terms as the art.
- `demo/screenshots/` — screenshots of this plugin's own pages.
- `desktop/` — optional Windows Electron overlay. Electron is not part of this repository: `desktop/start.cmd` installs it on first run (the `desktop/node_modules/` directory, if present locally, is git-ignored). Electron itself is MIT-licensed; its license ships with the installed package.
- No TohsakaRin or other "local only / no redistribution" material is included.

## Non-official fan work

This is an unofficial community fan work. It is not affiliated with, endorsed by, or sponsored by DeepSeek. "DeepSeek" and the whale-girl character are used only to describe the subject matter.

## Takedown

If you believe a file here infringes your rights, open an issue at <https://github.com/luodenghua327/dsh-whaleLive2D/issues> (or use the contact listed on the release page) naming the file and the basis. Verified claims are handled by replacing or removing the file, with no other conditions.
