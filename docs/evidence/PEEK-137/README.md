# PEEK-137 — left-stick angle mapping + canvas/letterbox transform fix

Ticket: phone retest after PEEK-136 — right thumb aim/fire works, left thumb
drags but the movement angle does not change correctly. Diagnose left-stick
angle mapping and the canvas/letterbox coordinate transform in landscape and
portrait. Temporary debug overlay. Remove or hide before merge.

## Diagnosis (probe.html, reproducible)

The stick math was never wrong (`update()` preserves the thumb direction
exactly; PEEK-136 tests prove it). The defect was in **`toLogical()`**: it
mapped the client point onto the canvas element box with a per-axis
**stretch** — `(client − rect) × (960/rect.width, 540/rect.height)` — which
is only correct when the element box is exactly 16:9 like the bitmap.

Whenever the element box is not 16:9 (fullscreen UA styles, vendor
wrappers/webviews, embed players, transient `dvh` viewport states), the
browser letterboxes the 960×540 bitmap inside the box (`object-fit:
contain`) while `toLogical` still stretches. The mapped touch then drifts
off the drawn content:

- probe (element 844×303, aspect 2.79): touching the **drawn** move base
  mapped to (260.4, 458) instead of (136, 458) — 124 px east, past the
  100 px grab radius → the stick floated at the wrong point; diagonals
  read 12.5° off (45° thumb → 57.5° move); horizontal full tilt read
  |move| = 0.578 instead of 1.0. The aim stick still swept 360° and fired
  (a distorted circle is still a circle) — **exactly the retest symptoms**:
  left-thumb angle wrong, aim/fire fine.
- landscape 16:9 elements and portrait strips map exactly (uniform scale),
  which is why the geometry only broke in the letterboxed state.

## Fix (js/input.js — both halves of the display contract)

1. `toLogical()` now inverts the **displayed content box** (uniform scale
   `min(rect.width/960, rect.height/540)`, centered) — the exact inverse of
   the object-fit:contain display model. Mathematically identical to the
   old stretch whenever the element already is 16:9, so every existing
   path is unchanged.
2. `init()` pins `canvas.style.objectFit = 'contain'` so the display model
   and the mapping can never disagree, whatever the element box becomes.

## Debug overlay (js/hud.js) — hidden before merge

Temporary touch-mapping overlay: raw touch point, stick origin/vector/mag,
and the live Intent (move, aim, fire). **Ships hidden** — it is off by
default and only appears with `?debug=touch` in the URL or an explicit
`PEEK.hud.setTouchDebug(true)` (phone QA), satisfying "remove or hide
before merge". Evidence screenshots enable it deliberately.

## Acceptance → evidence

| Acceptance | Where proven |
| --- | --- |
| Left thumb moves fighter in 8 directions matching thumb angle, landscape fullscreen, diagonals included | `geom.test.js` 4 geometry tests (err < 1e-4°, \|move\| = 1); trace `8-DIR` lines (err ±0.0); screenshots |
| Right thumb turns 360° and fires while moving | `geom.test.js` 360° sweep + fire; trace `AIM …/8-DIR … fire=ON` |
| Both orientations | landscape + portrait tests and screenshots; probe runs |
| Synthetic multi-touch | all through the real DOM handlers with realistic element rects (`geom.test.js`), real TouchEvents in the demo page |
| Phone-size screenshot | `phone-landscape-debug.png` (844×390), `phone-portrait-debug.png` (390×844) — debug overlay visible, both sticks live |
| Debug overlay removed/hidden before merge | off by default; `?debug=touch`/`setTouchDebug(true)` only; test asserts hidden-by-default |
| WASD/mouse, gamepad, touch sticks unbroken | full suite 130/130 (PEEK-102/114/118/125/136 suites green); PEEK-136 semantics regression-tested (`legacy 960x540 fake rect` test) |

## Files

- `geom.test.js` — 10 tests through the real DOM path with fake rects (full suite **130/130**, this suite **10/10**, see `run-log.txt`).
- `probe.html` — diagnosis tool: measures the element rect, computes the *drawn* base position (content-box math), round-trips real TouchEvents; reproduces the bug pre-fix (FULLSCREEN-SIM section) and verifies post-fix.
- `touch-debug-demo.html` — phone QA page (real CSS layout + real modules); scripted 8-direction sweep, 360° aim + fire while moving, release recentre, final both-thumbs pose with the overlay on.
- `browser-console.txt` — landscape trace (grip → both thumbs → 8-dir sweep with fire → 360° aim → release/recentre → final pose) + portrait 8-direction lines.
- `phone-landscape-debug.png`, `phone-portrait-debug.png` — 844×390 / 390×844 headless-Chrome screenshots.
- `run-log.txt` — suite counts.

Code: `js/input.js` (contain-model `toLogical`, `object-fit` pin, header docs) and `js/hud.js` (hidden touch-debug overlay + `setTouchDebug` export; no visual change when off).
