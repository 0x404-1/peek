/* PEEK-137 evidence: left-stick angle mapping + canvas/letterbox transform
 * (goose).
 *
 * Run from repo root:  node --test docs/evidence/PEEK-137/geom.test.js
 *
 * Phone retest bug: right thumb aim/fire worked, left thumb dragged but the
 * movement angle did not match the thumb. Diagnosis (probe.html): when the
 * canvas element box is not 16:9, the browser letterboxes the 960x540
 * bitmap inside it (object-fit: contain) while toLogical() stretched the
 * whole element box — the mapped touch drifted off the drawn stick (probe:
 * origin jumped 124px east of the drawn base, diagonals off by 12.5deg,
 * horizontal full tilt read 0.578 speed). Fix: toLogical inverts the
 * uniform-scale + centered display model (exact inverse for every element
 * aspect; identical to the old stretch when the element already is 16:9),
 * and init() pins object-fit:contain so display and mapping can never
 * disagree.
 *
 * These tests drive the REAL DOM handlers (init + captured listeners) with
 * fake element rects, touching the position where the HUD actually DRAWS
 * each point, and assert thumb angle == intent.move angle in landscape,
 * portrait and letterboxed-rect geometries.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');

global.window = global.window || {};
require('../../../js/config.js');
const input = require('../../../js/input.js');
const P = input;
const HOME = P.stickHomes;
const R = 56;
const EPS = 1e-6;

function frame(dt = 1 / 60, player = { x: 480, y: 270 }) {
  return input.update(dt, player);
}
function settle(n = 24) {
  let it;
  for (let i = 0; i < n; i++) it = frame();
  return it;
}

/* where the HUD draws a logical point inside a rect that displays the
 * 960x540 bitmap letterboxed (object-fit: contain) */
function drawnClient(rect, lx, ly) {
  const s = Math.min(rect.width / 960, rect.height / 540);
  return {
    x: rect.left + (rect.width - 960 * s) / 2 + lx * s,
    y: rect.top + (rect.height - 540 * s) / 2 + ly * s
  };
}

/* init() against a fake canvas+window, capturing the DOM listeners */
function domHarness(rect) {
  const realWindow = global.window;
  const winL = {};
  global.window = Object.assign(Object.create(realWindow || null), {
    addEventListener(t, fn) { winL[t] = fn; },
    removeEventListener(t) { delete winL[t]; }
  });
  const canvas = {
    style: {},
    listeners: {},
    addEventListener(type, fn) { this.listeners[type] = fn; },
    removeEventListener(type) { delete this.listeners[type]; },
    getBoundingClientRect() { return rect; },
    fire(type, ev) { this.listeners[type](ev); }
  };
  input.init(canvas);
  return {
    canvas,
    winL,
    done() { input.detach(); global.window = realWindow; }
  };
}

function touchEv(id, x, y) {
  return { preventDefault() {}, changedTouches: [{ identifier: id, clientX: x, clientY: y }] };
}

const DIRS = [0, 45, 90, 135, 180, 225, 270, 315];

/* the core acceptance: touch the DRAWN move base, drag full tilt in all
 * 8 directions, thumb angle must equal intent.move angle at full speed */
function assertEightDirections(h, rect) {
  const c0 = drawnClient(rect, HOME.move.x, HOME.move.y);
  h.canvas.fire('touchstart', touchEv(0, c0.x, c0.y));
  const mvStick = P.sticks.move;
  frame();
  assert.equal(mvStick.active, true, 'drawn base grab activates the stick');
  assert.equal(mvStick.ox, HOME.move.x, 'grabbed stick origin is the home');
  assert.equal(mvStick.oy, HOME.move.y, 'grabbed stick origin is the home');
  for (const deg of DIRS) {
    const a = deg * Math.PI / 180;
    const c = drawnClient(rect, HOME.move.x + R * Math.cos(a), HOME.move.y + R * Math.sin(a));
    h.canvas.fire('touchmove', touchEv(0, c.x, c.y));
    const it = settle();
    const moveA = (Math.atan2(it.move.y, it.move.x) * 180 / Math.PI + 360) % 360;
    const err = Math.abs(((moveA - deg + 540) % 360) - 180);
    assert.ok(err < 1e-4, `drag ${deg}deg: move angle ${moveA.toFixed(2)} (err ${err.toFixed(3)})`);
    assert.ok(Math.abs(Math.hypot(it.move.x, it.move.y) - 1) < 1e-3,
      `drag ${deg}deg is full speed (got |move|=${Math.hypot(it.move.x, it.move.y).toFixed(4)})`);
  }
  h.canvas.fire('touchend', touchEv(0, c0.x, c0.y));
  const it = settle();
  assert.deepEqual(it.move, { x: 0, y: 0 }, 'release recentres');
}

test('wide letterboxed element (fullscreen-style 844x303 box): drawn base maps exactly', () => {
  input.reset();
  const rect = { left: 0, top: 0, width: 844, height: 303 };   // aspect 2.79
  const h = domHarness(rect);
  try {
    assertEightDirections(h, rect);
  } finally { h.done(); }
});

test('16:9 element centered in a landscape viewport: mapping unchanged and exact', () => {
  input.reset();
  const rect = { left: 152.7, top: 0, width: 538.7, height: 303 };  // 16:9
  const h = domHarness(rect);
  try {
    assertEightDirections(h, rect);
  } finally { h.done(); }
});

test('portrait viewport (390x844, 16:9 strip at top): mapping exact', () => {
  input.reset();
  const rect = { left: 0, top: 312.3, width: 390, height: 219.4 };
  const h = domHarness(rect);
  try {
    assertEightDirections(h, rect);
  } finally { h.done(); }
});

test('stretched portrait element (390x844 box, letterboxed content): mapping exact', () => {
  input.reset();
  const rect = { left: 0, top: 0, width: 390, height: 844 };
  const h = domHarness(rect);
  try {
    assertEightDirections(h, rect);
  } finally { h.done(); }
});

test('right thumb turns 360 and fires while the left thumb moves (wide rect)', () => {
  input.reset();
  const rect = { left: 0, top: 0, width: 844, height: 303 };
  const h = domHarness(rect);
  try {
    const mc = drawnClient(rect, HOME.move.x + R * Math.SQRT1_2, HOME.move.y + R * Math.SQRT1_2);
    h.canvas.fire('touchstart', touchEv(0, mc.x, mc.y));
    settle();
    assert.ok(Math.abs(Math.hypot(P.intent.move.x, P.intent.move.y) - 1) < 1e-3,
      'left thumb holds NE at full speed');
    const ac0 = drawnClient(rect, HOME.aim.x, HOME.aim.y);
    h.canvas.fire('touchstart', touchEv(1, ac0.x, ac0.y));
    frame();
    assert.equal(P.sticks.aim.active, true, 'aim stick grabs its drawn base');
    const seen = new Set();
    for (let deg = 0; deg <= 360; deg += 20) {
      const a = deg * Math.PI / 180;
      const c = drawnClient(rect, HOME.aim.x + 40 * Math.cos(a), HOME.aim.y + 40 * Math.sin(a));
      h.canvas.fire('touchmove', touchEv(1, c.x, c.y));
      const it = frame();
      assert.equal(it.firing, true, `firing while moving at ${deg}deg`);
      seen.add(Math.round(((it.aimAngle * 180 / Math.PI) + 360) % 360 / 20) * 20);
    }
    assert.ok(seen.size >= 17, `360deg sweep seen (${seen.size}/18 octant-steps)`);
    h.canvas.fire('touchend', touchEv(0, mc.x, mc.y));
    h.canvas.fire('touchend', touchEv(1, ac0.x, ac0.y));
  } finally { h.done(); }
});

test('mouse aim maps through a wide letterboxed rect too', () => {
  input.reset();
  const rect = { left: 0, top: 0, width: 844, height: 303 };
  const h = domHarness(rect);
  try {
    const later = Date.now() + 500;         // step past the compat-mouse guard
    const origNow = Date.now;
    Date.now = () => later;
    try {
      const c = drawnClient(rect, 600, 200);
      h.winL.mousemove({ clientX: c.x, clientY: c.y, preventDefault() {} });
      const it = frame();
      const want = Math.atan2(200 - 270, 600 - 480);
      assert.ok(Math.abs(it.aimAngle - want) < 1e-6,
        `mouse aim through letterbox rect (got ${it.aimAngle.toFixed(4)}, want ${want.toFixed(4)})`);
    } finally { Date.now = origNow; }
  } finally { h.done(); }
});

test('init pins object-fit contain so display and mapping never disagree', () => {
  input.reset();
  const h = domHarness({ left: 0, top: 0, width: 960, height: 540 });
  try {
    assert.equal(h.canvas.style.touchAction, 'none');
    assert.equal(h.canvas.style.objectFit, 'contain', 'canvas displays letterboxed content');
  } finally { h.done(); }
});

test('zero-size rect still falls back to identity (legacy fakes keep working)', () => {
  input.reset();
  const h = domHarness({ left: 0, top: 0, width: 0, height: 0 });
  try {
    h.canvas.fire('touchstart', touchEv(3, 60, 300));   // floating stick in left half
    frame();
    assert.equal(P.sticks.move.active, true, 'stick still grabs');
    assert.equal(P.sticks.move.ox, 60, 'identity mapping: client x used as-is');
    assert.equal(P.sticks.move.oy, 300, 'identity mapping: client y used as-is');
  } finally { h.done(); }
});

test('legacy 960x540 fake rect: PEEK-136 grab semantics unchanged', () => {
  input.reset();
  const h = domHarness({ left: 0, top: 0, width: 960, height: 540 });
  try {
    h.canvas.fire('touchstart', touchEv(2, HOME.move.x, HOME.move.y));
    frame();
    assert.equal(P.sticks.move.ox, HOME.move.x, 'grab at home');
    assert.equal(P.sticks.move.oy, HOME.move.y, 'grab at home');
    h.canvas.fire('touchmove', touchEv(2, HOME.move.x + 30, HOME.move.y));
    const it = settle();
    /* PEEK-152 replaced the linear rescale with a ^1.6 response curve on
     * the raw tilt (deadzone edge stays 0, full tilt stays 1), so a 30px
     * tilt now reports 0.339 instead of the linear (30-8)/(56-8)=0.458.
     * The grab semantics this test guards (origin at the base, one stick
     * per touch, move normalized) are unchanged. */
    const shaped30 = (Math.pow(30 / 56, 1.6) - Math.pow(8 / 56, 1.6)) / (1 - Math.pow(8 / 56, 1.6));
    assert.ok(Math.abs(Math.hypot(it.move.x, it.move.y) - shaped30) < 1e-3,
      'analog rescale follows the PEEK-152 move curve (30px tilt)');
  } finally { h.done(); }
});

/* --- PEEK-137 debug overlay (hidden by default) ----------------------- */

function ctxStub() {
  const calls = { text: [], ops: 0 };
  const track = (method) => (...args) => { calls.ops++; if (method === 'text') calls.text.push(args[0]); };
  return {
    calls,
    save() {}, restore() {},
    beginPath() {}, stroke() {}, fill() {}, moveTo() {}, lineTo() {}, arc() {},
    fillRect() {}, strokeRect() {},
    set fillStyle(v) {}, set strokeStyle(v) {}, set lineWidth(v) {},
    set font(v) {}, set textAlign(v) {}, set textBaseline(v) {},
    fillText: track('text')
  };
}
function playState() {
  return { phase: 'play', muted: false, score: { player: 0, bot: 0 },
           player: { x: 480, y: 270, alive: true, hp: 100 },
           bot: { x: 700, y: 270, alive: true, hp: 100 },
           timer: 42.5, bothDown: false, difficulty: 'normal',
           countdown: 0, stats: {} };
}

test('debug overlay is hidden by default and shows touch/vector/intent when enabled', () => {
  input.reset();
  const hudNS = global.window.PEEK = global.window.PEEK || {};
  hudNS.input = input;                    // hud.js reads window.PEEK.input
  delete require.cache[require.resolve('../../../js/hud.js')];
  require('../../../js/hud.js');
  const hud = hudNS.hud;
  assert.equal(typeof hud.setTouchDebug, 'function', 'setTouchDebug exported');

  const grabMove = () => {
    input._test.touchStart([{ id: 1, x: HOME.move.x, y: HOME.move.y }]);
    input._test.touchMove([{ id: 1, x: HOME.move.x + R * Math.SQRT1_2, y: HOME.move.y + R * Math.SQRT1_2 }]);
    return settle();
  };

  hud.setTouchDebug(false);
  let ctx = ctxStub();
  hud.draw(ctx, playState());
  assert.ok(!ctx.calls.text.some(t => String(t).includes('mv(')), 'no overlay text while hidden');

  hud.setTouchDebug(true);
  ctx = ctxStub();
  const it = grabMove();
  hud.draw(ctx, playState());
  const texts = ctx.calls.text.map(String).join('\n');
  assert.ok(texts.includes('L t'), 'overlay shows the raw touch coordinates');
  const vr = Math.round(R * Math.SQRT1_2);
  assert.ok(texts.includes('v' + vr + ',' + vr),
    'overlay shows the stick vector (got: ' + texts.split('\n').filter(l => l.startsWith('L')).join(' / ') + ')');
  assert.ok(texts.includes('mv(' + it.move.x.toFixed(2) + ',' + it.move.y.toFixed(2) + ')'),
    'overlay shows the intent move values');
  assert.ok(/aim\(-?\d+\.\d\)/.test(texts), 'overlay shows the intent aim angle');
  hud.setTouchDebug(false);
  input._test.touchEnd([1]);
});
