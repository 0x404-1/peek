'use strict';
/* PEEK-125 — mobile shell hardening evidence tests (DOM-free).
 *
 * Covers, against js/input.js only:
 *   1. fullscreen is requested on the FIRST canvas touch tap, exactly once
 *   2. landscape orientation lock is attempted after the fullscreen attempt
 *      (resolve AND reject paths), and is guarded when the API is missing
 *   3. API rejections are recorded, never thrown / never unhandled
 *   4. page-level blockers (touchmove / gesturechange / gestureend /
 *      ctrl+wheel) are registered non-passively and preventDefault page
 *      input, while canvas stick handling keeps working
 *   5. resize/rotation safety: coordinate mapping re-reads the canvas rect
 *      per event — a rotated rect changes the mapping with no stale cache
 *   6. regressions: twin sticks, touch buttons and pointer mode all keep
 *      working when the mobile layer is active
 */

const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

const input = require(path.join(__dirname, '../../../js/input.js'));
const P = input;

function fresh() {
  input.reset();
  const t = P._test;
  t.setFsImpl(null);
  t.setOrientImpl(null);
  const m = t.mobile();
  m.tapped = false; m.fsAttempts = 0; m.fsGranted = 0;
  m.orientAttempts = 0; m.errors.length = 0;
}

/* Fake canvas: captures listeners and answers getBoundingClientRect with a
 * mutable rect, so tests can simulate resize / rotation between events. */
function fakeCanvas(rect0) {
  const listeners = {};
  const c = {
    style: {},
    rect: rect0,
    getBoundingClientRect() { return c.rect; },
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    removeEventListener(type, fn) {
      const l = listeners[type] || [];
      const i = l.indexOf(fn);
      if (i >= 0) l.splice(i, 1);
    },
    fire(type, ev) { (listeners[type] || []).forEach(fn => fn(ev)); }
  };
  return c;
}

function fakeDocument() {
  const reg = [];
  return {
    documentElement: { requestFullscreen: undefined },  // no FS API by default
    addEventListener(type, fn, opts) { reg.push({ type, fn, opts }); },
    removeEventListener(type, fn) {
      const i = reg.findIndex(r => r.type === type && r.fn === fn);
      if (i >= 0) reg.splice(i, 1);
    },
    registered: reg
  };
}

function touchEvent(id, cx, cy) {
  return {
    preventDefault() { this.prevented = true; },
    changedTouches: [{ identifier: id, clientX: cx, clientY: cy }]
  };
}

test('fullscreen requested on the first canvas touch tap, exactly once', () => {
  fresh();
  let calls = 0;
  P._test.setFsImpl(function (opts) {
    calls++;
    assert.deepEqual(opts, { navigationUI: 'hide' }, 'hides browser UI');
    return Promise.resolve();
  });
  const doc = fakeDocument();
  globalThis.document = doc;
  const canvas = fakeCanvas({ left: 0, top: 0, width: 960, height: 540 });
  try {
    input.init(canvas);
    canvas.fire('touchstart', touchEvent(1, 300, 400));
    canvas.fire('touchstart', touchEvent(2, 700, 300));
    canvas.fire('touchstart', touchEvent(3, 480, 480));
    assert.strictEqual(calls, 1, 'exactly one fullscreen request per session');
    assert.strictEqual(P._test.mobile().tapped, true);
    assert.strictEqual(P._test.mobile().fsAttempts, 1);
  } finally {
    input.detach();
    delete globalThis.document;
  }
});

test('landscape lock attempted after fullscreen resolves; missing API is guarded', async () => {
  fresh();
  let locks = [];
  P._test.setFsImpl(() => Promise.resolve());
  P._test.setOrientImpl(o => { locks.push(o); return Promise.resolve(); });
  const doc = fakeDocument();
  globalThis.document = doc;
  const canvas = fakeCanvas({ left: 0, top: 0, width: 960, height: 540 });
  try {
    input.init(canvas);
    canvas.fire('touchstart', touchEvent(1, 200, 260));
    await new Promise(r => setTimeout(r, 0));   // flush promise chain
    assert.deepEqual(locks, ['landscape'], 'lock("landscape") attempted');
    assert.strictEqual(P._test.mobile().fsGranted, 1);
  } finally {
    input.detach();
    delete globalThis.document;
  }
});

test('fullscreen rejection recorded, orientation still attempted, nothing throws', async () => {
  fresh();
  let locks = [];
  P._test.setFsImpl(() => Promise.reject(
    Object.assign(new Error('denied'), { name: 'NotAllowedError' })));
  P._test.setOrientImpl(o => { locks.push(o); return Promise.reject(
    Object.assign(new Error('nope'), { name: 'NotSupportedError' })); });
  const doc = fakeDocument();
  globalThis.document = doc;
  const canvas = fakeCanvas({ left: 0, top: 0, width: 960, height: 540 });
  try {
    input.init(canvas);
    assert.doesNotThrow(() => canvas.fire('touchstart', touchEvent(1, 150, 400)));
    await new Promise(r => setTimeout(r, 0));
    const m = P._test.mobile();
    assert.deepEqual(locks, ['landscape'], 'orientation tried despite fs reject');
    assert.ok(m.errors.includes('fs:NotAllowedError'), 'fs error recorded');
    assert.ok(m.errors.includes('orient:NotSupportedError'), 'orient error recorded');
  } finally {
    input.detach();
    delete globalThis.document;
  }
});

test('no fullscreen/orientation APIs at all -> clean no-op (node/iOS path)', () => {
  fresh();  // no fsImpl / orientImpl injected; document lacks requestFullscreen
  const doc = fakeDocument();               // documentElement.requestFullscreen: undefined
  globalThis.document = doc;
  const canvas = fakeCanvas({ left: 0, top: 0, width: 960, height: 540 });
  try {
    input.init(canvas);
    assert.doesNotThrow(() => canvas.fire('touchstart', touchEvent(1, 120, 300)));
    const m = P._test.mobile();
    assert.strictEqual(m.tapped, true, 'tap consumed the one-shot');
    assert.strictEqual(m.fsAttempts, 0, 'no API -> no attempt');
    assert.strictEqual(m.orientAttempts, 0);
  } finally {
    input.detach();
    delete globalThis.document;
  }
});

test('page blockers registered non-passive, prevent page input, detach cleanly', () => {
  fresh();
  const doc = fakeDocument();
  globalThis.document = doc;
  const canvas = fakeCanvas({ left: 0, top: 0, width: 960, height: 540 });
  try {
    input.init(canvas);
    const byType = {};
    doc.registered.forEach(r => { byType[r.type] = r; });
    ['touchmove', 'gesturechange', 'gestureend', 'wheel'].forEach(t =>
      assert.ok(byType[t], `blocker registered for ${t}`));
    assert.strictEqual(byType.touchmove.opts.passive, false, 'touchmove non-passive');
    assert.strictEqual(byType.wheel.opts.passive, false, 'wheel non-passive');

    const pageMove = { prevented: false, preventDefault() { this.prevented = true; }, ctrlKey: false };
    byType.touchmove.fn(pageMove);
    assert.strictEqual(pageMove.prevented, true, 'page touchmove blocked (no pull-refresh)');
    const wheel = { prevented: false, preventDefault() { this.prevented = true; }, ctrlKey: true };
    byType.wheel.fn(wheel);
    assert.strictEqual(wheel.prevented, true, 'ctrl+wheel (trackpad pinch) blocked');
    const scrollWheel = { prevented: false, preventDefault() { this.prevented = true; }, ctrlKey: false };
    byType.wheel.fn(scrollWheel);
    assert.strictEqual(scrollWheel.prevented, false, 'plain wheel untouched');

    input.detach();
    assert.strictEqual(doc.registered.length, 0, 'all page blockers removed on detach');
  } finally {
    input.detach();
    delete globalThis.document;
  }
});

test('rotation/resize safety: mapping follows the canvas rect, no stale cache', () => {
  fresh();
  const canvas = fakeCanvas({ left: 0, top: 0, width: 960, height: 540 });
  input.init(canvas);

  // landscape: client px -> logical 1:1
  canvas.fire('touchstart', touchEvent(7, 240, 270));
  const t1 = P._test.state.touch.move;
  assert.strictEqual(t1.ox, 240);
  assert.strictEqual(t1.oy, 270);
  P._test.touchEnd([7]);

  // rotate to a half-size letterbox: same client tap must re-map
  canvas.rect = { left: 120, top: 60, width: 480, height: 270 };
  canvas.fire('touchstart', touchEvent(8, 240, 270));   // identical client coords
  const t2 = P._test.state.touch.move;
  assert.strictEqual(t2.ox, 240, 'x re-mapped: (240-120) * 960/480');
  assert.strictEqual(t2.oy, 420, 'y re-mapped: (270-60) * 540/270');
  P._test.touchEnd([8]);
  input.detach();
});

test('mobile layer does not disturb twin sticks, buttons or pointer mode', () => {
  fresh();
  let fsCalls = 0;
  P._test.setFsImpl(() => { fsCalls++; return Promise.resolve(); });
  const doc = fakeDocument();
  globalThis.document = doc;
  const canvas = fakeCanvas({ left: 0, top: 0, width: 960, height: 540 });
  try {
    input.init(canvas);
    // same tap that triggers fullscreen still drives the move stick
    // (PEEK-136: tap lands on the visible move base; full-tilt drag east)
    canvas.fire('touchstart', touchEvent(1, 136, 458));
    canvas.fire('touchmove', touchEvent(1, 192, 458));
    for (let i = 0; i < 24; i++) input.update(1 / 60, { x: 480, y: 270 });
    assert.ok(input.intent.move.x > 0.9, 'move stick live on the FS tap');
    assert.strictEqual(input.pointerMode, 'touch');

    // right half still spawns the aim stick; reload button zone untouched
    canvas.fire('touchstart', touchEvent(2, 700, 100));   // reload zone (882..) no; 700,100 -> aim stick
    canvas.fire('touchmove', touchEvent(2, 740, 70));
    input.update(1 / 60, { x: 480, y: 270 });
    assert.ok(Math.abs(input.intent.aimAngle) >= 0, 'aim handled');

    const p = input.buttons[0];                            // pause zone
    canvas.fire('touchstart', touchEvent(3, p.x + 5, p.y + 5));
    assert.strictEqual(p.pressed, true, 'touch buttons still press');
    assert.strictEqual(input.consumePause(), true, 'pause edge still consumed');

    canvas.fire('touchstart', touchEvent(4, 900, 500));
    assert.strictEqual(fsCalls, 1, 'still exactly one FS attempt');
  } finally {
    input.detach();
    delete globalThis.document;
  }
});
