![Whale-girl layered puppet: front, look-up and side views](preview.svg)

**Whale Girl Live2D** is a DeepSeek whale-girl chibi mascot plugin for DSH: a layered puppet with front-view breathing, 12 expressions, 11 views (large-angle and turnaround), single-image pose sequences and live transform control. Unofficial community fan work, not affiliated with DeepSeek.

## What you get after enabling

- On Windows, choose **吸附前台窗口** in the pet’s context menu to perch on the active window. Drag her head all the way down and let go to leave just the tuft above the window. Drag sideways to reposition her. A tap wiggles the tuft. Dragging the tuft detaches her by default. With **吸附位置 → 揪呆毛后继续跟随** enabled, tug the tuft and release. She springs back to her previous position with at least the top of her head showing, so you can grab the blue hair and pull her up. Right-click the tuft and choose **吸附位置 → 恢复半身高度** to show her upper body. The pet remembers her height, horizontal position and this preference.
- When you finish dragging a window, the pet adjusts how much of her head and body shows above its top edge. Only if the tuft cannot fit does she automatically move the window down just enough to show it. The window keeps its width, height and horizontal position. Your preferred height returns when space allows. Pulling the head up, restoring the upper body or releasing a tug with follow enabled may request extra room.
- Maximizing or going fullscreen normally launches the startled pet back to her original desktop position. Enable **吸附位置 → 最大化或全屏时暂时隐藏** to keep her off screen after launch. Restoring the window or focusing a normal window brings her back to its edge. An interrupted press or drag is cancelled so you can click and drag immediately. Window following and both options default to off. Following requires the system .NET Framework 4 compiler. Use the context menu or `setDock(true/false)` to toggle following.
- The model can use `dsh-whale-live2d__invoke` to change the character’s expression, view, mouth, gaze, motion, position, rotation or pose sequence. It can also toggle window following, set overall opacity from 0.2 to 1, set display width from 180 to 640 in 1 px steps (finer than the three right-click presets), query appearance state or reset opacity/size to defaults. Each motion call may specify a duration of 100–10000 ms (for example wave 2 s, nod 0.8 s, shake 1.5 s, jump 1 s, spin 3 s); pose presets can also take a total millisecond duration. The tool updates local character state.
- In the main chat, guidance encourages the model to choose expressions, motions and durations from the conversation content, tone and reply rhythm (wave in greeting, nod in agreement, shy when praised). The model knows it can control following, opacity and size, but is told to stay restrained: no mechanical repetition, no frequent layout changes, no blocking or interfering with the user, and no narrating every action in the reply text. Usually at most one fitting expression or short motion per turn. Ask for “text only” or “hold that pose” to pause proactive interaction. Idle animation keeps its own settings.
- A cordis service, `ctx.whaleLive2d`, exposing the same control API to other plugins.
- Use the whale button in the bottom right of DSH to start or stop the desktop pet, open the connected demo or check the local bridge. Watch the model’s reactions in that demo or the Windows overlay.
- On Windows the pet starts automatically by default. First launch may download about 150 MB of Electron files. The local bridge looks for an available port starting at `127.0.0.1:8765`.

## Chat and mouse interactions

- On the same Windows PC, the most recent valid change wins separately for opacity, size and window following. If the model sets opacity to 62% while the pet reconnects and you then select 50% from the menu, the pet stays at 50%. The other settings are preserved.
- On Windows, clicks on the character reach the pet. Transparent space lets you use the window behind it. The pet keeps mouse capture until you release the button or cancel. After updating, quit the old pet and relaunch it from the whale button.
- The overlay targets 30 fps for breathing and speech, and 60 fps for bounces, pulls and actions. Drawing pauses when the image is still. Canvas resolution and action timing stay the same.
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
