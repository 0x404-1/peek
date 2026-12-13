# PEEK-133 — second arena + title map choice (goose)

Task: add a second symmetric arena with different peek corners and lane, a
map choice on the title screen, bot waypoints valid on both maps. No
gameplay rule changes. Owned files: `js/arena.js`, `js/hud.js` (title only),
plus evidence.

## Design

**`js/arena.js`** — two named layouts, same frozen contract:

| | `yard` (default) | `hall` (new) |
|---|---|---|
| Peek corners | top-LEFT + bottom-RIGHT | top-RIGHT + bottom-LEFT (hands swapped) |
| Lane obstruction | two off-centre shutters → S-weave | one self-symmetric central block with a ~45px gate ABOVE and BELOW (pass over or under) |
| Walls / waypoints | 14 / 13 | 13 / 12 |
| Min wall-pair gap | > 32px | 34px |
| Spawn LOS | blocked (PEEK-110) | blocked (central block) |

- `PEEK.arena.setMap(name)` / `mapName()` / `maps()` switch the active
  layout. `WALLS`/`WAYPOINTS`/`SPAWNS` are refilled **in place** (stable
  identity), so the bot, harnesses and anything holding a reference keeps
  working across switches. Default stays `yard` — zero behaviour change
  unless the player picks the other arena; unknown names are a no-op.
- Bot waypoints are valid **on both maps**: each map's own set is
  ≥16px clear, rotationally symmetric, BFS-walkable by a 16px fighter
  (spawn → spawn and every waypoint), and LOS-connected. `hall`'s chain
  runs through the over-gate with its mirror through the under-gate, so
  the bot can route either side of the central block.
- No gameplay rule changes: config, combat, round flow untouched.

**`js/hud.js`** (title only) — a `YARD / HALL` row under the difficulty
buttons. Clicking a map switches `PEEK.arena` immediately, plays the click,
marks the selection `ACTIVE`, and returns `undefined` from `titleChoice`
so `main.js` never starts a match from a map click — **zero main.js
changes**, difficulty row byte-identical. Enter-to-start uses the current
map; the hint rows were nudged down (448/482/512) for clean spacing.

## Evidence

| Claim | Evidence |
|---|---|
| Contract + fairness hold on both maps | `maps.test.js`: per-map walls in bounds, symmetry, spawn clearance, spawn LOS blocked, lane-opens-after-moving, no pinch traps, `collideCircle` sweep, `rayHitWall`, BFS walkability (16px fighter, spawn→spawn + all waypoints) |
| Maps genuinely differ | peek-corner handedness test, yard's two shutters vs hall's one centre-symmetric block |
| Bot works on both | live `botIntent` patrol sim per map: sane normalized intents, in-bounds, actually moving |
| Title map choice | stub-ctx HUD test: row renders, hall/yard clicks switch `PEEK.arena` and return `undefined`, difficulty clicks still return levels, miss = no switch |
| `setMap` mechanics | default `yard`, identity preserved, yard round-trip byte-identical, junk ignored |
| Screenshots | `title-1280x720.png` (map row, YARD lit ACTIVE), `arena-yard-960x540.png`, `arena-hall-960x540.png` (waypoint dots) via `preview.html` |
| Suites | 18/18 in `maps.test.js`; **105/105** full repo (`run-log.txt`) |

## Integration notes

- `js/main.js` needs no change (verified: `titleChoice` returns levels only
  for difficulty buttons). `js/bot.js` reads `PEEK.arena` live per call —
  map switches apply to the running bot's next decision.
- If a match is in progress when the map changes (possible only via the
  title screen between matches), the next round uses the new layout —
  title-only access keeps this consistent.
