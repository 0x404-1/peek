# PEEK-147 — Arena declutter + wall materials (wallbang & breakable doors)

Branch peek-102. Owns **js/arena.js**, **js/combat.js** (material data +
bullet impact path), **js/hud.js** (title hint line) and this evidence
directory. Pulled origin main first (branch includes PEEK-142 bot.js,
PEEK-146 auto-fire, PEEK-148 personalities).

## What shipped

1. **Arena declutter, both maps** — fewer crates, cleaner lanes, the
   2 peek corners + 1 lane per map preserved:
   - `yard` 14 → **10** walls: removed the mid-field crates
     `{230,370,60,60}` / `{670,110,60,60}` and the side peek walls
     `{336,60,24,90}` / `{600,390,24,90}`; the centre crates
     `{430,150,100,70}` / `{430,320,100,70}` stay (now wood); the
     `{230,110}` / `{670,370}` concrete crates, the metal spawn covers
     and both lane shutters stay. WAYPOINTS byte-identical.
   - `hall` 13 → **11** walls: removed the mid crates
     `{240,300,60,60}` / `{660,180,60,60}`; the two gate pillars
     `{430,120,60,70}` / `{470,350,60,70}` became breakable doors; the
     remaining two crates became wood; side peeks `{200,60,24,90}` /
     `{736,390,24,90}` and the centre block `{410,235,140,70}` stay
     concrete. WAYPOINTS byte-identical.
2. **Wall materials** (new `material` field on walls; missing =
   `'concrete'`):
   - `concrete` / `metal`: stop bullets and rockets (classic behavior).
   - `wood`: **penetrable** — a bullet keeps flying with **half damage**
     (`Math.ceil(damage/2)`, bullet flagged `b.pierced`).
   - `door` (`hp: 100`, `maxHp: 100`): penetrable like wood **and**
     breakable — every bullet/rocket impact chips hp via
     `arena.damageWall(wall, dmg)`; at hp 0 the door is spliced out of
     `WALLS`, so sight lines, bullets and movement take the opening
     immediately (no round rebuild).
3. **Per-round door restore**: `arena.loadMap()` clones the map template
   per load and `arena.restoreDoors()` reloads the active map;
   `combat.createFighter()` calls `P.arena?.restoreDoors?.()`, so every
   new round starts with fresh doors. Templates never mutate (PEEK-133
   round-trip stays exact).
4. **New arena QA API**: `rayWall(a, angle, maxDist)` →
   `{d, exit, wall} | null` (entry + exit t of the nearest wall via
   `rayRectSpan`; `rayRectT` wraps it), `materialOf(w)`, `damageWall(w,
   dmg)` → `'broken' | 'hit' | false`, `restoreDoors()`, and
   `arena.draw(ctx, opts)` now paints **material colors** (concrete
   grey, metal blue-grey, wood brown, door amber + hp gauge strip) plus
   spawns/waypoints.
5. **HUD**: title hint line (15px, y517) now teaches the rules —
   *"Bot mirrors your weapon · Wood takes half damage · Doors break
   open · First to 5"*. The 20px controls line (y533) and all frozen
   title rows are untouched.

## Semantics kept frozen on purpose

Every wall still blocks **line-of-sight, rays and movement** exactly as
before — materials change *only* bullet behavior. `lineOfSight`,
`rayHitWall`, `collideCircle` are byte-identical to PEEK-133. That keeps
every legacy fixture green without edits (PEEK-102 LOS/ray checks,
PEEK-133 map filters, PEEK-126 dims, tests/logic.test.js crate ray) and
keeps bot auto-fire honest (it aims through `lineOfSight`, so it won't
spray concrete; spraying wood is allowed and now wallbangs for half).

## Files

- `materials.test.js` — 13 tests on the REAL modules (only audio/input
  shimmed). Bootstrap note: arena.js attaches to `globalThis.PEEK`
  while config/combat/hud attach to `window.PEEK`; the suite unifies
  with `global.window = globalThis;` before the requires.
- `materials-demo.html` — phone QA page (844×390 headless Chrome)
  loading the real config+arena; renders `arena.draw(ctx,
  {waypoints:true})`; `&break=1` breaks both doors through the real
  `damageWall()` API before the frame is drawn.
- `yard-844x390.png`, `yard-broken-844x390.png`, `hall-844x390.png`,
  `hall-broken-844x390.png` — phone-size screenshots, both maps, fresh
  and doors-broken (doors visibly gone / lanes open).
- `browser-console.txt` — [trace] captures of the four runs + visual
  read of each PNG.
- `run-log.txt` — full suite `191/191` (178 pre-existing after the
  PEEK-148 pull + 13 new), PEEK-147 counts, legacy-suite cross-checks.

## Acceptance mapping

| Ticket item | Evidence |
| --- | --- |
| Fewer crates, cleaner lanes, keep 2 peek corners + 1 lane, both maps | materials.test.js #1/#2 (yard 10, hall 11 walls); screenshots vs old layouts; PEEK-133 filters still pass |
| Bot waypoints valid both maps | materials.test.js #4 (clear, unique, LOS-connected to both spawns); waypoints byte-identical so PEEK-142/148 nav is unaffected |
| Concrete/metal stop bullets | materials.test.js #10 (concrete/metal stops clean, 1 wall event, 0 damage) |
| Wooden crates/doors penetrable with half damage | materials.test.js #9 (rifle 22→11, sniper 100→50 through wood); doors also penetrate (see #5/#7) |
| Breakable doors open new angles after damage | materials.test.js #5/#6/#7/#11 (hp chips 100→…→splice opens the straight yard lane / hall vertical cut-through; restoreDoors resets; bazooka one-shot + rocketBoom); yard broken shot shows the lane open, hall broken shot the cut-throughs |
| Phone-size screenshots both maps | the four `*-844x390.png` + traces in browser-console.txt |
| Tests green | run-log.txt: full suite 191/191 incl. legacy suites, no legacy edits |

## Known limitation (out of scope — main.js not owned)

The in-match renderer paints all walls through one `cover()` style and
bakes scenery once at load (`const scenery = buildArena()`), so:

- material tints are only visible in the QA renderer (`arena.draw`),
  not in-game;
- a broken door stays drawn in-game until the page is rebuilt.

Sight/bullet/movement logic all use the live `arena.WALLS`, so a broken
door is *functionally* open immediately. Handing main.js's owner the
note: color walls by `arena.materialOf(w)` and re-bake (or draw live)
on `damageWall === 'broken'`.
