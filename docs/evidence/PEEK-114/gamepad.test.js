/* PEEK-114 evidence: gamepad support in js/input.js (goose).
 *
 * Run from repo root:  node --test docs/evidence/PEEK-114/gamepad.test.js
 * DOM-free: drives PEEK.input through its _test handlers, injecting fake
 * Gamepads via _test.padFrame() (same shape as navigator.getGamepads()
 * entries: {connected, axes: [...], buttons: [{pressed, value}, ...]}).
 *
 * frame() snapshots the intent BEFORE endFrame() because reload/pause/
 * mute are one-frame edge flags by design (the recommended wiring calls
 * endFrame() as the last line of every frame).
 *
 * Contract: same frozen Intent; with no pad connected, touch / WASD /
 * mouse behaviour is unchanged (PEEK-102 suite still covers that and
 * must stay green).
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');

const input = require('../../../js/input.js');

function fresh() {
  input.reset();       // clears keys/sticks/mouse/edges/reload/pad edges
  input._test.padFrame(null);
  input.update(0, { x: 480, y: 270 });   // re-sync with no pad
  input.endFrame();
}

/* Fake pad factory. axes = [lx, ly, rx, ry]; buttons = sparse map of
 * standard-mapping indices -> true | number | {pressed, value}:
 *   2 = X/Square, 7 = right trigger, 8 = Back/Select, 9 = Start.
 * Always emits a full-shape pad (10 buttons) so it passes the same
 * usability check as a real controller. */
function pad(axes, buttons) {
  const b = [];
  for (let i = 0; i < 10; i++) b[i] = { pressed: false, value: 0 };
  for (const k of Object.keys(buttons || {})) {
    const v = buttons[k];
    b[k] = v === true ? { pressed: true, value: 1 }
         : typeof v === 'number' ? { pressed: v > 0, value: v }
         : v;
  }
  return { connected: true, axes, buttons: b };
}

/* Set (or clear) the injected pad, run one update+endFrame pair, and
 * return a mid-frame snapshot of the intent + UI edges. */
function frame(padState, dt) {
  if (padState !== undefined) input._test.padFrame(padState);
  const it = input.update(dt === undefined ? 1 / 60 : dt, { x: 480, y: 270 });
  const snap = {
    move: { x: it.move.x, y: it.move.y },
    aimAngle: it.aimAngle,
    firing: it.firing,
    reload: it.reload,
    pause: input.consumePause(),
    mute: input.consumeMute()
  };
  input.endFrame();
  return snap;
}

/* PEEK-136: stick movement eases toward its target (~45ms) — settle() runs
 * frames until the reported move converges, so analog targets can be
 * asserted exactly. Edge flags (reload/pause/mute) are snap-safe. */
function settle(padState, n = 24) {
  let snap;
  for (let i = 0; i < n; i++) snap = frame(padState, 1 / 60);
  return snap;
}

function near(a, b, eps) {
  return Math.abs(a - b) < (eps || 1e-9);
}

test('no pad: behaviour unchanged, padConnected false', () => {
  fresh();
  const it = frame(null, 1 / 60);
  assert.equal(input.padConnected, false);
  assert.deepEqual(it.move, { x: 0, y: 0 });
  assert.equal(it.firing, false);
  assert.equal(it.reload, false);
  assert.equal(it.pause, false);
  assert.equal(it.mute, false);
});

test('pad connected but idle: no phantom move/fire/reload/edges', () => {
  fresh();
  const it = frame(pad([0, 0, 0, 0], {}), 1 / 60);
  assert.equal(input.padConnected, true);
  assert.deepEqual(it.move, { x: 0, y: 0 });
  assert.equal(it.firing, false);
  assert.equal(it.reload, false);
  assert.equal(it.pause, false);
  assert.equal(it.mute, false);
});

test('left stick: move vector, analog rescale past deadzone', () => {
  fresh();
  // full tilt diagonal: exact unit vector kept (settled — PEEK-136 easing)
  let it = settle(pad([0.8, -0.6, 0, 0], {}));
  assert.ok(near(it.move.x, 0.8) && near(it.move.y, -0.6),
    `full tilt -> (0.8,-0.6), got (${it.move.x},${it.move.y})`);
  // half tilt east: analog walk at (0.3-0.22)/0.78 of full speed
  it = settle(pad([0.3, 0, 0, 0], {}));
  assert.ok(near(it.move.x, (0.3 - 0.22) / 0.78), 'rescaled analog magnitude');
  assert.ok(Math.hypot(it.move.x, it.move.y) < 1, 'half tilt walks slower');
  // inside deadzone: no movement
  it = settle(pad([0.15, -0.1, 0, 0], {}));
  assert.deepEqual(it.move, { x: 0, y: 0 });
});

test('right stick: aims and fires past deadzone; idle stick never clobbers aim', () => {
  fresh();
  let it = frame(pad([0, 0, -0.6, 0.8], {}), 1 / 60);
  assert.ok(near(it.aimAngle, Math.atan2(0.8, -0.6)), 'aims at stick angle');
  assert.equal(it.firing, true, 'fires past deadzone');
  // stick back inside deadzone: aim holds its last value, fire stops
  it = frame(pad([0, 0, 0.2, 0], {}), 1 / 60);
  assert.ok(near(it.aimAngle, Math.atan2(0.8, -0.6)), 'aim persists');
  assert.equal(it.firing, false, 'no fire inside deadzone');
});

test('right trigger fires without changing aim', () => {
  fresh();
  frame(pad([0, 0, 1, 0], {}), 1 / 60);            // park aim east via stick
  const parked = input.intent.aimAngle;
  let it = frame(pad([0, 0, 0, 0], { 7: 0.7 }), 1 / 60);
  assert.equal(it.firing, true, 'RT fires');
  assert.ok(near(it.aimAngle, parked), 'RT leaves aim alone');
  it = frame(pad([0, 0, 0, 0], { 7: 0.4 }), 1 / 60);
  assert.equal(it.firing, false, 'RT under threshold does not fire');
});

test('X / Square reload: same one-shot edge as R (edge, no repeat on hold)', () => {
  fresh();
  let it = frame(pad([0, 0, 0, 0], { 2: true }), 1 / 60);
  assert.equal(it.reload, true, 'X press reloads');
  it = frame(pad([0, 0, 0, 0], { 2: true }), 1 / 60);
  assert.equal(it.reload, false, 'holding X does not spam reload');
  it = frame(pad([0, 0, 0, 0], {}), 1 / 60);
  it = frame(pad([0, 0, 0, 0], { 2: true }), 1 / 60);
  assert.equal(it.reload, true, 'release + press reloads again');
});

test('Start pauses, Back/Select mutes: edges through consume*, repeat-safe', () => {
  fresh();
  let it = frame(pad([0, 0, 0, 0], { 9: true, 8: true }), 1 / 60);
  assert.equal(it.pause, true, 'Start -> pause edge');
  assert.equal(it.mute, true, 'Back -> mute edge');
  assert.equal(input.consumePause(), false, 'pause consumed once');
  assert.equal(input.consumeMute(), false, 'mute consumed once');
  it = frame(pad([0, 0, 0, 0], { 9: true, 8: true }), 1 / 60);
  assert.equal(it.pause, false, 'held Start does not repeat');
  assert.equal(it.mute, false, 'held Back does not repeat');
  frame(pad([0, 0, 0, 0], {}), 1 / 60);
  it = frame(pad([0, 0, 0, 0], { 9: true }), 1 / 60);
  assert.equal(it.pause, true, 're-press fires again');
});

test('pad composes with WASD and the blend is capped at full speed', () => {
  fresh();
  input._test.keyDown('KeyD');                           // keyboard east (1,0)
  // PEEK-136: keyboard snaps instantly even while the pad ramps — after
  // settling, the reported move is the capped blend of both inputs.
  let it = settle(pad([0.6, -0.8, 0, 0], {}));
  const len = Math.hypot(it.move.x, it.move.y);
  assert.ok(len <= 1.0000001, `blend length ${len} <= 1`);
  assert.ok(it.move.x > 0.8 && it.move.y < 0, 'blend points up-right');
  // pad removed again: pure keyboard behaviour intact
  it = frame(null, 1 / 60);
  assert.deepEqual(it.move, { x: 1, y: 0 });
  input._test.keyUp('KeyD');
});

test('touch sticks still win over the pad (no touch behaviour change)', () => {
  fresh();
  input._test.padFrame(pad([0, -1, -1, 0], {}));   // pad: move up, aim west + fire
  input._test.touchStart([{ id: 1, x: 136, y: 458 }]);   // on the move base
  input._test.touchMove([{ id: 1, x: 192, y: 458 }]);  // touch move stick: east full tilt
  let it = input.update(1 / 60, { x: 480, y: 270 });
  assert.ok(it.move.x > 0 && it.move.y === 0,
    'touch move stick wins over pad left stick (eases toward east)');
  assert.ok(near(it.aimAngle, Math.PI), 'pad right stick still aims');
  assert.equal(it.firing, true, 'pad aim stick still fires');
  input.endFrame();
  for (let i = 0; i < 24; i++) { input.update(1 / 60, { x: 480, y: 270 }); input.endFrame(); }
  it = input.update(1 / 60, { x: 480, y: 270 });
  assert.deepEqual({ x: it.move.x, y: it.move.y }, { x: 1, y: 0 },
    'touch move stick settles at full speed east');
  input.endFrame();
  // touch aim stick outranks the pad
  input._test.touchStart([{ id: 2, x: 824, y: 458 }]);
  input._test.touchMove([{ id: 2, x: 824, y: 358 }]);  // touch aim: north
  it = input.update(1 / 60, { x: 480, y: 270 });
  input.endFrame();
  assert.ok(near(it.aimAngle, -Math.PI / 2), 'touch aim wins over pad aim');
});

test('mouse aim/fire unaffected when the pad is idle', () => {
  fresh();
  input._test.padFrame(pad([0, 0, 0, 0], {}));     // connected but idle
  input._test.mouseMove(700, 170);
  input._test.mouseDown(700, 170, 0);
  let it = input.update(1 / 60, { x: 480, y: 270 });
  assert.ok(near(it.aimAngle, Math.atan2(-100, 220)), 'mouse aim still used');
  assert.equal(it.firing, true, 'mouse hold still fires');
  input.endFrame();
  input._test.mouseUp(0);
  it = input.update(1 / 60, { x: 480, y: 270 });
  input.endFrame();
  assert.equal(it.firing, false);
});

test('malformed pads are ignored or read safely', () => {
  fresh();
  // only 2 axes: fails the usability check, contributes nothing
  let it = frame(pad([0.9, -0.9], {}), 1 / 60);
  assert.equal(input.padConnected, false, 'short pad not usable');
  assert.deepEqual(it.move, { x: 0, y: 0 });
  // NaN/Infinity axes: read safely, no crash, no movement
  it = frame(pad([NaN, Infinity, 0, 0], {}), 1 / 60);
  assert.equal(input.padConnected, true, 'well-shaped pad still detected');
  assert.deepEqual(it.move, { x: 0, y: 0 });
  assert.equal(it.firing, false);
});

test('intent object identity is stable across pad frames', () => {
  fresh();
  const ref = input.intent;
  frame(pad([0.5, 0, 0.5, 0.5], { 2: true, 7: 0.9 }), 1 / 60);
  assert.equal(input.intent, ref, 'same live Intent object');
  assert.equal(typeof ref.move.x, 'number');
});

test('reset clears pad state and edges (no stuck edges)', () => {
  fresh();
  input._test.padFrame(pad([0, 0, 0, 0], { 9: true }), 1 / 60);
  input.update(1 / 60, { x: 480, y: 270 });
  input.reset();
  assert.equal(input.padConnected, false, 'reset clears connection flag');
  assert.equal(input.intent.reload, false);
  // a fresh Start press still produces a pause edge afterwards
  const it = frame(pad([0, 0, 0, 0], { 9: true }), 1 / 60);
  assert.equal(it.pause, true, 'edge state not stuck after reset');
});

test('trigger + touch aim stick together stay consistent', () => {
  fresh();
  input._test.padFrame(pad([0, 0, 0, 0], { 7: 0.8 }));
  input._test.touchStart([{ id: 2, x: 824, y: 458 }]);
  input._test.touchMove([{ id: 2, x: 753, y: 458 }]);  // touch aim west (71px)
  const it = input.update(1 / 60, { x: 480, y: 270 });
  input.endFrame();
  assert.equal(it.firing, true, 'RT fires even while touch aim stick active');
  assert.ok(near(it.aimAngle, Math.PI), 'touch aim wins over pad (pad sticks idle)');
});
