# PEEK-118 — touch buttons: pause / mute / reload (goose)

Task packet: add touch button **data** for pause, mute and reload to
`js/input.js` (the only owned file) — fixed logical-coordinate zones exported
as `PEEK.input.buttons` with pressed edge flags, so the HUD can draw them
later. Twin-stick touch, WASD/mouse and gamepad behaviour unchanged.

## Design

- `PEEK.input.buttons` — **stable-identity array** (same object every frame,
  like `intent`/`sticks`). Each entry: zone geometry `{id, label, x, y, w, h}`
  plus live `{pressed, justPressed}`. A HUD iterates and draws; no other
  wiring needed — presses feed the **existing** one-shot machinery:
  - `pause` → `pausePressed` edge → `consumePause()` (same as P/Esc)
  - `mute`  → `mutePressed` edge → `consumeMute()` (same as M)
  - `reload`→ `reloadTtl` one-shot → `intent.reload` for one frame (same as R)
- Zones (logical 960×540, all ≥44 px tall for fingers):
  | id | zone (x, y, w, h) | rationale |
  |---|---|---|
  | pause | 14, 66, 64, 48 | top-left, just **under the HUD status bar** (y 0–58, timer centred at 480) |
  | mute | 86, 66, 64, 48 | beside pause |
  | reload | 882, 66, 64, 48 | top-right, mirrored margin (14 px) |
- **A touch starting inside a zone never becomes a move/aim stick** (routing
  happens before the left/right-half stick logic; the touch id is claimed by
  the button).
- `justPressed` is a one-frame edge cleared by `endFrame()`; `pressed` stays
  true until the owning touch ends (slide-off does not cancel). A held button
  ignores extra fingers (no double edges). `releaseAll()`/`reset()` release.
- Mouse clicks ignore the zones (mouse users have the keyboard); gamepad flow
  is untouched.

## Files

- `js/input.js` (+~60): `BUTTON_ZONES`, live `buttons` array, `buttonAt()`,
  `pressButton()` (routes to the same edges as keys), touch routing +
  release + `endFrame`/`releaseAll` integration, `api.buttons` export.
- `touch-buttons.test.js` — 15 DOM-free tests: contract/geometry (bounds,
  size, non-overlap, below HUD bar, stable identity), per-button edges
  through `consumePause`/`consumeMute`/reload TTL, no-stick guarantee,
  twin-stick + aim-stick regressions around the zones, multi-finger hold,
  slide-off, WASD/mouse/gamepad regressions, `releaseAll`/`reset`.

## Evidence

- `touch-buttons-1280x720.png` — headless Chrome of
  `../../PEEK-102/harness.html?demo=buttons` (new demo mode). The overlay
  draws **directly from `PEEK.input.buttons`** — pause + mute highlighted as
  pressed, reload unpressed, status `|| PAUSED [M] MUTED` (both edges fired
  and consumed), fighter idle (`move=0.00` — buttons are not sticks).
- `browser-console.txt` — live in-browser trace: `reloadNow=true` on the
  reload-tap frame with `pressed=[pause:1,mute:1,reload:1]`, cleared the next
  frame (one-shot edge, `endFrame()` contract).
- `run-log.txt` — 59/59 across all four owned suites (touch-buttons 15 +
  gamepad 14 + arena-input 27 + combat 3).

## Integration notes

- HUD (PEEK-109) / main (PEEK-104): draw `PEEK.input.buttons` as-is; the
  pressed highlight + `justPressed` flash are already in the data. No new
  wiring, no new events.
- Touch players now have full control parity: move/aim/fire (sticks),
  reload/pause/mute (buttons) — closing the gap noted in the PEEK-102 NOTES.
