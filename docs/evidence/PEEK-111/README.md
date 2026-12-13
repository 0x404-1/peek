# PEEK-111 evidence — integration logic tests

Deliverable: `tests/logic.test.js` (only file owned by this packet, plus this evidence).
Commit hash: reported with the PEEK-111 completion message (a commit cannot contain its own hash).

## Run

```
node --test tests/logic.test.js
```

Passes: 8/8 tests, exit 0 (see `test-output.txt`). Repeated 30× with no
failures — assertions are bound/invariant based wherever shipped code
uses `Math.random` (bullet spread cone, bot timers), exact elsewhere.

## What is loaded

The real `js/config.js`, `js/arena.js`, `js/combat.js`, `js/bot.js` in
index.html script order via a `window.PEEK` shim. No stubs: real arena
walls/LOS/raycasts, real combat recoil and bullets, real bot intents
driven through real combat at a fixed 1/60 step.

## Coverage vs packet

- **Recoil base/spray/recovery** — fresh fighter spread = 0.01 and first
  bullet inside ±0.01 rad; stationary shots +0.035 each (0.045 → 0.08 →
  0.115…), moving-while-firing +0.055 each, cap 0.22; recovery −0.35/s
  moving vs −0.6/s standing still (still strictly faster), floor 0.01.
  Every spawned bullet is asserted inside its pre-shot cone.
- **Bullets stop at walls** — shot east into real arena wall
  {230,110,60,60} with a target behind it: bullet never crosses the wall
  face, is consumed with exactly one `wall` event clamped at the face,
  target takes 0 damage. Clear-lane control shot hits for exactly
  `config.damage` (34), proving the stop is the wall.
- **Bot never fires without LOS** — (a) static occluded setup across the
  top-centre crate for 4s: never fires, never enters engage; (b) live
  30s loop on the real arena with an occluded phase then an open-lane
  phase: every firing frame checked against live `lineOfSight`; (c) the
  scripted rounds below re-assert the same invariant every frame.
- **Bot move zero while firing** — asserted on every firing intent in
  the live loop and both scripted rounds (move.x = move.y = 0; move is
  normalized-or-zero on all frames).
- **Scripted rounds end by death or timeout** — harness mirroring
  main.js round rules (roundTime cap, spawns, real bot + combat):
  open-lane duel ends by death (dead fighter at hp 0, `death` event,
  ≥3 hits = 34×3 lethal) well inside 60s; mirrored-evader round (player
  reflected across the centre crate so LOS never exists) runs the full
  60s to a timeout with both fighters at full hp and zero hit events.
- Frozen config values asserted against the board contract.

## Notes

- Tests only; no shipped game files were modified. If a future change to
  recoil numbers, wall layout, or bot tuning breaks an invariant above,
  this suite is intended to go red.
