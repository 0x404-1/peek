# PEEK-148 — bot personalities

## Brief

Add named bot personalities — Rusher (fast close), Camper (holds angle),
Peeker (wide/narrow fake peeks), Sprayer (weak burst discipline). Title
difficulty still works, the personality is chosen per match and shown in
HUD data. No wallhack, no stuck regression. Owns `js/bot.js` + this folder.

## What changed (`js/bot.js` only)

- **Pick:** `createBot(difficulty, options)` uses `options.personality`
  when given, else the match's pick, else draws one from the bot rng and
  holds it. `activePersonality` keeps the pick across the rounds of a
  match, so a round never switches style mid-match.
- **HUD data:** the chosen name is published as data, not drawn here:
  `state.personality {id, name, desc}`, `state.personalityName`
  (`RUSHER`/`CAMPER`/`PEEKER`/`SPRAYER`) and, every frame,
  `state.bot.personality` / `state.bot.personalityId` on the fighter — the
  object `hud.draw(ctx, s)` receives as `s.bot`. `js/hud.js` does not print
  it yet; that file is outside this packet.
- **Controls:** `PEEK.bot.personalities`, `personalityName(id)`,
  `setPersonality(id)`, `currentPersonality()`, `newMatch(rng)`.

### Style per personality

| Personality | Trait in code | Measured (hard, rifle, vs strongPlayer) |
|---|---|---|
| Rusher | Radial LOS-checked push in `engage` until 165 px (weapon min-range + 45 for the bazooka), strafe timer ×0.7, bursts ×0.95, peeks ×1.6 | fires at 123 px average, 3.97 shots/s, kills in 6.5 s, travels 165 px/s |
| Camper | Stands and fires from its spot (`holdStill`), holds the last-seen angle for ~1 s (`holdAngle`), camps the angle where it last met the player instead of touring, bursts ×1.3, strafe ×1.35, peeks ×1.5 | fires at 128 px, 3.12 shots/s (lowest), 100 px/s travel (lowest), rounds last 11.8 s |
| Peeker | Whole PEEK-131/132 peek repertoire at every difficulty (`peekPlayOf`): wide/narrow widths, fake peeks, swing after a fake, no repeated side, alternating pause/hold buckets, pre-aim. Peeks ×0.65 | 47 fake peeks and wide 24 / narrow 49 / swing 38 in 60 rounds at *hard*; fires at 161 px (farthest) |
| Sprayer | Bursts ×1.9, strafe timer ×0.75, aim error ×1.3, peeks ×1.1 | 3.68 shots/s (highest) with the weakest trigger discipline |

The difficulty profile is unchanged, so the difficulty sets skill and the
personality sets style. Camper stop rules: it lets go of the hold once the
player is one hit from death, and after a hold it re-checks corners, so a
round does not stall on a held corner.

The **title difficulty choice is untouched**: `createBot` still reads
`difficulty` exactly as before (`reactionTime` 0.26 / 0.1 / 0.04 / 0.01 for
easy / normal / hard / expert in this run).

## Evidence — `node docs/evidence/PEEK-148/simulate.js`

Full log in `sim-output.txt`, raw data in `results.json`, 1,972 seeded
rounds on the real `config`/`arena`/`combat`/`bot` modules. All checks pass
(`check` block of `results.json`, exit 0).

### 1. Difficulty ladder ordered inside every personality

40 seeds per cell against the strong scripted player (rifle). Bot round-win
share:

| Personality | Easy | Normal | Hard | Expert | Ordered | Climb |
|---|---|---|---|---|---|---|
| Rusher | 23% | 75% | 75% | 98% | yes | +75 |
| Camper | 43% | 45% | 55% | 64% | yes | +22 |
| Peeker | 30% | 43% | 65% | 70% | yes | +40 |
| Sprayer | 25% | 65% | 65% | 88% | yes | +63 |

The ladder never falls as difficulty rises. Camper climbs least: holding an
angle removes part of the positioning error that separates the lower
difficulties.

Classic ladder with the personality rolled per match (80 seeds, rifle):
strong player Easy 26% < Normal 50% < Hard 66% < Expert 84%; new player
Easy 64% < Normal 81% < Hard 95% (Expert 90%, inside the noise of a stick
the bot already beats 95% of the time).

### 2. Each personality shows its signature (hard, 60 seeds)

| Personality | W–L | Timeouts | Avg fire dist | Shots/s | Avg round | Travel/s | Fake peeks | Peek kinds |
|---|---|---|---|---|---|---|---|---|
| Rusher | 46–14 | 0 | 123.1 | 3.97 | 6.5 s | 165 | 0 | normal 67 |
| Camper | 34–26 | 0 | 128.2 | 3.12 | 11.8 s | 100 | 0 | normal 79 |
| Peeker | 40–20 | 0 | 161.0 | 2.97 | 8.9 s | 161 | 47 | wide 24, narrow 49, swing 38 |
| Sprayer | 40–20 | 0 | 129.0 | 3.68 | 7.6 s | 162 | 0 | normal 95 |

Checks: Rusher fires closer than Camper; Camper travels less per second
than Rusher; Sprayer fires more shots per second than Camper; Peeker fakes
peeks and mixes wide/narrow/swing.

### 3. No wallhack, no stuck regression

- Shots without line of sight: **0** in every block (navigation, vibration,
  personality ladder 640 rounds, signature 240 rounds, weapons, tuning).
- Shots while moving: **0** everywhere; wall clips: **0** everywhere.
- Max stalled time (watchdog measure): **0 s** in every personality cell and
  every navigation round, all four difficulties.
- Navigation: 20/20 rounds per difficulty reach line of sight *and* a peek
  spot; vibration setups keep wall contact < 0.07 s with no push-in/push-out.

### 4. Pick held per match, HUD data present

`matchPick` in `results.json`: three consecutive `createBot` calls (three
rounds) return the same personality; `newMatch()` re-draws; the fighter
carries the same name as the bot state for all four difficulties
(`state.bot.personality` == `state.personalityName`); difficulty reaction
times still 0.26 / 0.1 / 0.04 / 0.01.

## Limits

- The sims use scripted players, not a human playtest.
- `main.js` builds a new brain each round (`bot.createBot(s.difficulty)`), so
  the bot holds one personality for the whole match and also for the next
  match in the same page session. Rotating on a new match needs one call —
  `PEEK.bot.newMatch()` in `startMatch` — in `js/main.js`, which this packet
  does not own.
- `js/hud.js` does not print the personality yet (also not owned here).
- A camper can still reach the round clock against a passive opponent:
  1 of 40 expert rounds in the ladder grid, 0 timeouts in its 60 signature
  rounds. Sniper and bazooka tap duels may also reach the clock, as
  documented in PEEK-142.

## Tests

`node --test` — 178 pass, 0 fail (Node 24 local; CI runs Node 20).
