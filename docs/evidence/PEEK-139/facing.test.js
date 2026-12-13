/* PEEK-139 evidence: facing follows movement when the right stick is off (goose).
 *
 * Run from repo root:  node --test docs/evidence/PEEK-139/facing.test.js
 *
 * DOM-free: drives PEEK.input through its _test handlers (logical coords,
 * raw touch ids, key code strings — same conventions as the PEEK-136 suite).
 * NOTE: update() returns the frozen Intent identity object (stable identity,
 * mutated in place) — tests snapshot numbers, never hold the object across
 * frames. West settles at -PI (the bound-normalizer's ±PI equivalent).
 *
 * Acceptance coverage: left-only touch movement turns facing to the move
 * angle (smooth, shortest arc, diagonals included), right-stick aim/fire
 * overrides instantly while moving, firing is never triggered by follow,
 * facing holds the last move direction when the left stick releases, and
 * WASD / mouse / gamepad / dt-free update() are all unchanged.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');

global.window = global.window || {};
require('../../../js/config.js');
const input = require('../../../js/input.js');
const P = input;
const HOME = P.stickHomes;
const R = 56;                     // stick radius (logical px)
const PI = Math.PI;

function fresh() { input.reset(); }

function frame(dt = 1 / 60, player = { x: 480, y: 270 }) {
  return input.update(dt, player);
}

/* run n frames so eased values settle; the engine snaps aim/move to the
 * exact target once the residual is < 0.004 (deterministic for tests) */
function settle(n = 48) {
  let it;
  for (let i = 0; i < n; i++) it = frame();
  return it;
}

function grabMove(dx, dy) {         // left thumb drag from the move base
  input._test.touchStart([{ id: 1, x: HOME.move.x, y: HOME.move.y }]);
  input._test.touchMove([{ id: 1, x: HOME.move.x + dx, y: HOME.move.y + dy }]);
}

function grabAim(dx, dy) {          // right thumb drag from the aim base
  input._test.touchStart([{ id: 2, x: HOME.aim.x, y: HOME.aim.y }]);
  input._test.touchMove([{ id: 2, x: HOME.aim.x + dx, y: HOME.aim.y + dy }]);
}

function release(ids) {             // onTouchEnd takes raw touch ids
  input._test.touchEnd(ids);
}

/* ---- follow: left-only movement turns facing to the move angle ---------- */

test('follow: left-only movement turns facing to the move angle (west)', () => {
  fresh();
  assert.equal(frame().aimAngle, 0);            // starts facing east
  grabMove(-R, 0);                              // left thumb west, full tilt
  const it = settle();
  assert.equal(it.move.x, -1);                  // full analog speed throughout
  assert.ok(Math.abs(Math.abs(it.aimAngle) - PI) < 1e-9,
    'facing settles on the move angle (west, ±PI), got ' + it.aimAngle);
  assert.equal(it.firing, false);               // follow never fires
  release([1]);
});

test('follow: diagonal movement turns facing to the exact diagonal', () => {
  fresh();
  grabMove(-R * Math.SQRT1_2, -R * Math.SQRT1_2);   // up-left (north-west)
  const it = settle();
  assert.ok(Math.abs(it.aimAngle - (-3 * PI / 4)) < 1e-9,
    'facing settles on the NW diagonal, got ' + it.aimAngle);
  release([1]);
});

test('follow is smooth, not instant', () => {
  fresh();
  grabMove(-R, 0);
  const a1 = frame().aimAngle;                  // snapshot: intent is shared
  /* east -> west is a tie on the circle; the wrap eases through -PI */
  assert.ok(a1 < -0.2 && a1 > -(PI - 0.5),
    'one frame eases part-way (got ' + a1.toFixed(4) + ')');
  const a2 = frame().aimAngle;
  assert.ok(a2 < a1 && a2 > -PI,
    'next frame continues toward the move angle (no snap)');
  release([1]);
});

test('follow wraps the short way round the circle (bounded angle)', () => {
  fresh();
  grabMove(R, 0);                               // facing east already
  settle();
  input._test.touchMove([{ id: 1, x: HOME.move.x + R * Math.SQRT1_2,
    y: HOME.move.y + R * Math.SQRT1_2 }]);      // drag to south-east
  const step = frame().aimAngle;                // snapshot
  assert.ok(step > 0 && step < PI / 2,
    'eases the short way down (got ' + step.toFixed(4) + ')');
  const it = settle();
  assert.ok(Math.abs(it.aimAngle - PI / 4) < 1e-9 && Math.abs(it.aimAngle) <= PI + 1e-9,
    'settles on the diagonal, angle bounded, got ' + it.aimAngle);
  release([1]);
});

/* ---- right stick overrides instantly ------------------------------------ */

test('right stick aim/fire overrides follow instantly while moving', () => {
  fresh();
  grabMove(-R, 0);                              // moving west, following
  settle();
  grabAim(R, 0);                                // right thumb east, past deadzone
  const it = frame();                           // ONE frame
  const aimNow = it.aimAngle, fireNow = it.firing, moveNow = it.move.x;
  assert.equal(aimNow, 0, 'aim snaps to the stick angle immediately');
  assert.equal(fireNow, true, 'fire while moving');
  assert.equal(moveNow, -1, 'movement unaffected');
  release([2]);
  const after = settle();                       // released: follow resumes
  assert.equal(after.firing, false, 'fire stops on release');
  assert.ok(Math.abs(Math.abs(after.aimAngle) - PI) < 1e-9,
    'facing eases back to the move direction, got ' + after.aimAngle);
  release([1]);
});

test('right thumb resting inside the deadzone does not fight the follow', () => {
  fresh();
  grabMove(-R, 0);
  settle();
  grabAim(6, 0);                                // 6px < AIM_DEADZONE (14)
  const it = frame();
  const aimNow = it.aimAngle, fireNow = it.firing;
  assert.equal(fireNow, false);
  assert.ok(Math.abs(Math.abs(aimNow) - PI) < 1e-9,
    'still facing west while the thumb rests, got ' + aimNow);
  release([1, 2]);
});

/* ---- release holds the last move direction ------------------------------ */

test('facing holds the last move direction when the left stick releases', () => {
  fresh();
  grabMove(-R, 0);
  settle();
  release([1]);
  const it = settle();
  assert.equal(it.move.x, 0);
  assert.ok(Math.abs(Math.abs(it.aimAngle) - PI) < 1e-9,
    'facing stays where movement left it (does not snap back east), got '
    + it.aimAngle);
});

/* ---- WASD / gamepad / dt-free: unchanged -------------------------------- */

test('WASD never steers facing (keyboard stays frozen-aim)', () => {
  fresh();
  input._test.keyDown('KeyD');                  // D held
  let it;
  for (let i = 0; i < 12; i++) it = frame();
  const moveNow = it.move.x, aimNow = it.aimAngle;
  assert.equal(moveNow, 1);
  assert.equal(aimNow, 0, 'aim does not follow keyboard movement');
  input._test.keyUp('KeyD');
});

test('gamepad movement never steers facing (pad behaviour unchanged)', () => {
  fresh();
  input._test.padFrame({
    axes: [0.8, -0.6, 0, 0],                    // left stick full tilt
    buttons: Array.from({ length: 17 }, () => ({ value: 0, pressed: false })),
  });
  const it = settle();
  const mx = it.move.x, my = it.move.y, aimNow = it.aimAngle;
  assert.ok(Math.abs(mx - 0.8) < 1e-9 && Math.abs(my + 0.6) < 1e-9);
  assert.equal(aimNow, 0, 'pad left stick does not rotate facing');
  assert.equal(it.firing, false);
  input._test.padFrame(null);
});

test('dt-free update() keeps the legacy frozen-aim behaviour', () => {
  fresh();
  grabMove(-R, 0);
  const it = input.update();                    // no dt: back-compat path
  const moveNow = it.move.x, aimNow = it.aimAngle;
  assert.equal(moveNow, -1);                    // raw target, no smoothing
  assert.equal(aimNow, 0, 'no follow without dt');
  release([1]);
});

/* mouse aim must keep priority over follow — kept LAST: mouse.seen is
 * sticky across reset() by design (pointerMode), so it would leak into
 * the other tests' fresh() state and mask the follow path. */
test('mouse aim keeps priority over follow (touch move cannot steal it)', () => {
  fresh();
  input._test.mouseMove(600, 200);
  const aim0 = frame().aimAngle;                // atan2(mouse - player)
  grabMove(-R, 0);
  const it = settle();
  const aimNow = it.aimAngle;
  assert.equal(aimNow, aim0, 'mouse angle survives left-stick movement');
  release([1]);
});
