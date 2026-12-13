# PEEK-139 — facing follows movement when the right stick is off

Ticket: twin-stick works, but facing feels stuck for new players. When the
right stick is released and the left stick is moving, facing should smoothly
follow the movement direction; right-stick touch must override instantly for
aim/fire. WASD/mouse and gamepad unchanged.

## Behavior (js/input.js — combat.js untouched)

`update()` already had the aim priority chain (touch aim stick past the 14px
threshold → gamepad right stick → mouse). The gap: with **no** explicit aim
source, `aimAngle` simply held its last value — on a phone, releasing the
right thumb froze facing while the fighter kept running ("feels stuck").

New rule, evaluated after the aim chain:

- **Follow** eases `aimAngle` toward `atan2(moveSm.y, moveSm.x)` when ALL of:
  - no explicit aim drove `aimAngle` this frame (right stick released *or*
    resting inside the 14px deadzone, gamepad right stick centred);
  - the **touch** move stick is what's driving movement (keyboard and
    gamepad movement never steer facing);
  - the mouse has never been seen (`mouse.seen` false — desktop aiming
    keeps full authority, WASD/mouse byte-for-byte unchanged);
  - `dt` is a positive number (dt-free `update()` calls keep the legacy
    frozen-aim behaviour — back-compat for older tests/harnesses).
- **Smooth**: frame-rate-independent exponential ease, ~90ms time constant,
  shortest arc, snapped exactly onto the target under 0.004 residual
  (deterministic, same convention as the PEEK-136 move smoothing); the
  angle is kept bounded in [−π, π] (west settles at −π, equivalent to +π).
- **Instant override**: right stick past threshold / gamepad right stick /
  real mouse aim all drive `aimAngle` in the same frame, as before — and
  follow resumes (or facing holds the last move direction once movement
  stops) on release.
- **Follow never fires**: `intent.firing` is untouched by the follow path.

`combat.js` needs no change: it already mirrors `intent.aimAngle` into
`f.angle`, so easing the Intent value turns the fighter.

## Acceptance → evidence

| Acceptance | Where proven |
| --- | --- |
| Left-only movement turns facing to the move angle | `facing.test.js` west + NW-diagonal tests (settle to ±1e-9); trace `FOLLOW-WEST`/`FOLLOW-SE`/`SWEEP` lines (facing == thumb angle, 8/8 directions) |
| Follow is smooth (not a snap) | `follow is smooth, not instant` test (per-frame progress, no snap); bounded shortest-arc wrap test |
| Right stick aim/fire overrides instantly while moving | `right stick aim/fire overrides follow instantly while moving` test (one frame → exact stick angle + `firing`); trace `RIGHT-STICK-OVERRIDE`; screenshot pose (moving west, firing east) |
| Fire while moving unchanged; release resumes/holds | `RIGHT-RELEASED`/`LEFT-RELEASED` trace lines; release/hold tests; resting-thumb-inside-deadzone test |
| WASD/mouse unchanged | `WASD never steers facing`, `mouse aim keeps priority over follow`, `dt-free update()` tests; full suite 141/141 (PEEK-102/114/118/124/125/136/137 suites green) |
| Gamepad unchanged | `gamepad movement never steers facing` (pad move exact, aim frozen, no fire) |
| Tests | 11 new; full repo suite **141/141** (`run-log.txt`) |
| Phone-side evidence | real-TouchEvent trace (`browser-console.txt`) + `facing-follow.png` (844×390, headless Chrome, real CSS layout) |

## Files

- `facing.test.js` — 11 DOM-free tests through `_test` handlers (intent is the frozen identity object — tests snapshot numbers, never hold it across frames; `touchEnd` takes raw ids; `keyDown` takes code strings).
- `follow-demo.html` — phone QA page (real CSS layout + real modules, real TouchEvents): follow west, follow SE, right-stick instant override + fire, release → follow resumes, 8-direction facing sweep, release → facing holds, final both-thumbs pose.
- `browser-console.txt` — the demo trace (all 8 sweep directions match thumb angle; override/hold lines).
- `facing-follow.png` — 844×390 headless-Chrome screenshot of the final pose.
- `run-log.txt` — suite counts.

Code: `js/input.js` only (aim-chain `aimDriven` tracking + follow block + header docs). `js/combat.js` reviewed — no change needed (`f.angle = intent.aimAngle` picks the follow up for free).
