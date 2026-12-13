# PEEK-150 — snappier movement

Goal: faster acceleration, stronger friction/stop, less slide on release,
responsive direction change — still light and smooth with analog speed, no
axis snapping. Owned files only: `js/input.js`, `js/combat.js` (movement
constants/logic), plus this evidence.

## What changed

Movement is now two layers, each doing what it's good at:

- **Input layer (`js/input.js`)** — analog stick smoothing stays light but is
  asymmetric: `tauUp = 0.022` while speeding up (was a single 0.045 — half
  the lag), `tauDown = 0.010` while slowing (snaps toward stop quickly).
  Keyboard stays digital at this layer; dt-free calls still snap (existing
  back-compat test behavior preserved).
- **Combat layer (`js/combat.js`)** — velocity is no longer set instantly to
  `speed * move`. New `approachVelocity()`: the whole velocity vector moves
  toward the target velocity, accelerating at `MOVE_ACCEL = 4200 px/s²`
  toward a nonzero target and friction-braking at `MOVE_FRICTION =
  5200 px/s²` to a dead stop on release. Moving the vector (not per-axis)
  means diagonals keep full speed and analog partial tilt keeps partial
  speed — no axis snapping. This layer applies equally to keyboard, touch,
  gamepad and bot intents, and every source feels the same crisp stops.

## Measured (evidence sim, real modules, `sim-output.txt`)

Combat velocity (playerSpeed 210):

| Metric | 60 Hz | 120 Hz |
|---|---|---|
| Accelerate 0 → 95% speed | 0.050 s | 0.050 s |
| Release → full stop | 0.050 s, 0.0 px after release frame | 0.042 s |
| Direction reversal zero-cross / −90% | 0.050 s / 0.100 s | — |
| Diagonal (normalized) steady speed | 210.0 px/s at exactly 45° | — |
| Analog half-tilt steady speed | 105 px/s (exact half) | — |

Input layer: stick first frame 0.531 of target (ramp, no instant snap),
95% in 0.067 s, release slide 0.81 px total with intent itself stopped in
0.067 s; keyboard press/release remains instant digital (1,0) → (0,0).

Bot regression (new velocity model, real combat integration, 6 s patrol,
all four personalities × 3 seeds): minimum travel 332–415 px, zero wall
clips — navigation/stuck behavior unchanged.

Full suite: `node --test` 191/191 pass (includes PEEK-136 twin-stick
smooth-acceleration bounds: ramp-not-snap, release glide, exact settle).

Old behavior for contrast: combat set velocity instantly each frame, so
stops were square-wave at the velocity level but the stick's single 0.045
ease lagged both directions equally — movement felt floaty starting and
sliding on release. Now starts reach 95% in ~3 frames and releases stop
within ~3 frames at the velocity layer, with the stick ease only rounding
the input itself.

## Run

```
node docs/evidence/PEEK-150/simulate.js
node --test
```
