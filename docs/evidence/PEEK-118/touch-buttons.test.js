/* PEEK-118 evidence: touch buttons (pause / mute / reload) in js/input.js.
 *
 * Run from repo root:  node --test docs/evidence/PEEK-118/touch-buttons.test.js
 * DOM-free: drives PEEK.input through its _test handlers (logical coords).
 *
 * Contract under test:
 *   - PEEK.input.buttons is a stable array of three fixed logical-coordinate
 *     zones (pause / mute / reload) with live `pressed` + one-frame
 *     `justPressed` edge flags — data-only export so the HUD can draw them.
 *   - A touch starting inside a zone presses the button (edge through the
 *     SAME one-shot machinery as P / M / R keys: consumePause / consumeMute /
 *     reloadTtl) and NEVER becomes a move/aim stick.
 *   - Twin-stick touch, WASD/mouse and gamepad behaviour are unchanged.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');

const input = require('../../../js/input.js');
const W = 960, H = 540;

function fresh() {
  input.reset();                      // clears keys/sticks/mouse/buttons/edges
  input._test.padFrame(null);
  input.update(0, { x: 480, y: 270 }); // re-sync, no pad
  input.endFrame();
}

/* Mid-frame intent snapshot helper: edges (reload) live exactly one frame. */
function frame(dt) {
  const it = input.update(dt || 1 / 60, { x: 480, y: 270 });
  const snap = { reload: it.reload, firing: it.firing };
  input.endFrame();
  return snap;
}

function zone(id) {
  return input.buttons.find(b => b.id === id);
}

/* ------------------------------------------------------------------ */
test('buttons contract: 3 fixed logical zones, HUD-drawable data', () => {
  fresh();
  const arr1 = input.buttons;
  assert.ok(Array.isArray(arr1) && arr1.length === 3, 'exactly three buttons');
  assert.deepStrictEqual(arr1.map(b => b.id), ['pause', 'mute', 'reload'],
    'pause/mute/reload present');
  for (const b of input.buttons) {
    for (const k of ['x', 'y', 'w', 'h']) {
      assert.strictEqual(typeof b[k], 'number', `${b.id}.${k} is a number`);
    }
    assert.strictEqual(typeof b.label, 'string', `${b.id}.label is a string`);
    assert.ok(b.label.length > 0, `${b.id}.label is non-empty`);
    // zone fully inside the 960x540 logical playfield
    assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= W && b.y + b.h <= H,
      `${b.id} zone inside playfield`);
    // finger-friendly: at least 44 logical px tall
    assert.ok(b.h >= 44 && b.w >= 44, `${b.id} zone finger-sized`);
    // sit below the HUD status bar (y 0..58, timer centred at x=480)
    assert.ok(b.y >= 60, `${b.id} zone below HUD bar`);
    assert.strictEqual(b.pressed, false, 'starts unpressed');
    assert.strictEqual(b.justPressed, false, 'starts with no edge');
  }
  // zones do not overlap each other
  for (let i = 0; i < input.buttons.length; i++) {
    for (let j = i + 1; j < input.buttons.length; j++) {
      const a = input.buttons[i], c = input.buttons[j];
      const sep = a.x + a.w <= c.x || c.x + c.w <= a.x ||
                  a.y + a.h <= c.y || c.y + c.h <= a.y;
      assert.ok(sep, `${a.id} and ${c.id} zones do not overlap`);
    }
  }
  // stable identity across frames (HUD can hold a reference)
  input.update(1 / 60, { x: 480, y: 270 }); input.endFrame();
  assert.strictEqual(input.buttons, arr1, 'same array object every frame');
});

test('pause button: press edge -> consumePause, no stick spawned', () => {
  fresh();
  const p = zone('pause');
  input._test.touchStart([{ id: 11, x: p.x + 10, y: p.y + 10 }]);
  assert.strictEqual(p.pressed, true, 'pressed while held');
  assert.strictEqual(p.justPressed, true, 'edge on the press frame');
  assert.strictEqual(input.consumePause(), true, 'pause edge delivered');
  assert.strictEqual(input.consumePause(), false, 'edge consumes once');
  // the button touch must not have become a move/aim stick
  assert.strictEqual(input._test.state.touch.move, null, 'no move stick');
  assert.strictEqual(input._test.state.touch.aim, null, 'no aim stick');
  assert.deepStrictEqual(
    { x: input.intent.move.x, y: input.intent.move.y }, { x: 0, y: 0 });
  input._test.touchEnd([11]);
  assert.strictEqual(p.pressed, false, 'released on touch end');
});

test('justPressed is a one-frame edge cleared by endFrame()', () => {
  fresh();
  const p = zone('pause');
  input._test.touchStart([{ id: 12, x: p.x + 5, y: p.y + 5 }]);
  assert.strictEqual(p.justPressed, true);
  input.endFrame();
  assert.strictEqual(p.justPressed, false, 'edge cleared for next frame');
  assert.strictEqual(p.pressed, true, 'still held though');
  input._test.touchEnd([12]);
  input.endFrame();
  assert.strictEqual(p.pressed, false);
});

test('mute button: press edge -> consumeMute', () => {
  fresh();
  const m = zone('mute');
  input._test.touchStart([{ id: 13, x: m.x + m.w / 2, y: m.y + m.h / 2 }]);
  assert.strictEqual(input.consumeMute(), true);
  assert.strictEqual(input.consumeMute(), false);
  input._test.touchEnd([13]);
});

test('reload button: one-shot reload through the shared TTL edge', () => {
  fresh();
  const r = zone('reload');
  input._test.touchStart([{ id: 14, x: r.x + 5, y: r.y + 5 }]);
  assert.strictEqual(frame().reload, true, 'reload edge on press frame');
  assert.strictEqual(frame().reload, false, 'and only on the press frame');
  // can fire again on a fresh press (repeat-safe one-shot)
  input._test.touchEnd([14]);
  input._test.touchStart([{ id: 15, x: r.x + 5, y: r.y + 5 }]);
  assert.strictEqual(frame().reload, true, 'fresh press fires again');
  input._test.touchEnd([15]);
});

test('button zone in the left half never blocks or creates the move stick', () => {
  fresh();
  const p = zone('pause');                      // x 14..78 -> left half
  input._test.touchStart([{ id: 21, x: p.x + 10, y: p.y + 10 }]);
  assert.strictEqual(input._test.state.touch.move, null,
    'button touch is not a stick');
  // a real stick touch below the buttons still works as before —
  // PEEK-136: far enough from the move base to float from its own start
  input._test.touchStart([{ id: 22, x: 60, y: 300 }]);
  assert.ok(input._test.state.touch.move, 'move stick spawns outside zones');
  assert.strictEqual(input._test.state.touch.move.ox, 60,
    'floating origin away from the base');
  input._test.touchMove([{ id: 22, x: 120, y: 300 }]);
  for (let i = 0; i < 24; i++) input.update(1 / 60, { x: 480, y: 270 });
  assert.ok(input.intent.move.x > 0.9, 'stick drives movement');
  input.endFrame();
  input._test.touchEnd([21, 22]);
});

test('twin sticks unchanged: both halves still work around the zones', () => {
  fresh();
  input._test.touchStart([
    { id: 31, x: 136, y: 458 },                 // on the move base
    { id: 32, x: 700, y: 420 }                  // right half, floats (below reload zone)
  ]);
  input._test.touchMove([
    { id: 31, x: 192, y: 458 },                 // push move stick full right
    { id: 32, x: 740, y: 390 }                  // push aim stick up-right
  ]);
  for (let i = 0; i < 24; i++) input.update(1 / 60, { x: 480, y: 270 });
  assert.ok(input.intent.move.x > 0.9, 'move stick live');
  assert.ok(input.intent.firing, 'aim stick past deadzone fires');
  input.endFrame();
  input._test.touchEnd([31, 32]);
});

test('aim-stick spawn near (but outside) the reload zone still works', () => {
  fresh();
  const r = zone('reload');
  input._test.touchStart([{ id: 41, x: r.x - 30, y: r.y + 10 }]); // left of zone
  input._test.touchMove([{ id: 41, x: r.x - 70, y: r.y + 10 }]);
  input.update(1 / 60, { x: 480, y: 270 });
  assert.ok(input._test.state.touch.aim, 'aim stick spawned');
  assert.ok(input.intent.firing, 'and firing');
  input.endFrame();
  input._test.touchEnd([41]);
});

test('held button ignores extra fingers (no double edge)', () => {
  fresh();
  const p = zone('pause');
  input._test.touchStart([{ id: 51, x: p.x + 5, y: p.y + 5 }]);
  assert.strictEqual(input.consumePause(), true);
  input.endFrame();                             // edge from press 1 expires
  input._test.touchStart([{ id: 52, x: p.x + 30, y: p.y + 30 }]); // 2nd finger
  assert.strictEqual(p.touchId, 51, 'original touch keeps ownership');
  assert.strictEqual(p.justPressed, false, 'no second edge');
  assert.strictEqual(input.consumePause(), false, 'no re-trigger');
  input._test.touchEnd([51]);                   // owner lifts
  assert.strictEqual(p.pressed, false, 'released with owner');
  input._test.touchEnd([52]);                   // stray release is harmless
});

test('buttons stay pressed if the finger slides off the zone', () => {
  fresh();
  const r = zone('reload');
  input._test.touchStart([{ id: 61, x: r.x + 5, y: r.y + 5 }]);
  input._test.touchMove([{ id: 61, x: r.x - 100, y: r.y + 5 }]); // slides away
  assert.strictEqual(r.pressed, true, 'slide does not cancel');
  input._test.touchEnd([61]);
  assert.strictEqual(r.pressed, false, 'touch end releases');
});

test('WASD unchanged alongside buttons', () => {
  fresh();
  input._test.keyDown('KeyD');
  input.update(1 / 60, { x: 480, y: 270 });
  assert.strictEqual(input.intent.move.x, 1);
  assert.strictEqual(input.intent.move.y, 0);
  input.endFrame();
  input._test.keyUp('KeyD');
});

test('mouse ignores button zones (mouse users have the keyboard)', () => {
  fresh();
  const p = zone('pause');
  input._test.mouseDown(p.x + 10, p.y + 10, 0);
  assert.strictEqual(input.consumePause(), false, 'no pause from mouse click');
  assert.strictEqual(p.pressed, false, 'button not pressed by mouse');
  input._test.mouseUp(0);
});

test('gamepad unchanged alongside buttons', () => {
  fresh();
  const b = [];
  for (let i = 0; i < 10; i++) b[i] = { pressed: false, value: 0 };
  b[0] = { pressed: true, value: 1 };           // only A held (no effect used)
  input._test.padFrame({ connected: true, axes: [0.8, 0, 0.6, 0.6],
    buttons: b });
  for (let i = 0; i < 24; i++) input.update(1 / 60, { x: 480, y: 270 });
  assert.ok(input.intent.move.x > 0.7, 'pad left stick moves');
  assert.ok(input.intent.firing, 'pad right stick fires');
  assert.strictEqual(input.buttons.every(x => !x.pressed), true,
    'pad does not touch button state');
  input.endFrame();
  input._test.padFrame(null);
});

test('releaseAll / reset clear pressed buttons and touches', () => {
  fresh();
  const p = zone('pause'), r = zone('reload');
  input._test.touchStart([{ id: 71, x: p.x + 5, y: p.y + 5 },
                          { id: 72, x: r.x + 5, y: r.y + 5 }]);
  assert.ok(p.pressed && r.pressed);
  input._test.releaseAll();
  assert.ok(!p.pressed && !r.pressed, 'releaseAll releases buttons');
  assert.ok(!p.touchId && !r.touchId, 'and drops touch ownership');
  // reset path (calls releaseAll internally)
  input._test.touchStart([{ id: 73, x: p.x + 5, y: p.y + 5 }]);
  input.reset();
  assert.strictEqual(p.pressed, false, 'reset releases buttons');
});

test('unknown touch ids and empty events are harmless', () => {
  fresh();
  input._test.touchEnd([999]);
  input._test.touchStart([]);
  input._test.touchMove([]);
  assert.ok(true, 'no throws');
});
