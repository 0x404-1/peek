# PEEK-152 — Mobile feel: aim/fire split + move curve

Branch peek-102. Owns **js/input.js**, **js/hud.js** and this evidence
directory. Pulled origin main first (`c1683ae`, PEEK-151 merged).
Mobile feel only — no new features; PC mouse/keyboard and gamepad are
byte-identical; the PEEK-146 auto-fire option is untouched.

## Problem 1 — manual aim forced firing → aim/fire split

Before: one threshold (`AIM_DEADZONE = 14px`, 25% of the 56px stick
radius) drove BOTH the aim angle and firing — any fine turn sprayed
bullets.

After (right touch stick only):

- **Aim deadzone 10px**: the aim angle tracks the thumb past 10px — the
  right thumb can sweep 360° in the aim zone without firing (tested at
  25px depth through all 18 octants).
- **Fire ring at 70% of the radius** (`FIRE_RADIUS = 0.7 * 56 = 39.2px`):
  firing starts only in the outer ring. Dropping back inside the ring or
  releasing stops firing; the last aim angle always holds.
- **The ring is drawn**: `sticks.aim.fireRadius` is exposed and hud.js
  paints it inside the base ring — dim (`#ffffff42`) in the aim zone,
  hot coral (`#ff8a70cc`) while firing — so the boundary is visible on
  the phone (screenshots below).

## Problem 2 — move stick too hot → response curve

Before: linear rescale past the 8px deadzone — full 210px/s at 56px
travel, 50% speed at half travel.

After: the raw tilt (0..1 over the stick radius) is shaped with a
**^1.6 exponent**, rescaled so the deadzone edge stays 0 and full tilt
stays exactly 1 (`MOVE_CURVE = 1.6`). Measured steady-state numbers at
playerSpeed 210 (test-printed):

| tilt | PEEK-152 | linear | note |
| --- | --- | --- | --- |
| 14px (25% travel) | **14.1 px/s** | 26.3 | precise crawl |
| 20px | **32.5 px/s** | 52.5 | |
| 28px (half travel) | **62.7 px/s** | 87.5 | 72% of linear |
| 40px | **118.5 px/s** | 140.0 | |
| 56px (full) | **210.0 px/s** | 210.0 | exactly full speed |

- Full tilt is **exactly** 210px/s; `config.playerSpeed` (210) and the
  PEEK-150 `MOVE_ACCEL 4200` / `MOVE_FRICTION 5200` are untouched
  (combat.js not modified); the PEEK-150 ease still runs on top.
- **Diagonal is not faster**: the vector keeps the stick direction and
  clamps at magnitude 1.0 (full-tilt NE measured exactly 1.0).
- The PEEK-150 asymmetric ease (~22ms up / ~10ms stop) is unchanged.

## Deliberately unchanged

- **Stick radius stays 56px** — so `stickHomes` ({136,458}/{824,458}),
  the 100px grab radius and every HUD ring stay consistent. Nothing to
  migrate; noted per ticket.
- **PC mouse/keyboard**: WASD digital, mouse aim + LMB fire — untouched.
- **Gamepad (PEEK-114)**: right stick aims+fires past `PAD_DEADZONE
  0.22`, trigger fires, and the left-stick rescale is still **linear**
  (tested: 0.5 tilt → (0.5−0.22)/(1−0.22)) — the curve is touch-only.
- **Auto-fire (PEEK-146)**: `input.autoFire` flag/toggle, the 2/3
  capacity rule and on-target firing with `firing:false` all tested
  intact; combat.js untouched.

## Files

- `mobile-feel.test.js` — 13 tests on the real modules (DOM-free, driven
  through `input._test`): aim-zone 360° sweep, 9px floor, ring
  enter/leave/release semantics, curve numbers, invariants, diagonal,
  PC/gamepad unchanged, auto-fire, HUD fire-ring arcs.
- `feel-demo.html` + `fire-ring-aim-844x390.png` /
  `fire-ring-fire-844x390.png` — phone QA (844×390): real modules, real
  DOM TouchEvents, live `input.update` loop, one baked frame per pose —
  knob inside the ring (aim zone, ring dim) vs knob in the outer ring
  (ring hot). Traces in `browser-console.txt`.
- `run-log.txt` — full suite 209/209 (196 prior + 13 new), measured
  numbers, legacy cross-checks.

## Acceptance mapping

| Ticket item | Evidence |
| --- | --- |
| Right thumb turns 360° in the aim zone without firing | test 1 (18 octants at 25px, firing false, aim tracks) |
| Outer-ring push fires | test 3/4 (45px & 40px fire; 30px & 25px don't) |
| Release stops | test 3 (release → firing false, aim holds) |
| Mid-tilt move measurably below linear, numbers stated | test 5 table (28px: 62.7 vs 87.5 px/s; 14px: 14.1 vs 26.3) |
| Full tilt = 210px/s | test 5/6 (exactly 1.0; playerSpeed 210 untouched) |
| Diagonal not faster | test 7 (magnitude exactly 1.0 at full-tilt NE) |
| Auto-fire still works | test 11 (flag, capacity, on-target firing) |
| PC mouse/keyboard + gamepad unchanged | test 9/10 (incl. pad linear rescale) |
| Fire ring drawn on the right stick | test 12 + the two phone screenshots |
| node --test green | run-log: 209/209 |

## Cross-file notes

1. **Updated legacy canary (ticket-mandated):**
   `docs/evidence/PEEK-137/geom.test.js` pinned the LINEAR mid-tilt
   rescale (30px → 0.458) as a canary for the letterbox work. PEEK-152
   deliberately replaces linear with the curve (30px → 0.339), so the
   pinned value was updated to the curve value with a comment; the
   grab-semantics assertions it guards are unchanged. Precedent:
   PEEK-151 updated `docs/evidence/PEEK-140/weapons.test.js`. No js file
   outside ownership was touched.
2. **Pre-existing flake (not touched):** `docs/evidence/PEEK-133/
   maps.test.js` "bot actually patrols" fails intermittently at clean
   main `c1683ae` (3/5 stashed runs) — random personalities from
   PEEK-148 can camp the spawn (0/240 moving frames). Reproduced with
   input.js not even loaded; bot.js is not owned by PEEK-152.
