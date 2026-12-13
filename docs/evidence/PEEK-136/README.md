# PEEK-136 — fixed visible twin sticks + phone input diagnosis

Ticket: phone playtest showed floating **invisible** sticks and bad movement.
Urgent symptoms: *"cannot fire or turn; movement only straight or left/right;
speed feels slow."*

## Diagnosis (root causes behind the phone symptoms)

1. **Binary touch movement.** The touch move path unit-normalized any past-deadzone
   deflection to length 1 — no walk speed, and diagonals snapped to the nearest
   axis, so "speed feels slow / only straight or left-right" was literal.
   Fixed: analog rescale `gain = (mag − 8) / (56 − 8)` (clamped), direction
   preserved exactly. Full tilt = exactly 1.0 speed, small tilt walks (16px → 0.167).
2. **Floating invisible origins.** Sticks spawned at the touch point with no
   visual, so thumbs had nothing to grip and no feedback. Fixed: fixed visible
   bases (`PEEK.input.stickHomes`: move 136,458 / aim 824,458) drawn by the HUD
   whenever `PEEK.input.touchCapable`; a thumb landing within a 100 px grab
   radius drives the stick from the home origin; a thumb landing elsewhere in
   the half still floats from its own start (and the HUD follows the origin),
   so touch-anywhere keeps working.
3. **Orientation change mid-touch.** The first tap requests fullscreen +
   landscape lock (PEEK-125), rotating the canvas rect under the thumb. Stale
   event origins produced garbage vectors — exactly "moves only straight or
   left/right". Fixed: `window 'orientationchange' → releaseAll()` so the
   player re-grips instead of fighting stale origins.
4. **Compat mouse events after taps.** Phones synthesise mousedown/mousemove
   right after a tap; these could twitch the aim or latch firing. Fixed: 450 ms
   post-touch guard (`noteTouch()`/`mouseAfterTouch()`); `_test` handlers
   bypass it so logic tests are unaffected.
5. **Multi-touch routing re-verified**: touch id → half assignment (`s.touch.move/aim`
   by x < W/2), moves matched by id, `touchcancel` already wired to release.

## Feel tuning (as specified)

- Move deadzone 8 px (small tilt walks), aim/fire deadzone 14 px (fires past it).
- Knob follows the thumb within the 56 px ring; HUD clamps the knob draw.
- Smooth acceleration: exponential blend (τ ≈ 45 ms) toward the raw stick target,
  keyboard stays fully digital (instant press/release), dt-free `update()` calls
  snap (back-compat), engine-side settle (<0.004) keeps values float-dust-free.

## Acceptance → evidence

| Acceptance | Where proven |
| --- | --- |
| Fixed visible sticks, always drawn on touch devices | `js/hud.js sticks()`; `phone-twin-sticks.png` (idle + live states) |
| Knob follows thumb within radius, release recentres | twin-sticks.test.js `fixed bases…`, `release recentres…`; trace `RELEASED` line |
| Left thumb: 8 directions at full speed, no axis snapping | twin-sticks.test.js `8 directions…`; trace `8-DIR …` lines (all \|move\|=1.000) |
| Right thumb: 360° turn + fire past threshold while moving | twin-sticks.test.js `right thumb: full 360-degree…`, `both thumbs at once…`; trace `AIM …/BOTH-THUMBS…` lines |
| Both thumbs at once, multi-touch ids | trace `TOUCH START id=1/id=2 … both thumbs down`; screenshot (both knobs deflected) |
| Small tilt walks (sensitivity) | trace `WALK: 16px … \|move\|=0.167`; deadzone: trace `DEADZONE: 6px … move=(0.000,0.000)` |
| WASD/mouse, gamepad, touch buttons unbroken | updated legacy suites (PEEK-102/114/118/125 evidence) all green; twin-sticks.test.js `mouse and gamepad behaviour unchanged`, `keyboard stays digital`, `touch buttons still own their zones` |
| Phone-size screenshot | `phone-twin-sticks.png` (844×390, both sticks live, buttons, HUD) |

## Files

- `twin-sticks.test.js` — 14 tests, DOM-free via `_test` hooks (full suite: **120/120**, this suite **14/14**, see `run-log.txt`).
- `twin-sticks-demo.html` — QA page loading the real `js/input.js` + `js/hud.js`; dispatches real `TouchEvent`s on the canvas and logs the trace; ends holding a both-thumbs pose for the screenshot.
- `browser-console.txt` — the captured trace (deadzone → walk → 8-dir full speed → 360° aim + fire → both thumbs → release recentre → re-grip).
- `phone-twin-sticks.png` — 844×390 headless-Chrome screenshot of the final frame (HUD-drawn sticks, knobs deflected, buttons, arena).
- `run-log.txt` — suite counts.

Code: `js/input.js` (fixed homes, grab radius, analog rescale, smoothing, orientationchange release, compat-mouse guard, `touchCapable`/`stickHomes` exports) and `js/hud.js` (`sticks()` always drawn in play/countdown on touch devices, reads `P.input.stickHomes`, knob clamp, live/idle styling; touch UI prefers `P.input.touchCapable` as single source of truth).
