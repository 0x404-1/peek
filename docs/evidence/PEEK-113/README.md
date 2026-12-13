# PEEK-113 evidence — bot navigation fix + difficulty tuning

Deliverable: `js/bot.js` only (plus this evidence). Branch based on
`origin/main` at `dbccbc3` (includes PEEK-110 shutters, PEEK-111 tests,
PEEK-115 shell). Commit hash: reported with the completion message.

## The bug (reproduced in sim before fixing)

Playtest: on Easy the bot vibrated behind walls and never engaged.
Root causes in the pre-fix bot, all visible once the PEEK-110 shutters
made the lane non-straight:

1. Movement was `steer()`-only: probe-and-rotate heuristics toward a
   Euclidean goal. Head-on at a shutter it deflected, slid, and
   re-deflected — colliding every frame (push-in) while collision
   pushed back out: the push-in/push-out vibration.
2. Patrol followed `arena.WAYPOINTS` in array order, which jumps
   across the map; goals across walls were approached Euclidean-direct.
3. Stuck handling backed off 0.45s then resumed to the *same* goal by
   the *same* route, forever. Peek spots were scored by Euclidean
   distance with no reachability check.

## The fix (js/bot.js)

- **Waypoint/corner graph pathfinding**: nodes = `arena.WAYPOINTS` +
  spawns + corner nodes offset past every wall corner. Edges are
  circle-clear segments (centre keeps `radius+3` from walls; arena
  guarantees waypoint connectivity). Dijkstra routes bot→goal
  (patrol waypoint, peek hidden spot, hunt point, retreat anchor).
- **Path following with lookahead smoothing**: furthest circle-clear
  path point within a few hops is targeted, cutting corners instead of
  zig-zagging. Planned segments never grind a wall face.
- **Slide guard** (safety net, replaces `steer()`): if a step would
  enter a wall/bounds, the into-wall component is projected out
  (wall sliding) instead of pushing in and being pushed back.
- **Stuck watchdog ≤0.5s**: 0.4s odometer window (travelled distance,
  immune to false triggers on legit waypoint U-turns). On trigger:
  path invalidated, short probe-checked escape, and patrol/hunt goals
  **repath to a different waypoint** (peek aborts to a different
  waypoint too). Normal progress never triggers it (measured max
  stuck = 0.0s in every sim below).
- **Peek spots validated reachable**: candidates ranked by distance,
  then the best 8 are checked with a real graph path to the hidden
  spot plus a circle-clear hidden→exposed segment. Unreachable spots
  are skipped; approach time budget derives from path length.
- **Patrol order**: greedy nearest-neighbour tour over waypoints
  (array order re-crossed the whole map between nearby points).
- **Engage strafe LOS guard**: a strafe step that would cross a corner
  out of LOS is flipped, or the bot stands and aims — corner flicker
  previously reset the reaction timer every glimpse (now also: memory
  reacquisition costs only 0.4× reaction).
- **Retreat**: graph-routed home; exits once reloaded near spawn
  (≤2.2s cap) instead of staying disarmed up to 4.5s while chased.

## Simulation (docs/evidence/PEEK-113/simulate.js → results.json)

Loads the real config/arena/combat/bot; `Math.random` is seeded per
run so combat spread is reproducible too. Run:
`node docs/evidence/PEEK-113/simulate.js` (exit 0, all checks pass).

### A) 20 seeded navigation sims × 3 difficulties (60 rounds)

Per the PEEK-113 update (stuck/vibrating reported on Easy, Normal
**and** Hard), navigation acceptance runs on all three difficulties
with identical seeds/archetypes. Results are identical per difficulty
(navigation is shared code; only combat tuning differs):

- **Reaches LOS or a peek spot every round: 20/20 on each difficulty**
  (first LOS 2.4–8.6s in 19/20 per difficulty; one hider round at
  18.7s, peek spot reached at 1.4s). Peek spot reached 20/20,
  peek-out 20/20, per difficulty.
- **Max stuck time: 0.0s** on every difficulty (acceptance < 0.5s).
- **Wall clipping: 0 frames** all difficulties (centre never closer
  than radius−0.01 to a wall rect, Euclidean). **Shots without LOS: 0.
  Shots while moving: 0.** No timeouts.

### B) 10-second wall-contact vibration sims (3 placements × 3 difficulties)

- Max stuck **0.0s** on all 9 runs; wall contact ≤ **0.083s** continuous.
- Vibration discriminator: worst full moving-second still **travels
  146.7px** (odometer) — engage strafing back-and-forth has near-zero
  *net* progress over 1s but full travel; a push-in/push-out jam has
  ~zero travel. Intent x-flips ≤10 per run (normal cornering/strafe
  reversals, not per-frame oscillation). Several runs end by killing
  the passive player (0.5–1.8s, after leaving wall contact) before a
  full moving-second window forms; stuck/contact metrics cover those.
  The wall-contact phase itself is the first ~0.1s in every run.

### C) Difficulty tuning (40 seeds × 3 difficulties × 2 scripted players)

Scripted measuring-stick players (bot-like engage cycle): `newPlayer`
(reaction 0.38s, aim ±0.06 rad, turn 3.6 rad/s) and `strongPlayer`
(0.18s, ±0.025 rad, 5.5 rad/s). Bot wins /40, no timeouts anywhere:

| archetype | Easy | Normal | Hard |
|---|---|---|---|
| newPlayer | 10 (25%) | 9 (23%) | **26 (65%)** |
| strongPlayer | 1 (3%) | 7 (18%) | 10 (25%) |

Bot damage dealt (avg, >0 in rounds): vs newPlayer — Easy 47 (26/40),
Normal 41 (28/40), Hard 74 (33/40); vs strongPlayer — Easy 20 (16/40),
Normal 47 (28/40), Hard 59 (36/40).

Reading: **Easy is beatable** (new player wins 75%) **but engaging**
(bot lands damage in ~2/3 of rounds now that it actually reaches
fights). **Normal is softened vs PEEK-103** (reaction 0.38→0.40s, aim
0.055→0.06 rad, burst 0.42→0.40s, settle floor 0.35→0.40, longer
initial settle) and is close for a new player — rounds are decided by
first-burst damage (bot deals damage in 70% of rounds) rather than a
steamroll either way. **Hard is clearly stronger** (65% vs newPlayer,
highest damage at both archetypes). No timeouts in 240 tuning rounds.

Final tuning table (js/bot.js `DIFFICULTIES`):

| | reaction | aim err | turn | burst | initial strafe | lead | settle floor |
|---|---|---|---|---|---|---|---|
| easy | 0.55 | 0.11 | 2.8 | 0.32 | 0.32 | 0.25 | 0.60 |
| normal | 0.40 | 0.06 | 3.6 | 0.40 | 0.30 | 0.50 | 0.40 |
| hard | 0.18 | 0.025 | 5.6 | 0.50 | 0.15 | 0.55 | 0.35 |

(PEEK-103 baseline: easy 0.55/0.09, normal 0.38/0.055, hard 0.25/0.03,
lead 0.5 and settle floor 0.35 for all.)

## Existing test suite

`node --test tests/logic.test.js` passes 8/8 (run repeatedly, incl.
during tuning iterations — bot LOS/move-while-firing invariants hold).
Full `node --test` from repo root: **40/40 pass, 0 fail** (includes
PEEK-101/102 evidence test files discovered by node).

## Notes

- Tuning win-rates are vs scripted archetypes, not humans; the
  archetype first-contact advantage (it camps the pocket pre-aimed)
  is documented behaviour of the measuring stick, and difficulty
  *ordering/gaps* are the intended signal. Human playtest remains the
  final arbiter (B on Normal was the datum for softening).
- No files outside `js/bot.js` + this evidence directory were changed.
