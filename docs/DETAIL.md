![Whale-girl layered puppet: front, look-up and side views](preview.svg)

**Whale Girl Live2D** is a DeepSeek whale-girl chibi mascot plugin for DSH: a layered puppet with front-view breathing, 12 expressions, 11 views (large-angle and turnaround), single-image pose sequences and live transform control. Unofficial community fan work, not affiliated with DeepSeek.

## What you get after enabling

- The model can use `dsh-whale-live2d__invoke` to change the character’s expression, view, mouth, gaze, motion, position, rotation or pose sequence. The tool updates local character state.
- In the main chat, the plugin encourages the model to wave hello, nod in agreement or blush at a compliment. It usually suggests one reaction per reply. Ask for “text only” or “hold that pose” to pause these suggestions. Idle animation keeps its own settings.
- A cordis service, `ctx.whaleLive2d`, exposing the same control API to other plugins.
- Use the whale button in the bottom right of DSH to start or stop the desktop pet, open the connected demo or check the local bridge. Watch the model’s reactions in that demo or the Windows overlay.
- On Windows the pet starts automatically by default. First launch may download about 150 MB of Electron files. The local bridge looks for an available port starting at `127.0.0.1:8765`.

## Chat and mouse interactions

- On Windows, a pet started by the plugin shows a speech bubble by default. Right-click and toggle **对话气泡** to hide it. Short Chinese phrases from a local list rotate while the assistant thinks. The bubble then follows the latest three lines of the visible reply and fades about 5.5 seconds after completion.
- The plugin uses a private channel to the desktop pet. The bubble does not read reasoning text, log replies or send them to the web demo or control bridge. A separately launched pet has no chat channel. The web demo uses sample text.
- In the layered front view, tap the hair tuft or tail to make just that part spring back. Drag the tuft sideways and pause. She looks startled and swings back and forth, with the tips of her hair trailing behind. The motion settles about 2.8 seconds after release.
- Fast drags and sudden acceleration produce a gentler swing and a shorter glide. For separate torso, skirt and foot movement, enable **分层惯性** in the desktop context menu or the demo’s front view controls. The whole skirt moves from the waist to the hem, with the apron following the fabric. The option is off by default. The desktop pet remembers it.
- Lift the tail to see her blush and tilt about 76° as she hangs. When you let go, she turns around her center of mass, plants her feet and rocks gently to a stop. A quick flick carries her a short distance. Near the screen edge, keeping her head visible takes priority. Other views and single-image sequences keep ordinary dragging.

## Install / update / remove

- DSH UI: Plugins → Add plugin → install a third-party plugin → `github:luodenghua327/dsh-whaleLive2D` (or the release tarball `dsh-whale-live2d.tgz`).
- CLI: `dsh plugin --profile <profile> add github:luodenghua327/dsh-whaleLive2D`; remove with `dsh plugin --profile <profile> remove dsh-whale-live2d`.
- Requires DSH >= 0.2.2-rc.5 (tested on 0.2.2-rc.5 only; 0.3 / 0.4 untested). Zero npm dependencies; no build scripts.
- Full documentation, screenshots, control API table, security notes and verification record: <https://github.com/luodenghua327/dsh-whaleLive2D#readme>.

## Limits and licensing

- The desktop overlay is Windows-only; on macOS / Linux use the demo page, the tool, or the MCP fallback. The character is never shown inside the DSH chat page.
- Code and art are released under the MIT License. Head-press motion and feel are credited to `dsh-whale-widget` v0.4.2 (MeteorNOX, MIT). The art was drawn with AI tools and completed by the author (not independently verified). Asset provenance, the character-concept sources (community fan character; some community reference material is marked CC BY-NC-SA 4.0 and not reused here) and the takedown policy are in [`PROVENANCE.md`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/PROVENANCE.md), [`ASSETS.md`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/ASSETS.md) and [`LICENSE-ASSETS.md`](https://github.com/luodenghua327/dsh-whaleLive2D/blob/main/LICENSE-ASSETS.md).
