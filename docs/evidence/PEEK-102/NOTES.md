# PEEK-102 — Goose: arena + input — evidence notes

Task packet: `docs/packets/PEEK-102-goose-arena-input.md`
Owned files (only these were touched): `js/arena.js`, `js/input.js`
Branch/worktree: `peek-102` (worktree at `../peek-102`, branched from `main` @ `a07162b` after pull; main was up to date).

## Files in this folder
| file | what it is |
|---|---|
| `arena-input.test.js` | DOM-free logic tests, runs with `node --test` (also picked up by repo-wide `node --test`) |
| `run-log.txt` | full output of the final test run: **24/24 pass** |
| `harness.html` | standalone QA harness for the two modules (NOT the game page; index.html is PEEK-104's). Runs pre-merge thanks to an inline config fallback that should be dropped once `js/config.js` lands. `?demo=touch` / `?demo=mouse` inject simulated input for headless screenshots. |
| `phone-viewport-844x390-touch.png` | acceptance screenshot: phone landscape, **both simulated thumbs at once** — move stick (left half, blue) + aim stick (right half, red), status bar: `mode=touch move=(0.84,0.54) aim=-135deg fire=true` |
| `desktop-1280x720-mouse.png` | WASD/mouse check: `mode=mouse aim=-12deg fire=true` (aim = atan2 from fighter to simulated mouse) |

Reproduce screenshots:
```
google-chrome --headless=new --disable-gpu --hide-scrollbars --window-size=844,390 \
  --virtual-time-budget=3000 --screenshot=phone-viewport-844x390-touch.png \
  "file://$PWD/harness.html?demo=touch"
```

## Arena (`js/arena.js`)
- 960x540, **12 walls**, 180°-rotationally symmetric about (480,270) → duel is fair.
- **Two peek corners**: walls attached to the top edge (x=140) and bottom edge (x=796) — you can hide behind and strafe-peek around them.
- **One open lane**: the y≈270 band between spawns is deliberately wall-free; `lineOfSight(playerSpawn, botSpawn) === true` is asserted in tests.
- **Spawns** opposite ends: player (80,270), bot (880,270). **11 waypoints** (contract: 10–14), each ≥16px clear of walls/bounds so a fighter can reach them (bot nav, PEEK-103).
- `collideCircle(p,r)`: mutates/clamps p; sweeps walls with closest-point push-out; centre-inside-wall cases escape via the shallowest axis **that lands inside playable bounds** (a naive shallowest-axis push next to the top/bottom edges gets clamped back into the wall — found by the sweep test, fixed). All wall gaps > fighter diameter (32px), so a circle never overlaps two walls at once and resolution always settles. No wall clipping (property-tested over ~1700 points incl. inside-wall and out-of-bounds starts).
- `lineOfSight(a,b)`: Liang–Barsky segment-vs-AABB against walls. `rayHitWall(a,angle,maxDist)`: slab raycast, returns distance, `Infinity` when clear/maxDist exceeded, `0` when origin is inside a wall (bullets spawned in cover die immediately).
- Extra (QA only): `arena.draw(ctx, opts)` debug renderer used by the harness; `arena.W/H` mirror config.

## Input (`js/input.js`)
- Emits the frozen Intent `{move:{x,y}, aimAngle, firing, reload}`; `move` is normalized (len 1) or zero — per contract, touch deflection is **not** sub-unit-scaled.
- **Twin-stick touch**: floating sticks. Touch on the **left half** = move stick, **right half** = aim stick; fire while aim stick is past its deadzone (14 logical px, max deflection 56). Separate touch ids → both thumbs work simultaneously (tested + screenshot). Second finger on an occupied half is ignored.
- **WASD + mouse**: WASD (e.code, layout-independent) normalized; mouse aims using player position — `update(dt, player)` per frame (or `setPlayer` once); hold LMB to fire. Mouse/touch coords are converted to logical 960x540 via the canvas CSS box, so any canvas scaling works.
- **Keys**: `R` reload (one-shot), `P`/`Esc` pause edge, `M` mute edge; auto-repeat guarded; all handled keys preventDefault'ed.
- **Scroll/zoom suppression**: `touch-action:none` + `user-select:none` set on canvas, touch listeners registered `{passive:false}` with preventDefault, `contextmenu`/`dblclick`/iOS `gesturestart` blocked.
- **Edge flags**: `pausePressed`/`mutePressed` (getter + `consumePause()`/`consumeMute()` read-and-clear). `endFrame()` (call last each frame) clears edges + reload. If main never calls `endFrame()`, `intent.reload` still self-expires after 0.25s (TTL), so a forgotten call can't cause a permanent reload intent.
- **HUD data for PEEK-104**: `PEEK.input.sticks.move/aim` = `{active, ox, oy, x, y, dx, dy, mag, radius, deadzone}`; `PEEK.input.pointerMode` = `touch|mouse|none`. Blur/visibilitychange releases everything (no stuck keys after alt-tab).

## Integration notes (for Muse / PEEK-101 Codex / PEEK-104 Kilo)
- Recommended main.js wiring (also in the header of `js/input.js`):
  ```js
  PEEK.input.init(canvas);
  // each frame: update first, then read
  PEEK.input.update(dt, player);            // player = fighter {x,y}
  var intent = PEEK.input.intent;           // -> combat updateFighter
  if (PEEK.input.consumePause()) { /* toggle pause */ }
  if (PEEK.input.consumeMute())  { /* PEEK.audio.toggleMute() */ }
  PEEK.input.endFrame();                    // last line of frame
  ```
- Known spec gap (flagging, not redesigning): the packet gives touch players **no reload control** (R is keyboard-only). With mag=30 / 3-hit kills it matters little, but PEEK-101's combat should auto-reload on empty mag, or PEEK-104 should add a HUD button that calls `PEEK.input._test.keyDown('KeyR')`-equivalent (suggest exposing a small `PEEK.input.pressReload()` — happy to add on request).
- `arena.js` reads `PEEK.config.W/H` at load (fallback 960/540); script order config→arena already frozen, so no issue.

## Test notes (acceptance mapping)
- both thumbs together → `twin-stick touch: both thumbs at once` (move + aim + fire simultaneously) + phone screenshot.
- WASD/mouse → `WASD…`, `mouse: aims at player…`, `mouse aim works via setPlayer…` + desktop screenshot.
- no wall clipping → `collideCircle: cannot overlap any wall or leave bounds` (sweep incl. wall interiors + map corners).
- LOS blocked by walls, clear in lane → `LOS: open lane spawn-to-spawn is clear; walls block…`.
- Waypoint/nav sanity + symmetry → dedicated tests (PEEK-103 can trust them).
- Run: `node --test docs/evidence/PEEK-102/arena-input.test.js` → 24/24 pass (see `run-log.txt`).

## Bugs my own tests caught during development (kept as regression tests)
1. Waypoints `{710,140}`/`{250,400}` were inside crates → moved to `{760,80}`/`{200,460}`.
2. Naive shallowest-axis escape inside `collideCircle` could clamp a centre back into an edge-attached wall → bounds-aware escape axis.
3. 30px slit between crate 5 and side wall 9 was thinner than a fighter (32px) → resolver ping-pong; widened wall 9/10 offset to x=336/600 (46px gap).
