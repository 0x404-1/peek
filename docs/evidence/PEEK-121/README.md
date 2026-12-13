# PEEK-121 — bot difficulty rebalance

## Brief

Playtest: bot won Easy 5-2, Normal 5-3, Hard 5-0 **for the player** — difficulty
was too weak and nearly flat. Navigation (PEEK-113) is fixed; this packet tunes
difficulty only in `js/bot.js`, keeps LOS-only firing / no wallhack, and reruns
navigation sims on all difficulties.

Targets (vs a strong scripted player): bot wins roughly **Easy 15% / Normal
40% / Hard 60%** of rounds, with peek timing/side variation so peeks are less
predictable.

## What changed (`js/bot.js` only)

Parameters (old → new):

| param | Easy | Normal | Hard |
|---|---|---|---|
| reaction | 0.55 → 0.26 | 0.38 → 0.10 | 0.22 → 0.04 |
| aimError | 0.12 → 0.06 | 0.07 → 0.025 | 0.035 → 0.01 |
| turnRate | 3.4 → 3.2 | 4.0 → 4.4 | 5.0 → 6.0 |
| burst | 0.3 → 0.36 | 0.4 → 0.36 | 0.35 → 0.38 |
| strafeTime | [0.9,1.4] → [0.75,1.15] | [0.7,1.1] → [0.6,0.95] | [0.5,0.8] → [0.45,0.75] |
| lead | 0.35 → 0.05 | 0.5 → 0.08 | 0.55 → 0.08 |
| initialStrafe | 0.35 → 0.10 | 0.25 → 0.10 | 0.15 → 0.06 |
| peekEvery | — → [3.0,4.8] | — → [3.0,4.6] | — → [2.6,4.0] |

Behaviour:

- **Peek variation**: burst length varies 0.8–1.25× per burst; peek pause
  0.25–0.8s; after reaching the exposed spot the bot now *holds* a randomized
  0.12–0.47s before pulling back; peek side is chosen randomly (40%) among
  validated spots within 1.25× shortest route + 100px (all candidates still
  graph-verified reachable + circle-clear, PEEK-113 rules).
- **Aim-quality fixes found by tracing** (bot fired more bullets than the
  strong archetype but hit 1–2 vs 3): lead lowered drastically — leading a
  strafing-then-stopping player systematically overshot; first burst now
  waits until aim error < distance-scaled gate (18px at target) instead of
  firing mid-swing from patrol facing.
- **Low-HP retreat**: no longer triggers while LOS is active (turning to flee
  unarmed at 32hp reliably converted lost exchanges into scoreless deaths);
  triggers once LOS breaks with memory active. Ammo retreat unchanged.
  Retreat exit caps shortened (1.5s hard cap).
- Invariants preserved: fires only with current LOS and stationary, graph
  navigation/slide guard/stuck watchdog untouched.

## Evidence — `node docs/evidence/PEEK-121/simulate.js`

Real config/arena/combat/bot. Nav A: 20 seeds × 3 difficulties (hider/roamer
archetypes). Vibration B: 3 placements × 3 difficulties. Tuning C: 80 seeds ×
3 difficulties × 2 archetypes (`newPlayer` reaction 0.38/aim ±0.06;
`strongPlayer` reaction 0.18/aim ±0.025, turn 5.5 — targets are vs strong).

Results (final run, see `sim-output.txt`):

- Navigation all difficulties: LOS + peek reached 20/20 rounds, maxStuck 0s,
  wallClips 0, shotsWithoutLos 0, shotsWhileMoving 0, timeouts 0.
  maxFirstLosAt ≤ 24.9s (one hider outlier per difficulty, peek still reached).
- Vibration: no stuck >0.5s, no wall clip, no blind fire, brief contact only.
- Tuning vs **strongPlayer**: Easy **12/80 = 15%**, Normal **30/80 = 37.5%**,
  Hard **44/80 = 55%** — targets ~15/40/60 met within sampling noise
  (±~5pts at n=80); no round timeouts, maxStuck 0s everywhere.
- Tuning vs newPlayer (reference only): Easy 49/80 (61%), Normal 59/80 (74%),
  Hard 66/80 (83%). Note the scripted archetypes are near-perfect movers
  (exact LOS timing, clean strafe cycles); a casual human sits below
  `newPlayer`, so these rates overstate bot strength vs casual play.

## Tuning path (what didn't work)

- Moderate param strengthening alone: reshuffled noise, strong archetype still
  won ~95% on Easy — first-contact race (bot reaction+initial strafe vs
  archetype 0.33s) and pre-aimed pocket camping dominated.
- Long peek hold (0.15–0.65s) and far-side peek picks: bot died exposed;
  hold shortened, side eligibility tightened to near-shortest routes.
- High lead (0.5–0.55): measured bot bullet angle error ~0.11 rad vs player
  ~0.03; lead → 0.05–0.08 + aim gate cut it to ~0.05–0.07.
- Low-HP retreat during active LOS: removed (see above) — biggest single
  win-rate lever after aim/lead.

## Tests

- `node --test` — 71/71 pass (incl. `tests/logic.test.js` 8/8: LOS-only
  firing, no fire while moving, recoil/walls, scripted round endings).
