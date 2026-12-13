# PEEK-114 — gamepad support (goose)

Task packet: add gamepad support to `js/input.js` (the only owned file) while
keeping the frozen `Intent` contract and byte-identical touch / WASD / mouse
behaviour.

## Mapping (controls → implementation → evidence)

| Control | Implementation | Evidence |
|---|---|---|
| Left stick — move | `padMove()`: analog rescale past `PAD_DEADZONE` (0.22), composed with WASD, re-normalized if blend > 1 | `gamepad.test.js` “left stick movement”, “pad + WASD blend” |
| Right stick — aim + fire | `padAim()`: `atan2` past deadzone; sets `firing = true` | “right stick aims and fires” |
| Right trigger — fire | `buttons[7]` value > `PAD_TRIGGER` (0.4); fires **without** changing aim | “right trigger fires without changing aim” |
| X / Square — reload | `padDown(buttons[2])` edge → same one-shot `reloadTtl` as R | “X reloads once”, `browser-console.txt` |
| Start — pause | `padDown(buttons[9])` edge → `pausePressed` (via `consumePause()`) | “Start pauses, Back mutes” |
| Back / Select — mute | `padDown(buttons[8])` edge → `mutePressed` (via `consumeMute()`) | same test |

## Files

- `js/input.js` (+131/−8): pad detection (`detectPad` + `usablePad` shape check,
  applied to injected pads too), stick/trigger/button helpers, edges wired into
  the existing one-shot machinery, `padFrame()` test-injection hook,
  `padConnected` getter. No-pad path: pad blocks are guarded no-ops.
- `gamepad.test.js`: 14 DOM-free tests — inject fake Gamepads through
  `_test.padFrame()`, snapshot mid-frame intent (edges are one frame only).

## Guarantees kept

- **Intent contract unchanged**: same `{move, aimAngle, firing, reload}` object
  identity per frame; asserted in tests.
- **Touch wins, then pad, then keyboard**: touch sticks override pad sticks;
  pad composes additively with WASD (capped at full speed); mouse aim only when
  no right-stick aim. `pointerMode` is *not* touched by pad input (pad never
  pretends to be touch/mouse).
- **Repeat-safe edges**: holding X / Start / Back fires once — `endFrame()`
  clears them, TTL self-expiry covers missing `endFrame()` calls.
- **Malformed pads ignored**: missing buttons/axes, empty arrays, sparse pads →
  `usablePad()` rejects; `padDown`/`padValue` return neutral values.

## QA artifacts

- `pad-1280x720.png` — headless Chrome of `../../PEEK-102/harness.html?demo=pad`
  (new demo mode injecting a synthetic pad each frame): HUD shows
  `pad=on move=(0.76,-0.29) aim=127deg fire=true`, fighter displaced from spawn,
  `mode=none` (pad does not hijack pointer mode).
- `browser-console.txt` — in-browser proof of the X edge:
  `reloadNow=true` on the press frame, `false` the next frame (one-shot,
  `endFrame()` clears). Firing stays true throughout (RT held).
- `run-log.txt` — combined suite runs. Final lines: 44/44 across
  gamepad + arena-input + combat suites. The single earlier failure is
  PEEK-111's `tests/logic.test.js` live-loop test — a **pre-existing flake**
  (see the note appended in the log: 1/10 failures on a clean checkout with
  zero PEEK-114 changes present; file not owned by this packet).

## Integration notes

- `main.js` (PEEK-104) needs **no changes** — pad flows through the existing
  `update/consumePause/consumeMute/endFrame` wiring. Optional HUD nicety:
  read `PEEK.input.padConnected` to swap the controls hint.
- `reset()` drops `pad.connected` and edge state so round resets re-detect.
