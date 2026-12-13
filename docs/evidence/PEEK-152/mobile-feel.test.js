/* PEEK-152 (goose) — evidence: mobile feel — aim/fire split + move curve.
 * Real modules (config, arena, combat, input, hud); only the DOM is
 * stubbed. Drives the raw _test handlers like every input evidence suite
 * since PEEK-102.
 *
 * What changed and why (mobile feel only — no new features):
 *   1. Aim/fire split (right stick): the aim ANGLE now tracks past a small
 *      10px deadzone; firing starts only in the OUTER RING past 70% of the
 *      56px stick radius (39.2px). So the right thumb can sweep 360° for
 *      fine aiming without firing, and a deliberate outer-ring push fires.
 *      Release — or dropping back inside the ring — stops firing; the last
 *      aim angle always holds. The HUD draws the ring (sticks.aim
 *      .fireRadius) so the boundary is visible.
 *   2. Move curve: the raw tilt (0..1 over the stick radius) is shaped
 *      with a ^1.6 exponent, rescaled so the deadzone edge stays 0 and
 *      full tilt stays exactly 1. Small/mid tilt is slower and more
 *      precise; full tilt is exactly 210px/s; a diagonal is never faster.
 *      Top speed (config.playerSpeed = 210) and PEEK-150 accel/friction
 *      are untouched (combat.js not modified).
 *   PC mouse/keyboard and gamepad behaviour is byte-identical (the curve
 *   applies to the touch move stick only; pad rescale/mouse untouched).
 */
const test = require('node:test');
const assert = require('node:assert/strict');

global.window = globalThis;   // one PEEK namespace (arena attaches to globalThis)
for (const name of ['config', 'arena', 'combat', 'input', 'hud']) {
  require('../../../js/' + name);
}
const { config: C, arena: A, combat: Combat, input: I, hud } = global.window.PEEK;

const HOME = I.stickHomes;               // { move: {136,458}, aim: {824,458} }
const R = 56;                            // stick radius (unchanged in PEEK-152)
const FIRE = I.sticks.aim.fireRadius;    // 39.2 = 70% of 56

function settle(n = 90) {                // ~1.5s: eased values converge + snap
  let it;
  for (let i = 0; i < n; i++) it = I.update(1 / 60, { x: 480, y: 270 });
  return it;
}
function grabStick(side, dx, dy) {       // drag a thumb from a stick base
  I._test.touchStart([{ id: side === 'aim' ? 2 : 1, x: HOME[side].x, y: HOME[side].y }]);
  I._test.touchMove([{ id: side === 'aim' ? 2 : 1, x: HOME[side].x + dx, y: HOME[side].y + dy }]);
}
function release(ids) { I._test.touchEnd(ids); }
function fresh() { I._test.releaseAll(); I.update(1 / 60, { x: 480, y: 270 }); }
const shaped = px =>                       // PEEK-152 move curve, closed form
  (Math.pow(px / R, 1.6) - Math.pow(8 / R, 1.6)) / (1 - Math.pow(8 / R, 1.6));
const linear = px => Math.min(1, (px - 8) / (R - 8));   // the old rescale

/* ---- 1. aim zone: turn 360° without firing ------------------------------ */

test('aim zone: right thumb sweeps 360° at mid depth, never fires', () => {
  fresh();
  grabStick('aim', 0, 0);
  const seen = new Set();
  for (let deg = 0; deg < 360; deg += 20) {
    const rad = deg * Math.PI / 180;
    I._test.touchMove([{
      id: 2, x: HOME.aim.x + Math.cos(rad) * 25, y: HOME.aim.y + Math.sin(rad) * 25
    }]);
    const it = settle(4);
    assert.equal(it.firing, false, `no fire at ${deg}deg (25px < fire ring ${FIRE}px)`);
    assert.ok(Math.abs(it.aimAngle - rad) < 0.02 ||
              Math.abs(it.aimAngle - rad + 2 * Math.PI) < 0.02,
      `aim tracks the thumb at ${deg}deg (got ${it.aimAngle.toFixed(3)})`);
    seen.add(Math.round(((deg % 360) / 20)));
  }
  assert.ok(seen.size >= 17, `sweep covered the circle (${seen.size}/18 octants)`);
  release([2]);
  settle();
});

test('aim zone floor kept: 9px still neither aims nor fires (PEEK-102 legacy)', () => {
  fresh();
  const before = I.update(1 / 60, { x: 480, y: 270 }).aimAngle;  // aim persists by design
  grabStick('aim', -9, 0);
  const it = settle(4);
  assert.equal(it.firing, false, 'no fire at 9px');
  assert.equal(it.aimAngle, before, 'aim angle untouched at 9px (< 10px deadzone)');
  release([2]);
  settle();
});

/* ---- 2. outer ring fires; release stops; aim stays ---------------------- */

test('outer ring fires: past 70% radius; back inside stops; release stops', () => {
  fresh();
  grabStick('aim', -30, 0);                       // 30px: aim zone
  let it = settle(4);
  assert.equal(it.firing, false, '30px does not fire');
  assert.ok(Math.abs(it.aimAngle - Math.PI) < 1e-9, '30px aims west');

  I._test.touchMove([{ id: 2, x: HOME.aim.x - 45, y: HOME.aim.y }]);   // outer ring
  it = settle(4);
  assert.equal(it.firing, true, '45px (outer ring) fires');

  I._test.touchMove([{ id: 2, x: HOME.aim.x - 25, y: HOME.aim.y }]);   // back inside
  it = settle(4);
  assert.equal(it.firing, false, 'dropping back inside the ring stops firing');
  assert.ok(Math.abs(it.aimAngle - Math.PI) < 1e-9, 'aim still tracks inside the zone');

  I._test.touchMove([{ id: 2, x: HOME.aim.x - 50, y: HOME.aim.y }]);   // ring again
  it = settle(4);
  assert.equal(it.firing, true, 'pushing out again fires');
  release([2]);
  it = settle();
  assert.equal(it.firing, false, 'release stops firing');
  assert.ok(Math.abs(it.aimAngle - Math.PI) < 1e-9, 'aim stays after release');
});

test('ring edge is exclusive: 40px fires (legacy suites push 40px)', () => {
  fresh();
  grabStick('aim', -40, 0);
  const it = settle(4);
  assert.equal(it.firing, true, '40px > 39.2px fires — PEEK-136/137/118 fixtures keep passing');
  release([2]);
  settle();
});

/* ---- 3. move curve: measured numbers ------------------------------------ */

test('move curve: small/mid tilt measurably below linear (numbers), full tilt exact', () => {
  fresh();
  const rows = [];
  for (const px of [14, 20, 28, 40, 56]) {
    grabStick('move', px, 0);
    const it = settle();
    const v = it.move.x;
    release([1]);
    settle();
    rows.push({ px, v, lin: linear(px) });
    if (px === 56) {
      assert.equal(v, 1, 'full tilt (56px) is exactly full speed');
    } else {
      assert.ok(Math.abs(v - shaped(px)) < 0.004,
        `${px}px tilt -> ${v.toFixed(4)} (curve ${shaped(px).toFixed(4)})`);
      assert.ok(v < linear(px) - 0.05,
        `${px}px tilt measurably below linear: ${v.toFixed(3)} vs ${linear(px).toFixed(3)}`);
    }
  }
  // the stated numbers (playerSpeed 210 -> px/s), for the run log:
  for (const r of rows) {
    r.pxps = r.v * C.playerSpeed;
    r.linpxps = r.lin * C.playerSpeed;
  }
  console.log('   PEEK-152 move curve @210px/s:', rows.map(r =>
    `${r.px}px ${r.pxps.toFixed(1)}px/s (linear ${r.linpxps.toFixed(1)})`).join(' | '));
  assert.ok(rows[1].pxps < rows[1].linpxps * 0.75,
    'half-travel tilt is under 75% of the linear speed');
  assert.ok(rows[0].pxps < rows[0].linpxps * 0.60,
    'small tilt is under 60% of the linear speed');
});

test('move curve invariants: 0 at the deadzone edge, monotonic, full speed exact', () => {
  fresh();
  grabStick('move', 9, 0);                       // just past the 8px deadzone
  const it = settle();
  assert.ok(it.move.x > 0 && it.move.x < 0.02, `deadzone edge crawls (x=${it.move.x.toFixed(4)})`);
  release([1]); settle();
  let prev = -1;
  for (const px of [14, 20, 28, 40, 50, 56]) {
    grabStick('move', px, 0);
    const v = settle().move.x;
    assert.ok(v > prev, `curve monotonic at ${px}px (${v.toFixed(4)} > ${prev.toFixed(4)})`);
    prev = v;
    release([1]); settle();
  }
  assert.equal(prev, 1, 'ramp ends exactly at full speed');
});

test('diagonal is not faster: full-tilt NE is exactly full speed', () => {
  fresh();
  grabStick('move', 40, -40);                    // diag, mag 56.6 clamps to full
  const it = settle();
  assert.ok(Math.abs(Math.hypot(it.move.x, it.move.y) - 1) < 1e-9,
    `diagonal magnitude is 1.0 (got ${Math.hypot(it.move.x, it.move.y).toFixed(6)})`);
  release([1]); settle();
  // mid-depth diagonal keeps the same magnitude as a straight mid push
  grabStick('move', 20, -20);                    // mag 28.3 -> same curve as 28.3px
  const mid = settle();
  assert.ok(Math.abs(Math.hypot(mid.move.x, mid.move.y) - shaped(28.284)) < 0.01,
    'mid diagonal shaped by magnitude, direction preserved');
  release([1]); settle();
});

test('top speed untouched: playerSpeed 210 and PEEK-150 constants intact', () => {
  assert.equal(C.playerSpeed, 210, 'config.playerSpeed unchanged');
  assert.equal(Combat.MOVE_ACCEL, 4200, 'PEEK-150 accel untouched (combat.js not modified)');
  assert.equal(Combat.MOVE_FRICTION, 5200, 'PEEK-150 friction untouched');
});

/* ---- 4. PC mouse/keyboard + gamepad unchanged ---------------------------- */

test('PC unchanged: WASD digital, mouse aims + holds to fire', () => {
  fresh();
  I._test.keyDown('KeyW');
  let it = I.update(1 / 60, { x: 480, y: 270 });
  assert.deepEqual(it.move, { x: 0, y: -1 }, 'W is instant digital full speed');
  I._test.keyUp('KeyW');
  I._test.mouseMove(700, 200);
  it = I.update(1 / 60, { x: 480, y: 270 });
  assert.equal(it.firing, false, 'mouse move does not fire');
  I._test.mouseDown();
  it = I.update(1 / 60, { x: 480, y: 270 });
  assert.equal(it.firing, true, 'LMB hold fires');
  I._test.mouseUp();
  settle();
});

test('gamepad unchanged: right stick aims+fires past pad deadzone, trigger fires, left stick linear', () => {
  fresh();
  const pad = axes => ({ connected: true, axes, buttons: new Array(10).fill({ value: 0 }) });
  I._test.padFrame(pad([0, 0, -0.6, 0.8]));
  let it = I.update(1 / 60, { x: 480, y: 270 });
  assert.ok(Math.abs(it.aimAngle - Math.atan2(0.8, -0.6)) < 1e-9, 'pad right stick aims');
  assert.equal(it.firing, true, 'pad right stick still fires past PAD_DEADZONE (0.22)');
  I._test.padFrame(pad([0, 0, 0.2, 0]));
  it = I.update(1 / 60, { x: 480, y: 270 });
  assert.equal(it.firing, false, 'pad fire stops inside the deadzone, aim holds');
  I._test.padFrame(pad([0.5, 0, 0, 0]));         // half tilt: pad stays LINEAR
  it = settle();
  assert.ok(Math.abs(it.move.x - (0.5 - 0.22) / (1 - 0.22)) < 1e-6,
    `pad left-stick rescale is still linear (got ${it.move.x.toFixed(6)})`);
  I._test.padFrame(null);
  settle();
});

/* ---- 5. auto-fire (PEEK-146) untouched ----------------------------------- */

test('auto-fire option still works: flag, capacity and on-target firing intact', () => {
  fresh();
  assert.equal(I.autoFire, false, 'auto-fire defaults off');
  assert.equal(I.toggleAutoFire(), true, 'toggle flips it on');
  assert.equal(I.autoFire, true);
  A.setMap('yard'); A.restoreDoors();
  // clear-lane pair (y=200 corridor): the y=270 lane is closed by a door
  const f = Combat.createFighter({ x: 200, y: 200 }, 'player', 'rifle');
  assert.equal(f.autoFire, true, 'createFighter picks up the auto-fire flag');
  assert.equal(f.capacity, Math.round(C.weapons.rifle.mag * 2 / 3),
    'auto-fire capacity rule untouched');
  Combat.createFighter({ x: 420, y: 200 }, 'bot', 'rifle');   // sets the auto-fire target
  const shots = [];
  // NO firing in the intent — auto-fire must still shoot the visible bot
  Combat.updateFighter(f, { move: { x: 0, y: 0 }, aimAngle: 0, firing: false, reload: false },
    1 / 60, shots, []);
  assert.equal(shots.length, 1, 'auto-fire fires on a visible target with firing:false');
  assert.equal(I.toggleAutoFire(), false, 'toggle flips it back off');
});

/* ---- 6. HUD fire ring ---------------------------------------------------- */

test('input exposes the fire ring; HUD draws it on the aim stick only', () => {
  assert.equal(FIRE, 0.7 * R, 'fire ring = 70% of the 56px stick radius');
  assert.ok(Math.abs(FIRE - 39.2) < 1e-9, 'ring sits at 39.2px');
  assert.equal(I.sticks.move.fireRadius, 0, 'move stick has no fire ring');
  fresh();
  grabStick('aim', -30, 0);                       // aim zone, NOT firing
  settle(4);
  const arcs = [];
  const ctx = {
    save() {}, restore() {}, translate() {}, rotate() {}, transform() {}, setTransform() {},
    beginPath() {}, moveTo() {}, lineTo() {}, fill() {}, fillRect() {}, strokeRect() {},
    fillText() {}, strokeText() {},
    arc(x, y, r) { arcs.push({ x, y, r }); },
    stroke() {}, set font(v) {}, get font() { return ''; },
    set textAlign(v) {}, get textAlign() { return ''; },
    set textBaseline(v) {}, get textBaseline() { return ''; },
    set globalAlpha(v) {}, get globalAlpha() { return 1; },
    set lineWidth(v) {}, get lineWidth() { return 1; },
    set strokeStyle(v) {}, get strokeStyle() { return ''; },
    set fillStyle(v) {}, get fillStyle() { return ''; },
    set lineJoin(v) {}, get lineJoin() { return ''; }
  };
  hud.draw(ctx, { phase: 'play', player: { x: 480, y: 270, hp: 100, weapon: 'rifle', ammo: 12, mag: 12, reloading: 0 },
    bot: { x: 200, y: 270, hp: 100 }, score: { player: 0, bot: 0 }, difficulty: 'easy', timer: 45 });
  const at = (o, r) => arcs.find(a => Math.abs(a.r - r) < 1e-6 &&
    Math.abs(a.x - o.x) < 0.5 && Math.abs(a.y - o.y) < 0.5);
  assert.ok(at(HOME.aim, R), 'aim base ring (56px) drawn at the stick origin');
  assert.ok(at(HOME.aim, 39.2), 'FIRE RING (39.2px) drawn inside the base');
  assert.ok(!arcs.find(a => Math.abs(a.r - 39.2) < 1e-6 &&
    Math.abs(a.x - HOME.move.x) < 60), 'no fire ring on the move stick');
  release([2]); settle();
});

test('sticks.aim visual data keeps the HUD contract (radius/deadzone fields)', () => {
  fresh();
  grabStick('aim', -50, 0);
  settle(2);
  const st = I.sticks.aim;
  assert.equal(st.radius, 56, 'radius unchanged (56px)');
  assert.equal(st.deadzone, 10, 'aim deadzone is now 10 (PEEK-152)');
  assert.ok(Math.abs(st.fireRadius - 39.2) < 1e-9, 'fireRadius exposed for the HUD ring');
  assert.equal(st.mag, 50, 'stick mag reports the raw deflection');
  release([2]); settle();
});
