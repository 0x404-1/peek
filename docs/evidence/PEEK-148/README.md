# PEEK-148 — bot personalities

## Brief

Base includes the PEEK-140 weapon profiles and PEEK-146. Add named bot
personalities — Rusher (fast close), Camper (holds angle), Peeker
(wide/narrow fake peeks), Sprayer (burst discipline weak). Title difficulty
still works; personality chosen per match and shown in HUD data. No
wallhack, no stuck regression. Owns only `js/bot.js` + evidence.

## What changed (`js/bot.js` only)

- **Selection:** `createBot(difficulty, options)` picks a personality per
  match — forced via `options.personality` when given, otherwise rolled
  from the bot's rng. Exposed as HUD-ready data on the bot state:
  `personality {id, name, desc}`, `personalityId`, `personalityName`
  (RUSHER/CAMPER/PEEKER/SPRAYER), `personalityDesc`. (Display wiring in
  `js/hud.js` is outside this packet's ownership; the data is ready.)
- **Rusher:** closes distance in engage (radial LOS-checked movement
  until ~170px, or weapon min-range + 45 for bazooka), repositions fast
  (strafe ×0.7), peeks rarely (peekEvery ×1.6) — pushes the fight.
- **Camper:** holds angles — damped shuffle (×0.45 strafe movement),
  longer bursts (×1.35), longer strafe settle (×1.3), peeks often from
  cover (peekEvery ×0.75).
- **Peeker:** gets the full peek repertoire at any difficulty — the
  PEEK-131/132 expert gates (wide/narrow widths, fake peeks, swing-after-
  fake, no-repeat side, alternating pause/hold buckets, pre-aim) now run
  via `peekPlayOf(state)` = expert OR peeker personality. peekEvery ×0.7.
  Expert-only traits (bait retreat, hunt scan, trail-expiry peek, strafe
  shimmy) stay expert-only.
- **Sprayer:** weak burst discipline — bursts ×1.9, barely repositions
  between them (strafe ×0.6). Weapon tap rules still apply on top
  (sniper/shotgun/bazooka fire one shot per burst window regardless).

Difficulty params are unchanged; personality is orthogonal and rolled
per match, so the title difficulty ladder composes with it.

## Evidence — `node docs/evidence/PEEK-148/simulate.js`

Final run in `sim-output.txt`, all checks pass:

- **Per-personality** (hard, rifle, vs strongPlayer, 60 seeds each):
  Rusher 46–14 (avgFireDist 123.7px — closes closest), Camper 52–8
  (slowest rounds 9.3s, lowest shots/s 3.57), Peeker 43–17 (39 fake
  peeks, wide 23 / narrow 48 / swing 30 at *hard*), Sprayer 41–19
  (3.89 shots/s vs camper 3.57). All: LOS 60/60, blind fire 0, wall
  clips 0, timeouts 0, maxStuck 0s; names exposed correctly.
- **Difficulty ladder ordered** (rifle, vs strongPlayer, 80 seeds,
  personalities rolled per round): Easy 32.5% < Normal 52.5% < Hard
  75.0% < Expert 83.8% bot round wins.
- Navigation/vibration pass on all difficulties (shared code unchanged);
  weapon section invariants hold (sniper/bazooka tap-duels may reach the
  clock, as documented in PEEK-142).

## Tests

- `node --test` — 178/178 pass.
