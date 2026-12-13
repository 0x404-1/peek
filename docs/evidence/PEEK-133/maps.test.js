/* PEEK-133 (goose) — evidence: second arena + title map choice.
 * Runs the full frozen-contract validation on BOTH maps, proves the maps
 * are genuinely different layouts, checks setMap mechanics (identity
 * preservation, yard round-trip, default), and exercises hud.titleChoice
 * map buttons (switch arena, return undefined so main.js never starts a
 * match from a map click). DOM-free except the window stub for hud. */
const test = require('node:test');
const assert = require('node:assert/strict');

global.window = global.window || {};   // bot.js/hud.js attach to window.PEEK
require('../../../js/config.js');      // PEEK.config for arena/bot/hud

const arena = require('../../../js/arena.js');
const A = arena;

const R = 16;                       // fighter radius (PEEK.config.figRadius)
const NAMES = ['yard', 'hall'];
const snap = map => JSON.parse(JSON.stringify({
  WALLS: map.WALLS, SPAWNS: map.SPAWNS, WAYPOINTS: map.WAYPOINTS
}));
const distRect = (p, w) => {
  const dx = Math.max(w.x - p.x, 0, p.x - (w.x + w.w));
  const dy = Math.max(w.y - p.y, 0, p.y - (w.y + w.h));
  return Math.hypot(dx, dy);
};
const rot = p => ({ x: A.W - p.x, y: A.H - p.y });

/* ---- contract validity + fairness, parametrised over both maps ---- */
for (const name of NAMES) {
  test(`[${name}] frozen contract holds on the active map`, () => {
    assert.equal(A.setMap(name), name);
    assert.equal(A.mapName(), name);
    assert.ok(A.WALLS.length >= 10 && A.WALLS.length <= 16, 'walls in contract bounds');
    assert.ok(A.WAYPOINTS.length >= 10 && A.WAYPOINTS.length <= 14, 'waypoints 10-14');
    for (const w of A.WALLS) {
      assert.ok(w.w >= 8 && w.h >= 8, 'wall is a real rect');
      assert.ok(w.x >= 0 && w.y >= 0 && w.x + w.w <= A.W && w.y + w.h <= A.H, 'wall in bounds');
    }
    for (const [k, s] of Object.entries(A.SPAWNS)) {
      assert.ok(s.x >= R && s.x <= A.W - R && s.y >= R && s.y <= A.H - R, `${k} spawn in bounds`);
      for (const w of A.WALLS) assert.ok(distRect(s, w) >= R, `${k} spawn clear of walls`);
    }
  });

  test(`[${name}] 180-degree rotational symmetry (fair duel)`, () => {
    for (const w of A.WALLS) {
      const m = { x: A.W - w.x - w.w, y: A.H - w.y - w.h, w: w.w, h: w.h };
      assert.ok(A.WALLS.some(v => v.x === m.x && v.y === m.y && v.w === m.w && v.h === m.h),
        `wall ${JSON.stringify(w)} has a rotational partner`);
    }
    assert.deepEqual(
      { x: A.W - A.SPAWNS.player.x, y: A.H - A.SPAWNS.player.y },
      { x: A.SPAWNS.bot.x, y: A.SPAWNS.bot.y }, 'spawns are rotational partners');
    for (const p of A.WAYPOINTS) {
      const m = rot(p);
      assert.ok(A.WAYPOINTS.some(v => v.x === m.x && v.y === m.y),
        `waypoint ${JSON.stringify(p)} has a rotational partner`);
    }
  });

  test(`[${name}] spawns never see each other; lane opens after moving`, () => {
    assert.equal(A.lineOfSight(A.SPAWNS.player, A.SPAWNS.bot), false,
      'no spawn-to-spawn shootout');
    const left = { x: A.SPAWNS.player.x + 55, y: A.SPAWNS.player.y };
    const right = { x: A.SPAWNS.bot.x - 55, y: A.SPAWNS.bot.y };
    // the lane opens after moving: some mid-lane point sees each end (the
    // S-weave/gates intentionally prevent ONE point seeing both ends)
    const laneMids = A.WAYPOINTS.filter(p => p.x > 300 && p.x < 660);
    assert.ok(laneMids.some(m => A.lineOfSight(m, right)),
      'a lane waypoint sees the far lane stub');
    assert.ok(laneMids.some(m => A.lineOfSight(m, A.SPAWNS.player)),
      'a lane waypoint sees the near lane stub');
  });

  test(`[${name}] waypoints are reachable and never isolated`, () => {
    for (const p of A.WAYPOINTS) {
      assert.ok(p.x >= R && p.x <= A.W - R && p.y >= R && p.y <= A.H - R, 'in bounds');
      for (const w of A.WALLS) assert.ok(distRect(p, w) >= R,
        `waypoint ${JSON.stringify(p)} is >= 16px clear of ${JSON.stringify(w)}`);
    }
    const seen = new Set(A.WAYPOINTS.map(p => `${p.x},${p.y}`));
    for (const p of A.WAYPOINTS) {
      const others = A.WAYPOINTS.filter(q => q !== p);
      assert.ok(others.some(q => A.lineOfSight(p, q)),
        `waypoint ${JSON.stringify(p)} has a LOS edge (bot graph stays connected)`);
    }
    assert.equal(seen.size, A.WAYPOINTS.length, 'no duplicate waypoints');
  });

  test(`[${name}] no wall pair closer than a fighter (no pinch traps)`, () => {
    for (let i = 0; i < A.WALLS.length; i++) for (let j = i + 1; j < A.WALLS.length; j++) {
      const a = A.WALLS[i], b = A.WALLS[j];
      const dx = Math.max(a.x - (b.x + b.w), b.x - (a.x + a.w), 0);
      const dy = Math.max(a.y - (b.y + b.h), b.y - (a.y + a.h), 0);
      assert.ok(Math.hypot(dx, dy) > 2 * R - 0.01,
        `walls ${i + 1}/${j + 1} gap ${Math.hypot(dx, dy).toFixed(1)} > 32`);
    }
  });

  test(`[${name}] collideCircle never leaves a fighter in a wall/out of bounds`, () => {
    let inside = 0;
    const check = (x, y) => {
      const p = { x, y };
      A.collideCircle(p, R);
      assert.ok(p.x >= R && p.x <= A.W - R && p.y >= R && p.y <= A.H - R, 'in bounds');
      for (const w of A.WALLS) assert.ok(distRect(p, w) >= R - 1e-9,
        `resolved point clear of ${JSON.stringify(w)}`);
    };
    for (const w of A.WALLS) {                       // wall interiors must escape
      check(w.x + w.w / 2, w.y + w.h / 2);
      inside++;
    }
    let seed = 133;                                  // deterministic pseudo-random
    for (let i = 0; i < 900; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      check(R + (seed % (A.W - 2 * R)), R + ((seed >> 7) % (A.H - 2 * R)));
    }
    assert.ok(inside > 0, 'sweep covered wall interiors');
  });

  test(`[${name}] rayHitWall and walkability (BFS, 16px fighter)`, () => {
    // down-lane ray from the player spawn must hit the lane obstruction
    const d = A.rayHitWall(A.SPAWNS.player, 0, 2000);
    assert.ok(Number.isFinite(d) && d > 0 && d < A.W, `lane ray hits at ${d}`);
    assert.equal(A.rayHitWall(A.SPAWNS.player, 0, d - 1), Infinity, 'maxDist respected');
    // walkability grid: a 16px circle can traverse spawn -> spawn and reach
    // every waypoint (validates gates, not just line segments)
    const step = 8, cols = Math.ceil(A.W / step), rows = Math.ceil(A.H / step);
    const free = (x, y) => A.WALLS.every(w => distRect({ x, y }, w) >= R - 1e-9);
    const key = (c, r) => r * cols + c;
    const start = key(Math.floor(A.SPAWNS.player.x / step), Math.floor(A.SPAWNS.player.y / step));
    const q = [start], seen = new Set([start]);
    while (q.length) {
      const cur = q.pop(), c = cur % cols, r = (cur - c) / cols;
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nc = c + dc, nr = r + dr;
        if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
        const k = key(nc, nr);
        if (seen.has(k)) continue;
        if (!free(nc * step + step / 2, nr * step + step / 2)) continue;
        seen.add(k); q.push(k);
      }
    }
    const reach = p => seen.has(key(Math.floor(p.x / step), Math.floor(p.y / step)));
    assert.ok(reach(A.SPAWNS.bot), 'bot spawn reachable on foot');
    for (const p of A.WAYPOINTS) assert.ok(reach(p),
      `waypoint ${JSON.stringify(p)} reachable on foot`);
  });
}

/* ---- the two layouts are genuinely different ---- */
test('maps differ: peek corners swap hands, lane obstruction differs', () => {
  A.setMap('yard');
  const yard = snap(A);
  A.setMap('hall');
  const hall = snap(A);
  assert.notDeepEqual(yard.WALLS, hall.WALLS, 'different walls');
  assert.notDeepEqual(yard.WAYPOINTS, hall.WAYPOINTS, 'different waypoints');
  // yard: peek corners hug the LEFT top / RIGHT bottom; hall: the opposite
  const topCorner = ws => ws.find(w => w.y === 0);
  assert.ok(yard.WALLS.find(w => w.y === 0).x < A.W / 2, 'yard top corner is left');
  assert.ok(topCorner(hall.WALLS).x > A.W / 2, 'hall top corner is right');
  // yard lane: two off-centre shutters; hall lane: one self-symmetric block
  const shutters = yard.WALLS.filter(w => w.w === 40 && w.h === 60);
  assert.equal(shutters.length, 2, 'yard has two lane shutters');
  const blocks = hall.WALLS.filter(w => w.x + w.w / 2 === A.W / 2 && w.y + w.h / 2 === A.H / 2);
  assert.equal(blocks.length, 1, 'hall has one centre-symmetric lane block');
  assert.equal(A.lineOfSight(A.SPAWNS.player, A.SPAWNS.bot), false, 'hall lane still blocked');
});

/* ---- setMap mechanics ---- */
test('setMap: default yard, identity preserved, round-trip exact, junk ignored', () => {
  A.setMap('yard');
  const before = snap(A);
  const wallsRef = A.WALLS, waypointsRef = A.WAYPOINTS, spawnsRef = A.SPAWNS;
  assert.equal(A.mapName(), 'yard', 'default map is yard (pre-PEEK-133 behaviour)');
  A.setMap('hall');
  assert.equal(A.WALLS, wallsRef, 'WALLS identity stable across switch');
  assert.equal(A.WAYPOINTS, waypointsRef, 'WAYPOINTS identity stable');
  assert.equal(A.SPAWNS, spawnsRef, 'SPAWNS identity stable');
  assert.notDeepEqual(snap(A), before, 'data actually changed');
  A.setMap('yard');
  assert.deepEqual(snap(A), before, 'switching back restores yard exactly');
  assert.equal(A.setMap('nope'), 'yard', 'unknown name is a no-op returning current');
  assert.equal(A.mapName(), 'yard');
  assert.equal(A.maps().join(','), 'yard,hall');
});

/* ---- the bot navigates on both maps (it reads PEEK.arena live) ---- */
test('bot builds a working nav state and sane intents on both maps', () => {
  require('../../../js/bot.js');                     // attaches to window.PEEK.bot
  const botMod = global.window.PEEK.bot;
  for (const name of NAMES) {
    A.setMap(name);
    const brain = botMod.createBot('normal');
    const botFig = { x: A.SPAWNS.bot.x, y: A.SPAWNS.bot.y, hp: 100, alive: true, angle: Math.PI };
    const playerFig = { x: A.SPAWNS.player.x, y: A.SPAWNS.player.y, hp: 100, alive: true };
    let moved = 0;
    for (let i = 0; i < 240; i++) {              // 4 simulated seconds of patrol
      const intent = botMod.botIntent(brain, botFig, playerFig, 1 / 60);
      assert.ok(intent && Number.isFinite(intent.aimAngle) && intent.move &&
        typeof intent.move.x === 'number' && typeof intent.move.y === 'number',
        `[${name}] frame ${i}: sane intent shape`);
      const len = Math.hypot(intent.move.x, intent.move.y);
      assert.ok(len <= 1.001, `[${name}] frame ${i}: move normalized (len ${len.toFixed(3)})`);
      botFig.x += intent.move.x * 120 / 60;
      botFig.y += intent.move.y * 120 / 60;
      A.collideCircle(botFig, R);
      if (Math.hypot(intent.move.x, intent.move.y) > 0.1) moved++;
      if (!Number.isFinite(botFig.x) || !Number.isFinite(botFig.y)) {
        assert.fail(`[${name}] bot position diverged at frame ${i}`);
      }
    }
    assert.ok(moved > 60, `[${name}] bot actually patrols (${moved}/240 moving frames)`);
    assert.ok(botFig.x >= R && botFig.x <= A.W - R && botFig.y >= R && botFig.y <= A.H - R,
      `[${name}] bot stayed in bounds`);
  }
  A.setMap('yard');
});

/* ---- HUD: title map choice ---- */
test('hud title map choice: switches arena, returns undefined, difficulty intact', () => {
  const window = global.window;
  window.PEEK = window.PEEK || {};
  window.PEEK.input = { sticks: {} };
  const clicks = [];
  window.PEEK.audio = { play: n => clicks.push(n) };
  window.PEEK.arena = arena;                       // reuse the already-loaded module
  require('../../../js/hud.js');
  const hud = window.PEEK.hud;
  A.setMap('yard');
  try {
    const texts = [], boxes = [];
    const ctx = {
      globalAlpha: 1, font: '', fillStyle: '', strokeStyle: '', lineWidth: 1, lineJoin: '',
      save() {}, restore() {}, translate() {}, transform() {},
      beginPath() {}, arc() {}, stroke() {}, fill() {}, moveTo() {}, lineTo() {},
      strokeText() {},
      fillText(label, x, y) { texts.push({ label, x, y }); },
      fillRect(x, y, w, h) { boxes.push({ x, y, w, h }); }
    };
    hud.draw(ctx, { phase: 'title', muted: false });
    assert.ok(texts.some(t => t.label === 'YARD'), 'map row renders YARD');
    assert.ok(texts.some(t => t.label === 'HALL'), 'map row renders HALL');
    assert.ok(texts.some(t => t.label === 'ACTIVE'), 'selected map is marked ACTIVE');
    assert.ok(boxes.some(b => b.x === 288 && b.y === 384), 'yard button drawn');
    assert.ok(boxes.some(b => b.x === 486 && b.y === 384), 'hall button drawn');

    assert.equal(hud.titleChoice(576, 404), undefined, 'hall click returns undefined (no match start)');
    assert.equal(A.mapName(), 'hall', 'arena switched to hall');
    assert.ok(clicks.includes('click'), 'click sound played');
    assert.equal(hud.titleChoice(288 + 90, 384 + 20), undefined, 'yard click returns undefined');
    assert.equal(A.mapName(), 'yard', 'arena switched back to yard');
    assert.equal(hud.titleChoice(288 - 10, 404), undefined, 'miss returns undefined, no switch');
    assert.equal(A.mapName(), 'yard');

    // difficulty row unchanged (main.js starts a match from these)
    assert.equal(hud.titleChoice(81 + 204 * 1 + 90, 302 + 30), 'normal', 'normal still starts');
    assert.equal(hud.titleChoice(81 + 204 * 3 + 90, 302 + 30), 'expert', 'expert still starts');
    assert.equal(A.mapName(), 'yard', 'difficulty click does not touch the map');
  } finally {
    A.setMap('yard');                              // leave the default active
  }
});
