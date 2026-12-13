/* PEEK-102 evidence — logic tests for js/arena.js + js/input.js
 * Run:  node --test docs/evidence/PEEK-102/arena-input.test.js
 * DOM-free: input is driven through PEEK.input._test raw handlers
 * (logical coordinates), so this also runs headless in CI.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const arena = require('../../../js/arena.js');
const input = require('../../../js/input.js');

const W = 960, H = 540, R = 16;
const EPS = 1e-6;

/* ---------- helpers ---------- */

function distToRect(px, py, w) {
  const cx = Math.min(Math.max(px, w.x), w.x + w.w);
  const cy = Math.min(Math.max(py, w.y), w.y + w.h);
  return Math.hypot(px - cx, py - cy);
}

function clearOfAllWalls(px, py, r, slack = 1e-6) {
  for (const w of arena.WALLS) {
    if (distToRect(px, py, w) < r - slack) return false;
  }
  return true;
}

function rot(p) { return { x: W - p.x, y: H - p.y }; }        // point symmetry
function rotRect(w) { return { x: W - w.x - w.w, y: H - w.y - w.h, w: w.w, h: w.h }; }

/* ================= ARENA ================= */

test('arena exports the frozen contract surface', () => {
  assert.ok(Array.isArray(arena.WALLS) && arena.WALLS.length >= 10 && arena.WALLS.length <= 16);
  assert.ok(arena.SPAWNS.player && arena.SPAWNS.bot);
  assert.equal(typeof arena.collideCircle, 'function');
  assert.equal(typeof arena.lineOfSight, 'function');
  assert.equal(typeof arena.rayHitWall, 'function');
  assert.equal(arena.W, W);
  assert.equal(arena.H, H);
});

test('walls are valid rects inside the map bounds', () => {
  for (const w of arena.WALLS) {
    assert.ok(w.w > 0 && w.h > 0, `positive size: ${JSON.stringify(w)}`);
    assert.ok(w.x >= 0 && w.y >= 0 && w.x + w.w <= W && w.y + w.h <= H,
      `inside bounds: ${JSON.stringify(w)}`);
  }
});

test('map is 180-degree rotationally symmetric (fair duel)', () => {
  for (const w of arena.WALLS) {
    const mirror = rotRect(w);
    const found = arena.WALLS.some(o =>
      Math.abs(o.x - mirror.x) < EPS && Math.abs(o.y - mirror.y) < EPS &&
      o.w === mirror.w && o.h === mirror.h);
    assert.ok(found, `wall ${JSON.stringify(w)} has no rotational partner`);
  }
  for (const key of ['player', 'bot']) {
    const a = arena.SPAWNS[key], b = arena.SPAWNS[key === 'player' ? 'bot' : 'player'];
    assert.ok(Math.abs(a.x - rot(b).x) < EPS && Math.abs(a.y - rot(b).y) < EPS);
  }
  for (const p of arena.WAYPOINTS) {
    const m = rot(p);
    const found = arena.WAYPOINTS.some(o => Math.abs(o.x - m.x) < EPS && Math.abs(o.y - m.y) < EPS);
    assert.ok(found, `waypoint ${JSON.stringify(p)} has no rotational partner`);
  }
});

test('spawns are at opposite ends and clear of every wall', () => {
  const p = arena.SPAWNS.player, b = arena.SPAWNS.bot;
  assert.ok(p.x < W / 2 && b.x > W / 2, 'opposite ends');
  assert.ok(clearOfAllWalls(p.x, p.y, R), 'player spawn clear');
  assert.ok(clearOfAllWalls(b.x, b.y, R), 'bot spawn clear');
});

test('10-14 waypoints, reachable (>=16px from walls, inside bounds)', () => {
  assert.ok(arena.WAYPOINTS.length >= 10 && arena.WAYPOINTS.length <= 14,
    `waypoint count ${arena.WAYPOINTS.length}`);
  for (const p of arena.WAYPOINTS) {
    assert.ok(p.x >= R && p.x <= W - R && p.y >= R && p.y <= H - R,
      `in bounds: ${JSON.stringify(p)}`);
    for (const w of arena.WALLS) {
      assert.ok(distToRect(p.x, p.y, w) >= R - 1e-6,
        `waypoint ${JSON.stringify(p)} too close to wall ${JSON.stringify(w)}`);
    }
  }
});

test('walls: every pair keeps a fighter-diameter gap (no double overlap)', () => {
  // collideCircle resolves one wall at a time; two walls closer than 2r
  // could trap/ping-pong a fighter between them (PEEK-110 regression guard)
  for (let i = 0; i < arena.WALLS.length; i++) {
    for (let j = i + 1; j < arena.WALLS.length; j++) {
      const a = arena.WALLS[i], b = arena.WALLS[j];
      const dx = Math.max(0, b.x - (a.x + a.w), a.x - (b.x + b.w));
      const dy = Math.max(0, b.y - (a.y + a.h), a.y - (b.y + b.h));
      const d = Math.hypot(dx, dy);
      assert.ok(d >= 2 * R - 1e-6,
        `walls ${i + 1} and ${j + 1} only ${d.toFixed(1)}px apart (< ${2 * R})`);
    }
  }
});

test('map stays connected: a 16px fighter can walk spawn -> spawn (BFS)', () => {
  // the lane must still open after moving: shutters may block sight, not travel
  const step = 8;
  const x0 = R, y0 = R;
  const cols = Math.floor((W - 2 * R) / step) + 1;
  const rows = Math.floor((H - 2 * R) / step) + 1;
  const free = (x, y) => x >= R - 1e-9 && x <= W - R + 1e-9 &&
    y >= R - 1e-9 && y <= H - R + 1e-9 &&
    arena.WALLS.every(w => distToRect(x, y, w) >= R - 1e-9);
  const cell = (x, y) => ({
    cx: Math.round((x - x0) / step),
    cy: Math.round((y - y0) / step)
  });
  const s = cell(arena.SPAWNS.player.x, arena.SPAWNS.player.y);
  const g = cell(arena.SPAWNS.bot.x, arena.SPAWNS.bot.y);
  assert.ok(free(arena.SPAWNS.player.x, arena.SPAWNS.player.y), 'player spawn is standable');
  assert.ok(free(arena.SPAWNS.bot.x, arena.SPAWNS.bot.y), 'bot spawn is standable');
  const seen = new Uint8Array(cols * rows);
  const queue = [s];
  seen[s.cy * cols + s.cx] = 1;
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  let found = false;
  while (queue.length && !found) {
    const cur = queue.shift();
    if (cur.cx === g.cx && cur.cy === g.cy) { found = true; break; }
    for (const [dx, dy] of dirs) {
      const nx = cur.cx + dx, ny = cur.cy + dy;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      const key = ny * cols + nx;
      if (seen[key]) continue;
      seen[key] = 1;
      const px = x0 + nx * step, py = y0 + ny * step;
      if (!free(px, py)) continue;
      if (dx && dy && !free((px + x0 + cur.cx * step) / 2, (py + y0 + cur.cy * step) / 2)) continue;
      queue.push({ cx: nx, cy: ny });
    }
  }
  assert.ok(found, 'walkable path exists between the spawns (lane opens after moving)');
});

test('waypoints: no isolated nav targets (each sees at least one other)', () => {
  // PEEK-103 navigates waypoint graphs with LOS edges; a waypoint that sees
  // nothing would strand the bot there
  for (let i = 0; i < arena.WAYPOINTS.length; i++) {
    const linked = arena.WAYPOINTS.some((q, j) =>
      j !== i && arena.lineOfSight(arena.WAYPOINTS[i], q));
    assert.ok(linked,
      `waypoint ${i} (${arena.WAYPOINTS[i].x},${arena.WAYPOINTS[i].y}) is LOS-isolated`);
  }
});

test('LOS: shutters block spawn-to-spawn; lane opens after moving (PEEK-110)', () => {
  const p = arena.SPAWNS.player, b = arena.SPAWNS.bot;
  assert.equal(arena.lineOfSight(p, b), false, 'spawn-to-spawn must be blocked (PEEK-110)');
  assert.equal(arena.lineOfSight({ x: 760, y: 270 }, { x: 825, y: 270 }), true, 'right lane stub clear');
  assert.equal(arena.lineOfSight({ x: 135, y: 270 }, { x: 240, y: 270 }), true, 'left lane stub clear');
  assert.equal(arena.lineOfSight({ x: 410, y: 224 }, { x: 880, y: 224 }), true, 'down-lane sight returns after the weave');
  assert.equal(arena.lineOfSight({ x: 480, y: 100 }, b), true, 'bot spawn visible from top cut-through');
  assert.equal(arena.lineOfSight({ x: 480, y: 440 }, p), true, 'mirror: player spawn visible from bottom cut-through');
  assert.equal(arena.lineOfSight({ x: 480, y: 100 }, { x: 480, y: 440 }), false, 'blocked by centre crates');
  assert.equal(arena.lineOfSight({ x: 200, y: 140 }, { x: 760, y: 400 }), false, 'blocked diagonally');
  assert.equal(arena.lineOfSight({ x: 124, y: 100 }, { x: 300, y: 60 }), false, 'peek corner wall blocks the top route');
  // fighter-scale: no standing spot for a 16px circle straight down y=270
  // across either shutter, so rounds cannot start as an instant duel
  const R = 16;
  for (let x = 342; x <= 398; x += 4) {
    assert.ok(arena.WALLS.some(w => distToRect(x, 270, w) < R),
      `fighter-scale lane blocked at (${x},270)`);
  }
});

test('collideCircle: cannot overlap any wall or leave bounds', () => {
  // deterministic sweep across the whole map + points inside every wall
  const pts = [];
  for (let x = 4; x < W; x += 17) for (let y = 4; y < H; y += 19) pts.push({ x, y });
  for (const w of arena.WALLS) {
    pts.push({ x: w.x + w.w / 2, y: w.y + w.h / 2 });                    // centre
    pts.push({ x: w.x + 2, y: w.y + 2 });                                // deep corner
    pts.push({ x: w.x + w.w - 2, y: w.y + w.h - 2 });
  }
  pts.push({ x: 2, y: 2 }, { x: W - 2, y: H - 2 }, { x: -50, y: 270 }, { x: 480, y: -50 });
  for (const p of pts) {
    const q = arena.collideCircle({ x: p.x, y: p.y }, R);
    assert.ok(q.x >= R - 1e-6 && q.x <= W - R + 1e-6, `x in bounds for ${JSON.stringify(p)}`);
    assert.ok(q.y >= R - 1e-6 && q.y <= H - R + 1e-6, `y in bounds for ${JSON.stringify(p)}`);
    for (const w of arena.WALLS) {
      assert.ok(distToRect(q.x, q.y, w) >= R - 1e-6,
        `point ${JSON.stringify(p)} -> ${JSON.stringify(q)} overlaps wall ${JSON.stringify(w)}`);
    }
  }
});

test('collideCircle mutates in place, returns same ref, no drift when resting on a wall', () => {
  const p = { x: 480, y: 185 };                       // centre of top crate
  const out = arena.collideCircle(p, R);
  assert.equal(out, p, 'same object mutated');
  const resting = { x: 140 - R, y: 60 };              // flush against wall 1
  arena.collideCircle(resting, R);
  assert.equal(distToRect(resting.x, resting.y, arena.WALLS[0]), R, 'exact contact preserved');
});

test('rayHitWall: distances, lane rays hit the shutters, maxDist respected', () => {
  // straight up from just below the top-centre crate -> bottom face at y=220
  const up = arena.rayHitWall({ x: 480, y: 260 }, -Math.PI / 2, 1000);
  assert.ok(Math.abs(up - 40) < 1e-6, `up distance 40, got ${up}`);
  assert.equal(arena.rayHitWall({ x: 480, y: 260 }, -Math.PI / 2, 20), Infinity, 'respects maxDist');
  assert.equal(arena.rayHitWall({ x: 80, y: 270 }, 0, 5000), 270, 'east lane ray stops at left shutter (x=350)');
  assert.equal(arena.rayHitWall({ x: 880, y: 270 }, Math.PI, 5000), 270, 'west lane ray stops at right shutter (x=610)');
  // diagonal at the bottom-right crate: entry on its left face (x=670)
  const ang = Math.atan2(130, 220);
  const t = arena.rayHitWall({ x: 480, y: 270 }, ang, 1000);
  const expected = 190 * Math.hypot(220, 130) / 220;
  assert.ok(Math.abs(t - expected) < 1e-3, `diag hit ${t} ~= ${expected}`);
  assert.equal(arena.rayHitWall({ x: 480, y: 185 }, 0, 100), 0, 'origin inside wall -> 0');
  assert.equal(arena.rayHitWall({ x: 240, y: 222 }, Math.PI), Infinity, 'no maxDist = unbounded (west from the over-shutter peek)');
});

test('arena.draw works with a stub ctx (QA helper)', () => {
  const calls = [];
  const stub = new Proxy({}, {
    get: (t, prop) => (prop in t ? t[prop] : (...a) => calls.push(String(prop))),
    set: (t, prop, v) => { t[prop] = v; return true; }
  });
  assert.doesNotThrow(() => arena.draw(stub, { waypoints: true }));
  assert.ok(calls.includes('fillRect'), 'draws floor/walls');
});

/* ================= INPUT ================= */

/* Full isolation before every input test: clears keys, sticks, mouse-down,
 * edges, reload TTL and aim. mouse.seen is intentionally persistent
 * (matches a page where a mouse has been used). */
function fresh() {
  input.reset();
}

function frame(dt = 1 / 60, player) {
  return input.update(dt, player);
}

/* PEEK-136: stick input eases toward its target (~45ms) — run a few frames
 * so a settled analog value can be asserted exactly. */
function settle(n = 24, dt = 1 / 60) {
  let it;
  for (let i = 0; i < n; i++) it = frame(dt);
  return it;
}

test('initial intent matches the frozen Intent shape', () => {
  fresh();
  const it = frame();
  assert.deepEqual(it.move, { x: 0, y: 0 });
  assert.equal(typeof it.aimAngle, 'number');
  assert.equal(it.firing, false);
  assert.equal(it.reload, false);
  assert.deepEqual(Object.keys(it).sort(), ['aimAngle', 'firing', 'move', 'reload']);
});

test('WASD: normalized move, diagonals included, releases to zero', () => {
  fresh();
  input._test.keyDown('KeyW');
  assert.deepEqual(frame().move, { x: 0, y: -1 });
  input._test.keyDown('KeyD');
  const m = frame().move;
  const len = Math.hypot(m.x, m.y);
  assert.ok(Math.abs(len - 1) < EPS && m.x > 0 && m.y < 0, 'diagonal normalized (up-right)');
  input._test.keyUp('KeyW'); input._test.keyUp('KeyD');
  assert.deepEqual(frame().move, { x: 0, y: 0 });
  input._test.keyDown('KeyS'); input._test.keyDown('KeyA');
  assert.ok(frame().move.x < 0 && frame().move.y > 0);
  input._test.keyUp('KeyS'); input._test.keyUp('KeyA');
});

test('R reload is a one-shot edge (endFrame) and self-expires via TTL', () => {
  fresh();
  input._test.keyDown('KeyR');
  assert.equal(frame().reload, true);
  input.endFrame();
  assert.equal(frame().reload, false);
  // TTL path: no endFrame calls at all
  input._test.keyDown('KeyR');
  assert.equal(frame().reload, true);
  let sawTrue = true, expired = false;
  for (let i = 0; i < 30; i++) {
    if (!frame().reload) { expired = true; break; }
  }
  assert.ok(expired, 'reload intent expires without endFrame()');
  assert.equal(frame().reload, false);
});

test('P / Esc / M produce edge flags, repeat-guarded, consumed once', () => {
  fresh();
  input._test.keyDown('KeyP', true);           // OS auto-repeat
  assert.equal(input.pausePressed, false, 'repeat does not retrigger');
  input._test.keyDown('KeyP', false);
  assert.equal(input.pausePressed, true);
  assert.equal(input.consumePause(), true);
  assert.equal(input.pausePressed, false);
  assert.equal(input.consumePause(), false);
  input._test.keyDown('Escape');
  assert.equal(input.consumePause(), true);
  input._test.keyDown('KeyM');
  assert.equal(input.consumeMute(), true);
  input._test.keyUp('KeyM'); input._test.keyDown('KeyM');
  assert.equal(input.consumeMute(), true, 're-press works');
});

test('mouse: aims at player, hold LMB fires, release stops', () => {
  fresh();
  const player = { x: 480, y: 270 };
  input._test.mouseMove(672, 390);             // dx=192, dy=120
  const it = frame(1 / 60, player);
  assert.ok(Math.abs(it.aimAngle - Math.atan2(120, 192)) < EPS, 'aim angle from player pos');
  assert.equal(it.firing, false);
  input._test.mouseDown(672, 390, 0);
  assert.equal(frame(1 / 60, player).firing, true);
  input._test.mouseUp(0);
  assert.equal(frame(1 / 60, player).firing, false);
});

test('mouse aim works via setPlayer without per-frame player arg', () => {
  fresh();
  input.setPlayer({ x: 480, y: 270 });
  input._test.mouseMove(480, 100);
  const it = frame();
  assert.ok(Math.abs(it.aimAngle - (-Math.PI / 2)) < EPS);
  input.setPlayer(null);
});

test('twin-stick touch: both thumbs at once (move + aim + fire)', () => {
  fresh();
  /* PEEK-136: thumbs land ON the fixed visible bases (stickHomes) —
   * origins stay at the bases, vectors measured from them. */
  input._test.touchStart([{ id: 1, x: 136, y: 458 }, { id: 2, x: 824, y: 458 }]);
  frame();                                   // visuals + pointerMode update here
  assert.equal(input.sticks.move.active, true);
  assert.equal(input.sticks.aim.active, true);
  assert.equal(input.pointerMode, 'touch');
  input._test.touchMove([{ id: 1, x: 192, y: 458 }]);   // full tilt right (56px)
  input._test.touchMove([{ id: 2, x: 753, y: 387 }]);   // push up-left (-71,-71)
  const it = settle();
  assert.deepEqual(it.move, { x: 1, y: 0 });
  assert.ok(Math.abs(it.aimAngle - Math.atan2(-71, -71)) < EPS);
  assert.equal(it.firing, true, 'fires past deadzone');
  assert.equal(input.sticks.move.mag, 56);
  input._test.touchEnd([1, 2]);
  const after = settle();
  assert.deepEqual(after.move, { x: 0, y: 0 });
  assert.equal(after.firing, false);
  assert.equal(after.reload, false);
});

test('touch: aim stick below deadzone neither aims nor fires', () => {
  fresh();
  input._test.touchStart([{ id: 2, x: 824, y: 458 }]);  // on the aim base
  input._test.touchMove([{ id: 2, x: 815, y: 458 }]);   // 9px < 14 deadzone
  const it = frame();
  assert.equal(it.firing, false);
  assert.equal(it.aimAngle, 0, 'aim unchanged');
  input._test.touchEnd([2]);
});

test('touch: left half moves, right half aims, occupied half ignores extra finger', () => {
  fresh();
  input._test.touchStart([{ id: 7, x: 100, y: 300 }, { id: 8, x: 140, y: 320 }]);
  frame();
  assert.ok(input.sticks.move.active);
  assert.equal(input.sticks.aim.active, false, 'second left-half touch ignored');
  input._test.touchStart([{ id: 9, x: 860, y: 300 }]);
  frame();
  assert.ok(input.sticks.aim.active);
  input._test.touchEnd([7, 8, 9]);
  frame();
  assert.equal(input.sticks.move.active, false);
  assert.equal(input.sticks.aim.active, false);
});

test('touch move overrides keyboard, keyboard resumes after release', () => {
  fresh();
  input._test.keyDown('KeyW');
  assert.deepEqual(frame().move, { x: 0, y: -1 });
  input._test.touchStart([{ id: 3, x: 136, y: 458 }]);  // on the move base
  input._test.touchMove([{ id: 3, x: 136, y: 522 }]);   // down 64 = full tilt
  assert.deepEqual(settle().move, { x: 0, y: 1 });
  input._test.touchEnd([3]);
  assert.deepEqual(frame().move, { x: 0, y: -1 }, 'keyboard resumes (digital, instant)');
  input._test.keyUp('KeyW');
  frame();
});

test('stick visuals expose HUD-ready data', () => {
  fresh();
  const st = input.sticks.move;
  input._test.touchStart([{ id: 4, x: 136, y: 458 }]);  // on the move base
  input._test.touchMove([{ id: 4, x: 196, y: 458 }]);
  frame();
  assert.equal(st.active, true);
  assert.equal(st.ox, 136); assert.equal(st.oy, 458);
  assert.equal(st.x, 196);  assert.equal(st.y, 458);
  assert.equal(st.dx, 60);  assert.equal(st.dy, 0);
  assert.equal(st.mag, 60);
  assert.equal(st.radius, 56);
  assert.equal(st.deadzone, 8);            // PEEK-136: small move deadzone
  input._test.touchEnd([4]);
  frame();
  assert.equal(st.active, false);
  assert.equal(st.mag, 0);
});

test('pointerMode transitions touch -> mouse -> touch', () => {
  fresh();
  input._test.touchStart([{ id: 5, x: 150, y: 430 }]);
  frame();
  assert.equal(input.pointerMode, 'touch');
  input._test.touchEnd([5]);
  input._test.mouseMove(600, 300);
  frame();
  assert.equal(input.pointerMode, 'mouse');
  input._test.touchStart([{ id: 6, x: 800, y: 430 }]);
  frame();
  assert.equal(input.pointerMode, 'touch');
  input._test.touchEnd([6]);
  frame();
});

test('update() returns the live intent object (stable identity)', () => {
  fresh();
  assert.equal(frame(), input.intent);
});

test('releaseAll clears keys/sticks/mouse (used on blur)', () => {
  fresh();
  input._test.keyDown('KeyW');
  input._test.mouseDown(500, 300, 0);
  input._test.touchStart([{ id: 1, x: 120, y: 430 }, { id: 2, x: 820, y: 430 }]);
  input._test.releaseAll();
  const it = frame();
  assert.deepEqual(it.move, { x: 0, y: 0 });
  assert.equal(it.firing, false);
  assert.equal(input.sticks.move.active, false);
  assert.equal(input.sticks.aim.active, false);
});
