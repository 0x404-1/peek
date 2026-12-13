/* PEEK-136 evidence: fixed visible twin sticks (goose).
 *
 * Run from repo root:  node --test docs/evidence/PEEK-136/twin-sticks.test.js
 *
 * DOM-free: drives PEEK.input through its _test handlers (logical coords).
 * Phone-acceptance coverage: simultaneous left-thumb move in 8 directions at
 * full speed, right-thumb 360-degree turn + fire while moving, both thumbs at
 * once, release recentres, small deadzone, analog speed curve (full tilt =
 * full speed, small tilt walks), no axis snapping, smooth acceleration —
 * with WASD / mouse / gamepad / touch buttons all unchanged.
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
const EPS = 1e-6;

function fresh() { input.reset(); }

function frame(dt = 1 / 60, player = { x: 480, y: 270 }) {
  return input.update(dt, player);
}

/* run n frames so eased stick values settle exactly (engine snaps <0.004) */
function settle(n = 24) {
  let it;
  for (let i = 0; i < n; i++) it = frame();
  return it;
}

function grabMove(dx, dy) {         // thumb drag from the move base
  input._test.touchStart([{ id: 1, x: HOME.move.x, y: HOME.move.y }]);
  input._test.touchMove([{ id: 1, x: HOME.move.x + dx, y: HOME.move.y + dy }]);
}

/* ---- fixed visible bases ------------------------------------------------ */

test('fixed bases: thumbs on the visible base drive it from the home origin', () => {
  fresh();
  // well inside the 100px grab radius of the move home
  input._test.touchStart([{ id: 1, x: HOME.move.x + 18, y: HOME.move.y - 12 }]);
  frame();
  const st = input.sticks.move;
  assert.equal(st.active, true, 'move stick grabbed');
  assert.equal(st.ox, HOME.move.x, 'origin is the visible base (bottom-left)');
  assert.equal(st.oy, HOME.move.y);
  input._test.touchEnd([1]);
});

test('fixed bases: thumbs elsewhere in the half float from their own start', () => {
  fresh();
  input._test.touchStart([{ id: 1, x: 100, y: 250 }]);  // mid-left, far from base
  frame();
  const st = input.sticks.move;
  assert.equal(st.active, true);
  assert.equal(st.ox, 100, 'floating origin at the touch point (still drawn)');
  assert.equal(st.oy, 250);
  input._test.touchEnd([1]);
});

/* ---- 8 directions at full speed (phone acceptance) ----------------------- */

test('left thumb: 8 directions at full speed from the base, no axis snapping', () => {
  const dirs = [
    ['E', 1, 0], ['NE', Math.SQRT1_2, -Math.SQRT1_2], ['N', 0, -1],
    ['NW', -Math.SQRT1_2, -Math.SQRT1_2], ['W', -1, 0],
    ['SW', -Math.SQRT1_2, Math.SQRT1_2], ['S', 0, 1],
    ['SE', Math.SQRT1_2, Math.SQRT1_2]
  ];
  for (const [name, ux, uy] of dirs) {
    fresh();
    grabMove(ux * R, uy * R);              // full 56px deflection
    const it = settle();
    assert.ok(Math.hypot(it.move.x, it.move.y) > 0.999,
      `${name}: full tilt is full speed (got ${it.move.x},${it.move.y})`);
    assert.ok(Math.abs(it.move.x - ux) < 1e-3 && Math.abs(it.move.y - uy) < 1e-3,
      `${name}: exact analog direction, no axis snapping`);
    input._test.touchEnd([1]);
  }
});

test('analog speed curve: small tilt walks, magnitude is monotonic', () => {
  fresh();
  grabMove(14, 0);                          // small tilt
  let it = settle();
  const walk = it.move.x;
  assert.ok(walk > 0.05 && walk < 0.35, `small tilt walks (x=${walk.toFixed(3)})`);
  input._test.touchMove([{ id: 1, x: HOME.move.x + 30, y: HOME.move.y }]);
  it = settle();
  const mid = it.move.x;
  assert.ok(mid > walk && mid < 0.999, 'curve is monotonic');
  input._test.touchMove([{ id: 1, x: HOME.move.x + R, y: HOME.move.y }]);
  it = settle();
  assert.equal(it.move.x, 1, 'full tilt reaches exactly full speed');
  input._test.touchEnd([1]);
});

/* ---- right thumb: 360-degree turn + fire while moving (phone acceptance) -- */

test('right thumb: full 360-degree turn, firing past the threshold', () => {
  fresh();
  input._test.touchStart([{ id: 2, x: HOME.aim.x, y: HOME.aim.y }]);
  const angles = [];
  for (let a = 0; a < 360; a += 20) {
    const rad = a * Math.PI / 180;
    input._test.touchMove([{
      id: 2, x: HOME.aim.x + Math.cos(rad) * 40, y: HOME.aim.y + Math.sin(rad) * 40
    }]);
    const it = frame();
    angles.push(it.aimAngle);
    assert.equal(it.firing, true, `fires at ${a}deg (40px > 14px threshold)`);
  }
  const seen = new Set(angles.map(a => Math.round(((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) / (Math.PI / 9))));
  assert.ok(seen.size >= 17, `sweep covered the full circle (${seen.size}/18 octants)`);
  // back inside the deadzone: fire stops, aim holds
  input._test.touchMove([{ id: 2, x: HOME.aim.x + 6, y: HOME.aim.y }]);
  const idle = frame();
  assert.equal(idle.firing, false, 'no fire inside the deadzone');
  input._test.touchEnd([2]);
});

test('both thumbs at once: move at full speed while turning and firing', () => {
  fresh();
  input._test.touchStart([{ id: 1, x: HOME.move.x, y: HOME.move.y },
                          { id: 2, x: HOME.aim.x, y: HOME.aim.y }]);
  input._test.touchMove([{ id: 1, x: HOME.move.x, y: HOME.move.y - R },   // sprint north
                         { id: 2, x: HOME.aim.x - 40, y: HOME.aim.y }]);  // aim west
  const it = settle();
  assert.deepEqual(it.move, { x: 0, y: -1 }, 'full-speed move while aiming');
  assert.ok(Math.abs(it.aimAngle - Math.PI) < EPS, 'turned to west');
  assert.equal(it.firing, true, 'fires while moving');
  // rotate the aim thumb 180 degrees without lifting the move thumb
  input._test.touchMove([{ id: 2, x: HOME.aim.x + 40, y: HOME.aim.y }]);
  const turned = frame();
  assert.ok(Math.abs(turned.aimAngle) < EPS, 'turned to east mid-move');
  assert.equal(turned.firing, true, 'still firing');
  assert.deepEqual(turned.move, { x: 0, y: -1 }, 'move unaffected by aim turn');
  input._test.touchEnd([1, 2]);
});

/* ---- release recentres --------------------------------------------------- */

test('release recentres: knob returns to base, new press starts from zero', () => {
  fresh();
  grabMove(R, 0);
  settle();
  assert.equal(input.intent.move.x, 1);
  input._test.touchEnd([1]);
  settle();
  const st = input.sticks.move;
  assert.equal(st.active, false, 'stick released');
  assert.equal(st.dx, 0 && st.dy, 0, 'knob offset cleared');
  assert.equal(st.mag, 0, 'knob recentred');
  assert.deepEqual(input.intent.move, { x: 0, y: 0 }, 'movement stopped');
  // a fresh press on the base starts from centre (no inherited deflection)
  input._test.touchStart([{ id: 5, x: HOME.move.x, y: HOME.move.y }]);
  frame();
  assert.deepEqual(input.intent.move, { x: 0, y: 0 }, 'press on the base starts at zero');
  input._test.touchEnd([5]);
});

/* ---- smooth acceleration -------------------------------------------------- */

test('smooth acceleration: stick ramps up, glides down, dt-free calls snap', () => {
  fresh();
  grabMove(0, -R);                          // full tilt north
  const first = frame();                     // one frame with dt
  assert.ok(first.move.y < 0 && first.move.y > -0.6, 'ramps (no instant snap)');
  const it = settle();
  assert.deepEqual(it.move, { x: 0, y: -1 }, 'settles at full speed');
  input._test.touchEnd([1]);
  const released = frame();
  assert.ok(released.move.y < 0 && released.move.y > -1, 'glides down, no jerk');
  const done = settle();
  assert.deepEqual(done.move, { x: 0, y: 0 }, 'stops exactly at zero');
  // back-compat: update() without dt reports the raw target immediately
  grabMove(R, 0);
  const raw = input.update(undefined, { x: 480, y: 270 });
  assert.deepEqual({ x: raw.move.x, y: raw.move.y }, { x: 1, y: 0 });
  input._test.touchEnd([1]);
});

test('keyboard stays digital: instant press and release alongside stick easing', () => {
  fresh();
  input._test.keyDown('KeyW');
  assert.deepEqual(frame().move, { x: 0, y: -1 }, 'keyboard press is instant');
  input._test.keyUp('KeyW');
  assert.deepEqual(frame().move, { x: 0, y: 0 }, 'keyboard release is instant');
  // a stick mid-ease hands over to the keyboard instantly
  grabMove(R, 0);
  frame();
  input._test.keyDown('KeyW');
  input._test.touchEnd([1]);
  assert.deepEqual(frame().move, { x: 0, y: -1 }, 'keyboard resumes instantly');
  input._test.keyUp('KeyW');
  frame();
});

/* ---- nothing else broke --------------------------------------------------- */

test('touch buttons still own their zones; sticks ignore them', () => {
  fresh();
  const pz = P.buttons[0];
  input._test.touchStart([{ id: 9, x: pz.x + 8, y: pz.y + 8 }]);
  assert.equal(pz.pressed, true, 'pause button pressed');
  assert.equal(input.sticks.move.active, false, 'no stick from a button touch');
  assert.equal(input.consumePause(), true, 'pause edge flowed');
  input._test.touchEnd([9]);
});

test('mouse and gamepad behaviour unchanged', () => {
  fresh();
  input._test.mouseMove(800, 170);
  input._test.mouseDown(800, 170, 0);
  let it = frame();
  assert.ok(Math.abs(it.aimAngle - Math.atan2(170 - 270, 800 - 480)) < EPS,
    'mouse aim unchanged');
  assert.equal(it.firing, true, 'mouse fire unchanged');
  input._test.mouseUp(0);
  // gamepad: full left stick settles at full speed
  input._test.padFrame({ connected: true,
    axes: [0.8, -0.6, 0, 0],
    buttons: Array.from({ length: 10 }, () => ({ pressed: false, value: 0 })) });
  for (let i = 0; i < 24; i++) it = frame();
  assert.ok(Math.abs(it.move.x - 0.8) < 1e-9 && Math.abs(it.move.y + 0.6) < 1e-9,
    'pad analog curve unchanged (settled)');
  input._test.padFrame(null);
});

test('touchCapable flag: false in Node, overridable for HUD QA', () => {
  fresh();
  assert.equal(P.touchCapable, false, 'no touch APIs in Node');
  P._test.setTouchCapable(true);
  assert.equal(P.touchCapable, true, 'override works');
  P._test.setTouchCapable(null);
  assert.equal(P.touchCapable, false, 'override cleared');
});

/* ---- phone-bug regression guards ------------------------------------------ */

test('compat mouse events right after a tap cannot twitch aim or fire', () => {
  fresh();
  const winL = {};
  const realWindow = global.window;
  global.window = Object.assign(Object.create(realWindow || null), {
    addEventListener(t, fn) { winL[t] = fn; },
    removeEventListener(t) { delete winL[t]; }
  });
  const canvas = {
    style: {},
    listeners: {},
    addEventListener(type, fn) { this.listeners[type] = fn; },
    removeEventListener(type) { delete this.listeners[type]; },
    getBoundingClientRect() { return { left: 0, top: 0, width: 960, height: 540 }; },
    fire(type, ev) { this.listeners[type](ev); }
  };
  input.init(canvas);
  try {
    const ev = id => ({ preventDefault() {}, changedTouches: [{ identifier: id, clientX: 136, clientY: 458 }] });
    canvas.fire('touchstart', ev(4));            // a real tap (dom path)
    canvas.fire('touchend', ev(4));
    const aimBefore = frame().aimAngle;          // aim holds last real mouse pos
    // phone browsers synthesise compat mouse events right after — mousedown
    // arrives on the canvas, mousemove on the window, inside the 450ms guard
    canvas.fire('mousedown', { clientX: 800, clientY: 100, button: 0, preventDefault() {} });
    winL.mousemove({ clientX: 800, clientY: 100, preventDefault() {} });
    const it = frame();
    assert.equal(it.firing, false, 'phantom mousedown after tap is ignored');
    assert.equal(it.aimAngle, aimBefore, 'phantom mousemove did not twitch the aim');
    // after the guard window expires, mouse input works normally again
    const later = Date.now() + 500;
    const origNow = Date.now;
    Date.now = () => later;
    try {
      winL.mousemove({ clientX: 800, clientY: 170, preventDefault() {} });
      const it2 = frame();
      assert.ok(Math.abs(it2.aimAngle - Math.atan2(170 - 270, 800 - 480)) < 1e-6,
        'mouse aim works again after the guard');
    } finally { Date.now = origNow; }
  } finally {
    input.detach();
    global.window = realWindow;
  }
});

test('orientation change mid-touch releases everything (no garbage vectors)', () => {
  fresh();
  // capture window listeners the way init() would use them
  const winListeners = {};
  const realWindow = global.window;
  global.window = Object.assign(Object.create(realWindow || null), {
    addEventListener(t, fn) { winListeners[t] = fn; },
    removeEventListener(t) { delete winListeners[t]; }
  });
  const canvas = {
    style: {},
    addEventListener() {}, removeEventListener() {},
    getBoundingClientRect() { return { left: 0, top: 0, width: 960, height: 540 }; }
  };
  try {
    input.init(canvas);
    grabMove(-R, 0);                       // thumb mid-drag, full tilt west
    settle(6);
    assert.equal(input.sticks.move.active, true);
    assert.ok(typeof winListeners.orientationchange === 'function',
      'orientationchange listener registered');
    winListeners.orientationchange();      // phone rotates under the thumb
    frame();                               // HUD flag clears on next update
    assert.equal(input.sticks.move.active, false, 'sticks released');
    assert.deepEqual(input.intent.move, { x: 0, y: 0 }, 'no stale vector');
  } finally {
    input.detach();
    global.window = realWindow;
  }
});
