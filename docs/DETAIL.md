![Whale-girl layered puppet: front, look-up and side views](preview.svg)

**Whale Girl Live2D** is a DeepSeek whale-girl chibi mascot plugin for DSH: a layered puppet with front-view breathing, 12 expressions, 11 views (large-angle and turnaround), single-image pose sequences and live transform control. Unofficial community fan work, not affiliated with DeepSeek.

## What you get after enabling

- A model-callable tool, `dsh-whale-live2d__invoke` (`{ method, args }`), that sets expression, view, mouth, gaze, motion, position/rotation and plays pose sequences. Every change is local in-memory state: the tool does not read or write files, start processes, or make network requests.
- A cordis service, `ctx.whaleLive2d`, exposing the same control API to other plugins.
- **No DSH Web UI panel is injected**, so the character is not shown inside the chat page. To see it, start one of these separately:
  - Offline demo page: `npm run demo` → `http://127.0.0.1:8765/` (zero dependencies, Node >= 18); or open the bundled [`demo/待机与补画.html`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/demo/待机与补画.html) / [`demo/姿态动画室.html`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/demo/姿态动画室.html) from the GitHub repo.
  - Optional Windows desktop overlay: [`desktop/start.cmd`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/desktop/start.cmd) (needs Node >= 18 and npm on PATH; installs Electron ~370 MB on first run; Windows only).
  - Optional loopback bridge (off by default): override this plugin's row in your profile [`cordis.patch.yml`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/cordis.patch.yml) with `config: { bridgePort: 8765 }` to expose `GET /api/state`, `GET /api/events`, `POST /api/invoke` and `/demo/`.

## Install / update / remove

- DSH UI: Plugins → Add plugin → install a third-party plugin → `github:luodenghua327/dsh-whaleLive2D` (or the release tarball `dsh-whale-live2d.tgz`).
- CLI: `dsh plugin --profile <profile> add github:luodenghua327/dsh-whaleLive2D`; remove with `dsh plugin --profile <profile> remove dsh-whale-live2d`.
- Requires DSH >= 0.2.2-rc.5 (tested on 0.2.2-rc.5 only; 0.3 / 0.4 untested). Zero npm dependencies; no build scripts.
- Full documentation, screenshots, control API table, security notes and verification record: <https://github.com/luodenghua327/dsh-whaleLive2D#readme>.

## Limits and licensing

- The desktop overlay is Windows-only; on macOS / Linux use the demo page, the tool, or the MCP fallback. The character is never shown inside the DSH chat page.
- Code and art are released under the MIT License. Head-press motion and feel are credited to `dsh-whale-widget` v0.4.2 (MeteorNOX, MIT). The art was drawn with AI tools and completed by the author (not independently verified). Asset provenance, the character-concept sources (community fan character; some community reference material is marked CC BY-NC-SA 4.0 and not reused here) and the takedown policy are in [`PROVENANCE.md`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/PROVENANCE.md), [`ASSETS.md`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/ASSETS.md) and [`LICENSE-ASSETS.md`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/LICENSE-ASSETS.md).
