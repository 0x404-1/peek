/* =========================================================================
 * PEEK-102 (goose) — js/input.js
 * Player input -> frozen Intent, plus UI edge flags and touch stick data.
 *
 * Frozen contract (docs/packets/00-BOARD-AND-INTERFACES.md):
 *   Intent = { move:{x,y}, aimAngle:number, firing:boolean, reload:boolean }
 *   move is normalized (length 1) or {x:0,y:0}.
 *
 * Controls:
 *   - Touch, twin-stick: touch on LEFT half of the canvas = move stick,
 *     touch on RIGHT half = aim stick (floating sticks: base appears where
 *     the thumb lands). Fire while the aim stick is pushed past its
 *     deadzone. Both thumbs work at the same time (separate touch ids).
 *   - Keyboard/mouse: WASD move, mouse aims (needs player position via
 *     update(dt, player)), hold left mouse button to fire.
 *   - R reload (one-shot), P or Esc pause (edge), M mute (edge).
 *   - Scrolling/zoom/context menus are suppressed on the canvas.
 *
 * Recommended wiring for js/main.js (see docs/evidence/PEEK-102/NOTES.md):
 *   PEEK.input.init(canvas);
 *   // every frame, before using the intent:
 *   PEEK.input.update(dt, player);            // player = {x,y} or fighter
 *   var intent = PEEK.input.intent;           // pass to combat
 *   if (PEEK.input.consumePause()) { ... }    // UI edges, read + clear
 *   if (PEEK.input.consumeMute()) { ... }
 *   PEEK.input.endFrame();                    // last line of the frame
 *
 * HUD (js/hud.js) can read PEEK.input.sticks.{move,aim} for twin-stick
 * visuals: { active, ox, oy, x, y, dx, dy, mag, radius, deadzone } and
 * PEEK.input.pointerMode ('touch' | 'mouse' | 'none').
 *
 * `PEEK.input._test.*` exposes the raw handlers (logical coords) so logic
 * tests can drive input without a DOM. Not for gameplay code.
 * ========================================================================= */
(function () {
  'use strict';

  var root = typeof self !== 'undefined' ? self : globalThis;
  var cfg = root.PEEK && root.PEEK.config ? root.PEEK.config : {};
  var W = cfg.W || 960;
  var H = cfg.H || 540;

  var STICK_RADIUS = 56;   // max deflection, logical px
  var DEADZONE = 14;       // below this a stick does nothing (logical px)
  var RELOAD_TTL = 0.25;   // seconds intent.reload stays true without endFrame()

  var MOVE_KEYS = { KeyW: 1, KeyA: 1, KeyS: 1, KeyD: 1 };
  var HANDLED_KEYS = { KeyW: 1, KeyA: 1, KeyS: 1, KeyD: 1, KeyR: 1, KeyP: 1, KeyM: 1, Escape: 1 };

  var s = {
    canvas: null,
    keys: Object.create(null),                     // code -> true
    mouse: { x: W * 0.75, y: H * 0.5, down: false, seen: false },
    touch: { move: null, aim: null },              // {id, ox, oy, x, y}
    player: null,                                  // last known {x,y}
    reloadTtl: 0,                                  // >0 while reload edge live
    pausePressed: false,
    mutePressed: false,
    pointerMode: 'none'
  };

  /* Live Intent object: stable identity, read it fresh every frame. */
  var intent = { move: { x: 0, y: 0 }, aimAngle: 0, firing: false, reload: false };

  /* Twin-stick visuals for the HUD (also stable identities). */
  function newStick() {
    return { active: false, ox: 0, oy: 0, x: 0, y: 0, dx: 0, dy: 0, mag: 0,
             radius: STICK_RADIUS, deadzone: DEADZONE };
  }
  var sticks = { move: newStick(), aim: newStick() };

  function updateStick(stick, t) {
    stick.active = true;
    stick.ox = t.ox; stick.oy = t.oy;
    stick.x = t.x;   stick.y = t.y;
    stick.dx = t.x - t.ox;
    stick.dy = t.y - t.oy;
    stick.mag = Math.sqrt(stick.dx * stick.dx + stick.dy * stick.dy);
  }

  function resetStick(stick) {
    if (!stick.active) return;
    stick.active = false;
    stick.dx = 0; stick.dy = 0; stick.mag = 0;
  }

  /* ---------------- raw handlers (also used by _test hooks) ------------- */

  function onKeyDown(code, repeat) {
    if (MOVE_KEYS[code]) s.keys[code] = true;
    if (repeat) return;
    if (code === 'KeyR') {
      s.reloadTtl = RELOAD_TTL;                    // one-shot, self-expiring
    } else if (code === 'KeyP' || code === 'Escape') {
      s.pausePressed = true;                       // edge flag: consume once
    } else if (code === 'KeyM') {
      s.mutePressed = true;
    }
  }

  function onKeyUp(code) {
    if (MOVE_KEYS[code]) s.keys[code] = false;
  }

  function onMouseMove(x, y) {
    s.mouse.x = x; s.mouse.y = y; s.mouse.seen = true;
  }

  function onMouseDown(x, y, button) {
    if (x !== undefined) onMouseMove(x, y);
    if (button === undefined || button === 0) s.mouse.down = true;
  }

  function onMouseUp(button) {
    if (button === undefined || button === 0) s.mouse.down = false;
  }

  /* touches: [{id, x, y}] in logical coords. Left half -> move stick,
   * right half -> aim stick. Second touch on an occupied half is ignored. */
  function onTouchStart(touches) {
    for (var i = 0; i < touches.length; i++) {
      var t = touches[i];
      var half = t.x < W / 2 ? 'move' : 'aim';
      if (!s.touch[half]) {
        s.touch[half] = { id: t.id, ox: t.x, oy: t.y, x: t.x, y: t.y };
      }
    }
  }

  function onTouchMove(touches) {
    for (var i = 0; i < touches.length; i++) {
      var t = touches[i];
      var stick = s.touch.move && s.touch.move.id === t.id ? s.touch.move
                : s.touch.aim  && s.touch.aim.id  === t.id ? s.touch.aim : null;
      if (stick) { stick.x = t.x; stick.y = t.y; }
    }
  }

  function onTouchEnd(ids) {
    for (var i = 0; i < ids.length; i++) {
      if (s.touch.move && s.touch.move.id === ids[i]) s.touch.move = null;
      if (s.touch.aim  && s.touch.aim.id  === ids[i]) s.touch.aim  = null;
    }
  }

  function releaseAll() {
    var k;
    for (k in s.keys) if (Object.prototype.hasOwnProperty.call(s.keys, k)) s.keys[k] = false;
    s.mouse.down = false;
    s.touch.move = null;
    s.touch.aim = null;
  }

  /* ------------------------------ main API ------------------------------ */

  /* Recompute the Intent. Call once per frame BEFORE reading
   * PEEK.input.intent. `player` ({x,y} in logical units, e.g. the fighter)
   * is needed for mouse aim; setPlayer() can provide it instead. */
  function update(dt, player) {
    var p = player || s.player;
    var mv = s.touch.move;
    var mx = 0, my = 0;

    /* --- movement: touch stick wins, else WASD; normalized per contract */
    if (mv) {
      var mdx = mv.x - mv.ox, mdy = mv.y - mv.oy;
      var mmag = Math.sqrt(mdx * mdx + mdy * mdy);
      if (mmag > DEADZONE) { mx = mdx / mmag; my = mdy / mmag; }
    } else {
      var kx = (s.keys.KeyD ? 1 : 0) - (s.keys.KeyA ? 1 : 0);
      var ky = (s.keys.KeyS ? 1 : 0) - (s.keys.KeyW ? 1 : 0);
      if (kx !== 0 || ky !== 0) {
        var kl = Math.sqrt(kx * kx + ky * ky);
        mx = kx / kl; my = ky / kl;
      }
    }
    intent.move.x = mx;
    intent.move.y = my;

    /* --- aim + fire: aim stick wins, else mouse ----------------------- */
    var av = s.touch.aim;
    var firing = false;
    if (av) {
      updateStick(sticks.aim, av);
      var adx = av.x - av.ox, ady = av.y - av.oy;
      var amag = Math.sqrt(adx * adx + ady * ady);
      if (amag > DEADZONE) {
        intent.aimAngle = Math.atan2(ady, adx);
        firing = true;                               // pushed past deadzone
      }
    } else {
      resetStick(sticks.aim);
      if (s.mouse.seen && p) {
        intent.aimAngle = Math.atan2(s.mouse.y - p.y, s.mouse.x - p.x);
      }
      firing = s.mouse.down;
    }
    intent.firing = firing;

    /* --- reload edge: TTL expiry makes it safe even if main.js never
     *     calls endFrame(); combat ignores reload while already reloading */
    if (s.reloadTtl > 0) {
      s.reloadTtl -= (typeof dt === 'number' ? dt : 0);
      intent.reload = s.reloadTtl > 0;
    } else {
      intent.reload = false;
    }

    /* --- HUD extras ---------------------------------------------------- */
    if (mv) updateStick(sticks.move, mv); else resetStick(sticks.move);
    s.pointerMode = (s.touch.move || s.touch.aim) ? 'touch'
                  : (s.mouse.seen ? 'mouse' : 'none');
    return intent;
  }

  /* Clear one-shot flags at the end of a frame. Optional but recommended
   * (reload/pause/mute then last exactly one frame). */
  function endFrame() {
    s.reloadTtl = 0;
    intent.reload = false;
    s.pausePressed = false;
    s.mutePressed = false;
  }

  function consumePause() {
    var v = s.pausePressed;
    s.pausePressed = false;
    return v;
  }

  function consumeMute() {
    var v = s.mutePressed;
    s.mutePressed = false;
    return v;
  }

  /* clientX/clientY -> logical 960x540 coordinates of the canvas box. */
  function toLogical(clientX, clientY) {
    var c = s.canvas;
    if (!c || typeof c.getBoundingClientRect !== 'function') {
      return { x: clientX, y: clientY };
    }
    var rect = c.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return { x: clientX, y: clientY };
    return {
      x: (clientX - rect.left) * (W / rect.width),
      y: (clientY - rect.top) * (H / rect.height)
    };
  }

  /* ------------------------- DOM wiring (init) -------------------------- */

  function prevent(e) { e.preventDefault(); }

  function domTouchStart(e) {
    e.preventDefault();
    var ts = [];
    for (var i = 0; i < e.changedTouches.length; i++) {
      var t = e.changedTouches[i];
      var l = toLogical(t.clientX, t.clientY);
      ts.push({ id: t.identifier, x: l.x, y: l.y });
    }
    onTouchStart(ts);
  }

  function domTouchMove(e) {
    e.preventDefault();
    var ts = [];
    for (var i = 0; i < e.changedTouches.length; i++) {
      var t = e.changedTouches[i];
      var l = toLogical(t.clientX, t.clientY);
      ts.push({ id: t.identifier, x: l.x, y: l.y });
    }
    onTouchMove(ts);
  }

  function domTouchEnd(e) {
    e.preventDefault();
    var ids = [];
    for (var i = 0; i < e.changedTouches.length; i++) {
      ids.push(e.changedTouches[i].identifier);
    }
    onTouchEnd(ids);
  }

  function domMouseDown(e) {
    var l = toLogical(e.clientX, e.clientY);
    onMouseDown(l.x, l.y, e.button);
  }

  function domMouseUp(e) {
    onMouseUp(e.button);
  }

  function domMouseMove(e) {
    var l = toLogical(e.clientX, e.clientY);
    onMouseMove(l.x, l.y);
  }

  function domKeyDown(e) {
    if (e.code && HANDLED_KEYS[e.code]) {
      e.preventDefault();
      onKeyDown(e.code, e.repeat);
    }
  }

  function domKeyUp(e) {
    if (e.code && HANDLED_KEYS[e.code]) onKeyUp(e.code);
  }

  function onBlurOrHide() { releaseAll(); }

  /* Attach all listeners to the game canvas. Idempotent per canvas. */
  function init(canvas) {
    if (!canvas || typeof canvas.addEventListener !== 'function') return;
    if (s.canvas === canvas) return;
    detach();
    s.canvas = canvas;

    /* scroll/zoom suppression (JS side; CSS owns the rest via PEEK-104) */
    canvas.style.touchAction = 'none';
    canvas.style.userSelect = 'none';
    canvas.style.webkitUserSelect = 'none';

    canvas.addEventListener('touchstart', domTouchStart, { passive: false });
    canvas.addEventListener('touchmove', domTouchMove, { passive: false });
    canvas.addEventListener('touchend', domTouchEnd, { passive: false });
    canvas.addEventListener('touchcancel', domTouchEnd, { passive: false });
    canvas.addEventListener('mousedown', domMouseDown);
    canvas.addEventListener('contextmenu', prevent);
    canvas.addEventListener('dblclick', prevent);
    window.addEventListener('mouseup', domMouseUp);
    window.addEventListener('mousemove', domMouseMove);
    window.addEventListener('keydown', domKeyDown);
    window.addEventListener('keyup', domKeyUp);
    window.addEventListener('blur', onBlurOrHide);
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) releaseAll();
    });
    document.addEventListener('gesturestart', prevent);   // iOS pinch zoom
  }

  function detach() {
    var c = s.canvas;
    if (c && typeof c.removeEventListener === 'function') {
      c.removeEventListener('touchstart', domTouchStart);
      c.removeEventListener('touchmove', domTouchMove);
      c.removeEventListener('touchend', domTouchEnd);
      c.removeEventListener('touchcancel', domTouchEnd);
      c.removeEventListener('mousedown', domMouseDown);
      c.removeEventListener('contextmenu', prevent);
      c.removeEventListener('dblclick', prevent);
    }
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('mouseup', domMouseUp);
      window.removeEventListener('mousemove', domMouseMove);
      window.removeEventListener('keydown', domKeyDown);
      window.removeEventListener('keyup', domKeyUp);
      window.removeEventListener('blur', onBlurOrHide);
    }
    if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      document.removeEventListener('gesturestart', prevent);
    }
    s.canvas = null;
    releaseAll();
    s.pausePressed = false;
    s.mutePressed = false;
    s.reloadTtl = 0;
    intent.reload = false;
    intent.firing = false;
    intent.move.x = 0;
    intent.move.y = 0;
  }

  /* Reset per-round transient state (keys, sticks, edges, aim). */
  function reset() {
    releaseAll();
    s.pausePressed = false;
    s.mutePressed = false;
    s.reloadTtl = 0;
    intent.reload = false;
    intent.firing = false;
    intent.move.x = 0;
    intent.move.y = 0;
    intent.aimAngle = 0;
  }

  /* ------------------------------- export ------------------------------- */

  var api = {
    init: init,
    attach: init,          // alias
    detach: detach,
    reset: reset,
    update: update,
    endFrame: endFrame,
    consumePause: consumePause,
    consumeMute: consumeMute,
    setPlayer: function (p) { s.player = p; },
    intent: intent,
    sticks: sticks,
    /* Raw handlers for logic tests / harnesses (logical coordinates). */
    _test: {
      keyDown: onKeyDown,
      keyUp: onKeyUp,
      mouseMove: onMouseMove,
      mouseDown: onMouseDown,
      mouseUp: onMouseUp,
      touchStart: onTouchStart,
      touchMove: onTouchMove,
      touchEnd: onTouchEnd,
      releaseAll: releaseAll,
      state: s
    }
  };

  Object.defineProperties(api, {
    pausePressed: { get: function () { return s.pausePressed; } },
    mutePressed:  { get: function () { return s.mutePressed; } },
    pointerMode:  { get: function () { return s.pointerMode; } }
  });

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.PEEK = root.PEEK || {};
  root.PEEK.input = api;
})();
