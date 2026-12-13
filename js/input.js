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
 *     the thumb lands). PEEK-152 aim/fire split: the aim angle tracks past
 *     a small deadzone (10px) so the thumb can sweep 360° without firing;
 *     only the OUTER RING (past 70% of the stick radius, 39.2px) fires.
 *     Release — or dropping back inside the ring — stops firing; the last
 *     aim angle holds. Both thumbs work at the same time (separate ids).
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
 * visuals: { active, ox, oy, x, y, dx, dy, mag, radius, deadzone,
 * fireRadius } — the HUD draws the aim stick's fire ring from fireRadius —
 * and PEEK.input.pointerMode ('touch' | 'mouse' | 'none').
 *
 * Gamepad (PEEK-114): poll happens inside update() — left stick move,
 * right stick aim + fire past deadzone, right trigger fire, X/Square
 * reload, Start pause, Back/Select mute. PEEK.input.padConnected is a
 * HUD flag. Touch sticks win over the pad; the pad composes with WASD;
 * with no pad connected nothing changes at all.
 *
 * Touch buttons (PEEK-118): PEEK.input.buttons is a stable array of the
 * three fixed zones (pause / mute / reload) with live `pressed` and
 * one-frame `justPressed` flags — the HUD draws them from this data and * nothing else needs wiring (presses feed consumePause/consumeMute and
 * the reload edge exactly like the P / M / R keys).
 *
 * Mobile shell (PEEK-125): the first canvas touch tap attempts fullscreen
 * (documentElement.requestFullscreen) then a landscape orientation lock —
 * both best-effort and fully guarded (feature-detected, rejections are
 * recorded, never thrown/unhandled: iOS Safari has neither API). The page
 * itself is hardened at document level: touchmove / gesturechange /
 * gestureend / ctrl+wheel (trackpad pinch) are preventDefault-ed during
 * play, so no scroll / zoom / pull-to-refresh can interrupt the duel.
 * Coordinate mapping re-reads the canvas rect on every event, so rotation
 * and fullscreen resizes are handled without any cached state. None of
 * this changes twin-stick, WASD/mouse, gamepad or touch-button behaviour.
 *
 * Letterbox-exact mapping (PEEK-137): toLogical inverts the displayed
 * content box (uniform scale, centered — object-fit: contain), not the
 * raw element box, so touches land on the drawn sticks even when the
 * element is not 16:9; init() pins object-fit:contain to keep display
 * and mapping in lockstep.
 *
 * Facing follow (PEEK-139): with the right stick released and the touch
 * move stick driving, facing eases toward the movement direction (~90ms
 * time constant, shortest arc, bounded angle) so new players never run
 * "backwards". Right stick past threshold / gamepad right stick / real
 * mouse override instantly; keyboard and gamepad movement never steer
 * facing; dt-free update() calls keep the legacy frozen-aim behaviour.
 *
 * Fixed visible twin sticks (PEEK-136): the move base sits bottom-left and
 * the aim/fire base bottom-right (PEEK.input.stickHomes); the HUD draws
 * both whenever PEEK.input.touchCapable is true. A thumb landing on a base
 * drives that stick from it; a thumb landing elsewhere in the half floats
 * from its own start (both are drawn). Knob follows the thumb clamped to
 * the ring, recentres on release. Movement is analog: 8px deadzone, full
 * tilt (56px) = full speed, small tilt walks, direction never snaps, and
 * the reported move eases toward the stick target (PEEK-150: ~22ms up, ~10ms stop) so starts and
 * stops feel light. PEEK-152: a ^1.6 response curve makes small/mid tilt
 * slower and more precise (full tilt still exactly full speed, diagonals
 * never faster), and the aim stick splits aim from fire — aim past 10px,
 * fire only in the outer ring past 39.2px (70%). Phone diagnosis fixes: no more
 * garbage vectors when the orientation changes mid-touch (releaseAll),
 * touchcancel already released sticks, and compatibility mouse events
 * fired after taps no longer twitch aim/fire (450ms guard).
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

  var STICK_RADIUS = 56;   // max deflection, logical px (kept in PEEK-152 —
                           // homes, grab radius and HUD rings stay consistent)
  /* PEEK-136: split deadzones — the move stick gets a small one (a small
   * tilt walks), the aim stick a small one too (fine aiming). */
  var MOVE_DEADZONE = 8;   // move stick deadzone, logical px
  var AIM_DEADZONE = 10;   // aim stick deadzone: the ANGLE tracks past this
  /* PEEK-152 aim/fire split: aiming and firing no longer share a threshold.
   * The right thumb can turn 360° inside the aim zone (10px..39.2px)
   * without firing; only pushing into the OUTER RING (past 70% of the
   * stick radius) fires. Release — or dropping back inside the ring —
   * stops firing; the last aim angle always holds. The HUD draws the ring
   * (sticks.aim.fireRadius) so the boundary is visible on the phone. */
  var FIRE_FRACTION = 0.7; // fire ring starts at 70% of the stick radius
  var FIRE_RADIUS = STICK_RADIUS * FIRE_FRACTION;   // 39.2px
  /* PEEK-152 move curve: the raw tilt (0..1 over the stick radius) is
   * shaped with a ^MOVE_CURVE exponent, then rescaled so the deadzone edge
   * stays 0 and full tilt stays exactly 1 — small/mid tilt is slower and
   * more precise, full tilt is exactly full speed, diagonals never exceed
   * full speed. Top speed and PEEK-150 accel/friction are untouched. */
  var MOVE_CURVE = 1.6;    // exponent on the normalized tilt
  var CURVE_LO = Math.pow(MOVE_DEADZONE / STICK_RADIUS, MOVE_CURVE);
  var CURVE_SPAN = 1 - CURVE_LO;
  /* PEEK-136: fixed visible twin sticks. The bases are always drawn at
   * these homes on touch devices (HUD reads PEEK.input.stickHomes). A touch
   * starting within STICK_GRAB of a home drives that stick from the home
   * origin; a touch landing elsewhere in its half floats from its own
   * start point (still drawn there). The knob follows the thumb, clamped
   * to the ring, and recentres on release. */
  var STICK_HOMES = { move: { x: 136, y: 458 }, aim: { x: 824, y: 458 } };
  var STICK_GRAB = 100;    // grab radius around a home, logical px
  var RELOAD_TTL = 0.25;   // seconds intent.reload stays true without endFrame()

  /* Gamepad (PEEK-114), "standard" mapping:
   *   axes 0/1  left stick  -> move (analog, rescaled past deadzone)
   *   axes 2/3  right stick -> aim + fire past deadzone (like the touch stick)
   *   button 7  right trigger -> fire (aim unchanged)
   *   button 2  X / Square  -> reload (same one-shot edge as R)
   *   button 9  Start       -> pause edge (same consume path as P/Esc)
   *   button 8  Back/Select -> mute edge (same consume path as M)
   * Touch sticks still win over the pad; the pad composes with WASD. */
  var PAD_DEADZONE = 0.22; // stick deadzone (unit circle)
  var PAD_TRIGGER = 0.5;   // right trigger counts as "held" past this

  /* Touch buttons (PEEK-118): fixed logical-coordinate zones for pause / mute
   * / reload so the HUD can draw them (PEEK.input.buttons). They sit just
   * under the HUD status bar (which occupies y 0..58, timer centred at 480):
   * pause + mute top-left, reload top-right. A touch starting inside a zone
   * presses the button and never becomes a move/aim stick; the game effect
   * goes through the same one-shot edge machinery as the P / M / R keys.
   * Mouse clicks ignore them (mouse users have the keyboard). Buttons stay
   * pressed until their touch ends, even if the finger slides off the zone. */
  var BUTTON_ZONES = [
    { id: 'pause',  label: 'II', x: 14,  y: 66, w: 64, h: 48 },
    { id: 'mute',   label: 'M',  x: 86,  y: 66, w: 64, h: 48 },
    { id: 'reload', label: 'R',  x: 882, y: 66, w: 64, h: 48 }
  ];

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
    pointerMode: 'none',
    pad: { connected: false },                        // HUD/status flag
    padPrev: { x: false, start: false, back: false }, // pad button edge detect
    padOverride: null,                                // fake pad for tests/QA
    fsImpl: null,                                     // fake fullscreen (tests)
    orientImpl: null,                                 // fake orientation lock
    moveSm: { x: 0, y: 0 },                           // smoothed move (PEEK-136)
    moveAnalog: false,                                // last source was a stick?
    lastTouchMs: -1e9,                                // post-touch mouse guard
    tcOverride: null                                  // touchCapable override (tests)
  };

  /* Live Intent object: stable identity, read it fresh every frame. */
  var intent = { move: { x: 0, y: 0 }, aimAngle: 0, firing: false, reload: false };

  /* Twin-stick visuals for the HUD (also stable identities). PEEK-152:
   * `fireRadius` marks the outer fire ring (0 = no ring, move stick). */
  function newStick(dz, fireRadius) {
    return { active: false, ox: 0, oy: 0, x: 0, y: 0, dx: 0, dy: 0, mag: 0,
             radius: STICK_RADIUS, deadzone: dz, fireRadius: fireRadius || 0 };
  }
  var sticks = { move: newStick(MOVE_DEADZONE),
                 aim: newStick(AIM_DEADZONE, FIRE_RADIUS) };

  /* Touch button state (PEEK-118): stable-identity array — zone geometry plus
   * live pressed/justPressed flags. The HUD iterates and draws these as-is. */
  var buttons = BUTTON_ZONES.map(function (z) {
    return { id: z.id, label: z.label, x: z.x, y: z.y, w: z.w, h: z.h,
             pressed: false, justPressed: false, touchId: null };
  });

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

  /* ------------------------- gamepad helpers (PEEK-114) ------------------ */

  /* A Gamepad is usable when it exposes the "standard" mapping bits we
   * need: 4 axes (both sticks) and 10 buttons (Start/Back at 8/9). Used
   * for physical pads and for injected test/QA pads alike. */
  function usablePad(p) {
    return !!(p && p.connected !== false &&
              p.axes && p.axes.length >= 4 &&
              p.buttons && p.buttons.length >= 10);
  }

  /* First usable Gamepad, or null. Note: browsers only populate
   * getGamepads() after a pad button press. */
  function detectPad() {
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return null;
    var pads;
    try { pads = navigator.getGamepads(); } catch (e) { return null; }
    if (!pads) return null;
    for (var i = 0; i < pads.length; i++) {
      if (usablePad(pads[i])) return pads[i];
    }
    return null;
  }

  function padValue(b) {          // analog-safe button read
    if (!b) return 0;
    if (typeof b.value === 'number' && isFinite(b.value)) return b.value;
    return b.pressed ? 1 : 0;
  }

  function padDown(b) {           // digital button read (edge inputs)
    return padValue(b) > 0;
  }

  /* Left stick -> move vector, rescaled past the deadzone so analog
   * precision is kept (half tilt = half speed). */
  function padMove(pad) {
    var ax = pad.axes[0], ay = pad.axes[1];
    if (typeof ax !== 'number' || typeof ay !== 'number' ||
        !isFinite(ax) || !isFinite(ay)) return { x: 0, y: 0 };
    var m = Math.sqrt(ax * ax + ay * ay);
    if (m <= PAD_DEADZONE) return { x: 0, y: 0 };
    var k = (m - PAD_DEADZONE) / (1 - PAD_DEADZONE) / m;
    return { x: ax * k, y: ay * k };
  }

  /* Right stick -> aim angle, or null while idle (never clobbers aim). */
  function padAim(pad) {
    var ax = pad.axes[2], ay = pad.axes[3];
    if (typeof ax !== 'number' || typeof ay !== 'number' ||
        !isFinite(ax) || !isFinite(ay)) return null;
    var m = Math.sqrt(ax * ax + ay * ay);
    return m > PAD_DEADZONE ? Math.atan2(ay, ax) : null;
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

  /* touches: [{id, x, y}] in logical coords. A touch starting inside a touch
   * button zone presses that button; otherwise left half -> move stick,
   * right half -> aim stick. Second touch on an occupied half is ignored. */
  function onTouchStart(touches) {
    for (var i = 0; i < touches.length; i++) {
      var t = touches[i];
      var btn = buttonAt(t.x, t.y);
      if (btn) {
        if (!btn.pressed) {              // a held button ignores extra fingers
          btn.pressed = true;
          btn.justPressed = true;        // one-frame edge, endFrame() clears
          btn.touchId = t.id;
          pressButton(btn);
        }
        continue;                        // never spawns a move/aim stick
      }
      var half = t.x < W / 2 ? 'move' : 'aim';
      if (!s.touch[half]) {
        var home = STICK_HOMES[half];
        var hdx = t.x - home.x, hdy = t.y - home.y;
        var onHome = hdx * hdx + hdy * hdy <= STICK_GRAB * STICK_GRAB;
        /* PEEK-136: a thumb landing on (or near) the visible base drives
         * the stick from the base origin; a thumb landing elsewhere in the
         * half floats from its own start point. Both are drawn. */
        s.touch[half] = { id: t.id,
                          ox: onHome ? home.x : t.x,
                          oy: onHome ? home.y : t.y,
                          x: t.x, y: t.y };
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

  /* --- touch buttons (PEEK-118) ----------------------------------------- */

  function buttonAt(x, y) {
    for (var i = 0; i < buttons.length; i++) {
      var b = buttons[i];
      if (x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h) return b;
    }
    return null;
  }

  /* Route a button press into the same one-shot edges as the keyboard. */
  function pressButton(b) {
    if (b.id === 'pause') s.pausePressed = true;
    else if (b.id === 'mute') s.mutePressed = true;
    else if (b.id === 'reload') s.reloadTtl = RELOAD_TTL;
  }

  function onTouchEnd(ids) {
    for (var i = 0; i < ids.length; i++) {
      if (s.touch.move && s.touch.move.id === ids[i]) s.touch.move = null;
      if (s.touch.aim  && s.touch.aim.id  === ids[i]) s.touch.aim  = null;
      for (var j = 0; j < buttons.length; j++) {
        var b = buttons[j];
        if (b.touchId === ids[i]) { b.pressed = false; b.touchId = null; }
      }
    }
  }

  function releaseAll() {
    var k, i, b;
    for (k in s.keys) if (Object.prototype.hasOwnProperty.call(s.keys, k)) s.keys[k] = false;
    s.mouse.down = false;
    s.touch.move = null;
    s.touch.aim = null;
    for (i = 0; i < buttons.length; i++) {       // release held touch buttons
      b = buttons[i];
      b.pressed = false;
      b.touchId = null;
      b.justPressed = false;
    }
    s.padPrev.x = false;      // pad edges release with the page
    s.padPrev.start = false;
    s.padPrev.back = false;
    s.moveSm.x = 0; s.moveSm.y = 0;   // PEEK-136: drop the eased velocity
  }

  /* ------------------------------ main API ------------------------------ */

  /* Recompute the Intent. Call once per frame BEFORE reading
   * PEEK.input.intent. `player` ({x,y} in logical units, e.g. the fighter)
   * is needed for mouse aim; setPlayer() can provide it instead. */
  function update(dt, player) {
    var p = player || s.player;
    var mv = s.touch.move;

    /* pad = injected test/QA pad, else first usable physical pad.
     * Injected pads must pass the same usability check. Everything
     * pad-related below is a no-op when pad is null, so touch / WASD /
     * mouse behaviour is byte-identical without one. */
    var pad = s.padOverride;
    if (pad && !usablePad(pad)) pad = null;
    if (!pad) pad = detectPad();
    s.pad.connected = !!pad;

    var mx = 0, my = 0;
    var analog = false;                    // stick-driven this frame?
    /* --- movement: touch stick wins, else WASD; normalized per contract.
     * PEEK-136: analog rescale past the deadzone — full tilt (>= radius)
     * is full speed, a small tilt walks, direction is preserved exactly
     * (no axis snapping), magnitude clamps at 1. */
    if (mv) {
      var mdx = mv.x - mv.ox, mdy = mv.y - mv.oy;
      var mmag = Math.sqrt(mdx * mdx + mdy * mdy);
      if (mmag > MOVE_DEADZONE) {
        /* PEEK-152 move curve: shape the raw tilt (0..1 over the stick
         * radius) with a ^MOVE_CURVE exponent, rescaled so the deadzone
         * edge stays 0 and full tilt stays exactly 1. Small/mid tilts
         * become slower and more precise; direction is preserved exactly,
         * so a diagonal is never faster than a straight push. */
        var tn = Math.min(1, mmag / STICK_RADIUS);
        var shaped = (Math.pow(tn, MOVE_CURVE) - CURVE_LO) / CURVE_SPAN;
        var gain = shaped / mmag;
        mx = mdx * gain; my = mdy * gain;
      }
      analog = true;
    } else {
      var kx = (s.keys.KeyD ? 1 : 0) - (s.keys.KeyA ? 1 : 0);
      var ky = (s.keys.KeyS ? 1 : 0) - (s.keys.KeyW ? 1 : 0);
      if (kx !== 0 || ky !== 0) {
        var kl = Math.sqrt(kx * kx + ky * ky);
        mx = kx / kl; my = ky / kl;
      }
      /* gamepad left stick composes with WASD (touch stick still wins);
       * re-normalize only if the blend would exceed full speed */
      if (pad) {
        var pv = padMove(pad);
        if (pv.x || pv.y) {
          mx += pv.x; my += pv.y;
          var ml = mx * mx + my * my;
          if (ml > 1) { var inv = 1 / Math.sqrt(ml); mx *= inv; my *= inv; }
          analog = true;
        }
      }
    }

    /* PEEK-136 smooth acceleration, retuned by PEEK-150: ease the reported
     * move toward the raw target with a frame-rate-independent exponential
     * blend — ~22ms speeding up, ~10ms slowing/stopping, so starts still
     * feel light but release/direction-change no longer slide like ice
     * (combat velocity ramps underneath at MOVE_ACCEL/MOVE_FRICTION).
     * Keyboard stays fully digital (press and release snap instantly) and
     * callers that pass no dt get the raw target (back-compat for tests). */
    if (analog) s.moveAnalog = true;
    else if (mx || my) s.moveAnalog = false;   // keyboard drove this frame
    if (typeof dt !== 'number' || !(dt > 0) || !s.moveAnalog) {
      s.moveSm.x = mx; s.moveSm.y = my;
    } else {
      var curMag = Math.hypot(s.moveSm.x, s.moveSm.y);
      var tgtMag = Math.hypot(mx, my);
      var tau = tgtMag >= curMag ? 0.022 : 0.01;
      var ease = 1 - Math.exp(-dt / tau);
      s.moveSm.x += (mx - s.moveSm.x) * ease;
      s.moveSm.y += (my - s.moveSm.y) * ease;
      /* settle exactly once close enough — keeps the reported vector
       * deterministic (tests) and float-dust-free (gameplay) */
      if (Math.abs(mx - s.moveSm.x) < 0.004 &&
          Math.abs(my - s.moveSm.y) < 0.004) {
        s.moveSm.x = mx; s.moveSm.y = my;
      }
    }
    intent.move.x = s.moveSm.x;
    intent.move.y = s.moveSm.y;

    /* --- aim + fire: aim stick wins, else mouse ----------------------- */
    var av = s.touch.aim;
    var firing = false;
    var aimDriven = false;            // an explicit aim source drove aimAngle
    if (av) {
      updateStick(sticks.aim, av);
      var adx = av.x - av.ox, ady = av.y - av.oy;
      var amag = Math.sqrt(adx * adx + ady * ady);
      /* PEEK-152 aim/fire split: the angle tracks past the small aim
       * deadzone (the thumb sweeps 360° without firing); only the outer
       * ring (past FIRE_RADIUS) fires. Dropping back inside the ring or
       * releasing stops firing; the last aim angle holds either way. */
      if (amag > AIM_DEADZONE) {
        intent.aimAngle = Math.atan2(ady, adx);
        aimDriven = true;
      }
      if (amag > FIRE_RADIUS) firing = true;
    } else {
      resetStick(sticks.aim);
      var pAim = pad ? padAim(pad) : null;           // right stick aims + fires
      if (pAim !== null) {
        intent.aimAngle = pAim;
        firing = true;                               // pushed past deadzone
        aimDriven = true;
      } else if (s.mouse.seen && p) {
        intent.aimAngle = Math.atan2(s.mouse.y - p.y, s.mouse.x - p.x);
      }
      firing = pAim !== null ? true : s.mouse.down;
    }
    /* right trigger fires without changing aim */
    if (pad && padValue(pad.buttons[7]) > PAD_TRIGGER) firing = true;
    intent.firing = firing;

    /* PEEK-139: facing follow — with no explicit aim this frame (right
     * stick released, gamepad right stick centred, no real mouse) and the
     * touch move stick actually driving, facing eases toward the movement
     * direction so new players never run "backwards". Any explicit aim
     * overrides instantly (stick past threshold, pad right stick, mouse);
     * keyboard and gamepad movement never steer facing, and callers that
     * pass no dt keep the legacy frozen-aim behaviour (back-compat). */
    if (!aimDriven && mv && !s.mouse.seen &&
        typeof dt === 'number' && dt > 0) {
      var ftx = s.moveSm.x, fty = s.moveSm.y;
      var ftmag = Math.sqrt(ftx * ftx + fty * fty);
      if (ftmag > 0.02) {
        var fTarget = Math.atan2(fty, ftx);
        var fDiff = fTarget - intent.aimAngle;
        /* shortest arc */
        fDiff = ((fDiff + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
        if (Math.abs(fDiff) < 0.004) {
          intent.aimAngle = fTarget;      /* settle exactly (deterministic) */
        } else {
          intent.aimAngle += fDiff * (1 - Math.exp(-dt / 0.09));
        }
        /* keep the angle bounded in [-PI, PI] */
        intent.aimAngle = ((intent.aimAngle + Math.PI) % (2 * Math.PI) +
          2 * Math.PI) % (2 * Math.PI) - Math.PI;
      }
    }

    /* --- gamepad buttons: X reload, Start pause, Back mute. Edges through
     *     the same one-shot machinery as R / P / M (repeat-safe). --- */
    if (pad && pad.buttons) {
      var xd = padDown(pad.buttons[2]);
      if (xd && !s.padPrev.x) s.reloadTtl = RELOAD_TTL;
      s.padPrev.x = xd;
      var sd = padDown(pad.buttons[9]);
      if (sd && !s.padPrev.start) s.pausePressed = true;
      s.padPrev.start = sd;
      var bd = padDown(pad.buttons[8]);
      if (bd && !s.padPrev.back) s.mutePressed = true;
      s.padPrev.back = bd;
    }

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
    for (var i = 0; i < buttons.length; i++) buttons[i].justPressed = false;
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
    /* PEEK-137: invert the DISPLAY geometry, not the element box. When the
     * canvas element is not 16:9 (fullscreen UA styles, vendor wrappers,
     * webview/embed players, transient dvh states), the browser shows the
     * 960x540 bitmap letterboxed (object-fit: contain) inside that box; the
     * old per-axis stretch then drifted the mapped touch off the drawn
     * point — phone retest: left-stick angle wrong (phantom origin past the
     * grab radius, diagonals off by 12.5deg, horizontal full tilt read as
     * 0.58 speed) while the aim stick still swept 360deg. Uniform scale +
     * centered content is the exact inverse of that display model, and is
     * mathematically identical to the old stretch whenever the element
     * already is 16:9. init() pins object-fit:contain on the canvas so the
     * display model and this mapping can never disagree. */
    var scale = Math.min(rect.width / W, rect.height / H);
    return {
      x: (clientX - rect.left - (rect.width - W * scale) / 2) / scale,
      y: (clientY - rect.top - (rect.height - H * scale) / 2) / scale
    };
  }

  /* ---------------- mobile shell hardening (PEEK-125) -------------------
   * Fullscreen on the first touch tap + landscape lock attempt + page-level
   * scroll/zoom/pull-refresh blocking. All best-effort: every API is
   * feature-detected and every rejection is recorded, never thrown. */

  var mob = { tapped: false, fsAttempts: 0, fsGranted: 0,
              orientAttempts: 0, errors: [] };

  function noteErr(kind, err) {
    if (mob.errors.length < 8) {
      mob.errors.push(kind + ':' + (err && err.name ? err.name : 'error'));
    }
  }

  /* Landscape lock. Needs fullscreen on Chrome/Android; silently unavailable
   * on iOS Safari / desktops. Injectable via _test.setOrientImpl for tests. */
  function attemptOrientation() {
    var lock = s.orientImpl;
    if (!lock) {
      var so = (typeof screen !== 'undefined') ? screen.orientation : null;
      if (!so || typeof so.lock !== 'function') return;
      lock = so.lock.bind(so);
    }
    mob.orientAttempts++;
    try {
      var p = lock('landscape');
      if (p && typeof p.catch === 'function') {
        p.catch(function (err) { noteErr('orient', err); });
      }
    } catch (err) { noteErr('orient', err); }
  }

  /* First canvas touch tap -> request fullscreen on the document element
   * (keeps the CSS grid layout inside the fullscreen viewport). Once per
   * session; no re-request if the user later exits fullscreen on purpose.
   * Injectable via _test.setFsImpl for tests (DOM-free fake). */
  function requestFullscreenOnce() {
    if (mob.tapped) return;
    mob.tapped = true;
    var el = (typeof document !== 'undefined' && document.documentElement) || null;
    var req = s.fsImpl;
    if (!req) {
      if (!el || typeof el.requestFullscreen !== 'function') return;
      req = el.requestFullscreen.bind(el);
    }
    mob.fsAttempts++;
    try {
      var opts = el ? { navigationUI: 'hide' } : undefined;
      var p = req.call(el, opts);
      if (p && typeof p.then === 'function') {
        p.then(
          function () { mob.fsGranted++; attemptOrientation(); },
          function (err) { noteErr('fs', err); attemptOrientation(); }
        )['catch'](function () { /* never an unhandled rejection */ });
      } else {
        attemptOrientation();          // sync / undefined return (test fakes)
      }
    } catch (err) {
      noteErr('fs', err);
      attemptOrientation();
    }
  }

  /* Page-level blockers: pull-to-refresh / rubber-band scroll / iOS pinch
   * live on touches OUTSIDE the canvas (the canvas already preventDefaults
   * in its own non-passive handlers). preventDefault of a touchmove never
   * stops other listeners, so sticks/buttons are unaffected. */
  function blockPageTouchMove(e) { e.preventDefault(); }
  function blockPageWheel(e) { if (e.ctrlKey) e.preventDefault(); }

  function installPageBlockers() {
    if (typeof document === 'undefined' ||
        typeof document.addEventListener !== 'function') return;
    document.addEventListener('touchmove', blockPageTouchMove, { passive: false });
    document.addEventListener('gesturechange', prevent);   // iOS pinch zoom
    document.addEventListener('gestureend', prevent);
    document.addEventListener('wheel', blockPageWheel, { passive: false });
  }

  function removePageBlockers() {
    if (typeof document === 'undefined' ||
        typeof document.removeEventListener !== 'function') return;
    document.removeEventListener('touchmove', blockPageTouchMove);
    document.removeEventListener('gesturechange', prevent);
    document.removeEventListener('gestureend', prevent);
    document.removeEventListener('wheel', blockPageWheel);
  }

  /* ------------------------- DOM wiring (init) -------------------------- */

  function prevent(e) { e.preventDefault(); }

  /* PEEK-136: real phone browsers synthesise compatibility mouse events
   * right after a tap (mousedown/mousemove/mouseup/click). Without this
   * guard a tap could twitch the aim or leave firing latched for a frame.
   * The _test handlers bypass it, so logic tests are unaffected. */
  function noteTouch() { s.lastTouchMs = Date.now(); }
  function mouseAfterTouch() { return Date.now() - s.lastTouchMs < 450; }

  function domTouchStart(e) {
    e.preventDefault();
    noteTouch();
    requestFullscreenOnce();       // first tap only (PEEK-125, self-guarded)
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
    noteTouch();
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
    noteTouch();
    var ids = [];
    for (var i = 0; i < e.changedTouches.length; i++) {
      ids.push(e.changedTouches[i].identifier);
    }
    onTouchEnd(ids);
  }

  function domMouseDown(e) {
    if (mouseAfterTouch()) return;    // compat mouse event after a tap
    var l = toLogical(e.clientX, e.clientY);
    onMouseDown(l.x, l.y, e.button);
  }

  function domMouseUp(e) {
    onMouseUp(e.button);
  }

  function domMouseMove(e) {
    if (mouseAfterTouch()) return;    // compat mouse event after a tap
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
    /* PEEK-137: pin the display model to match toLogical(). A canvas whose
     * element box ever stops being 16:9 (fullscreen UA styles, vendor
     * wrappers, embeds) must letterbox its bitmap, not stretch it, or the
     * touch mapping and the drawn sticks drift apart. No-op visually while
     * the element box is 16:9. */
    if (canvas.style) canvas.style.objectFit = 'contain';

    canvas.addEventListener('touchstart', domTouchStart, { passive: false });
    canvas.addEventListener('touchmove', domTouchMove, { passive: false });
    canvas.addEventListener('touchend', domTouchEnd, { passive: false });
    canvas.addEventListener('touchcancel', domTouchEnd, { passive: false });
    canvas.addEventListener('mousedown', domMouseDown);
    canvas.addEventListener('contextmenu', prevent);
    canvas.addEventListener('dblclick', prevent);
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('mouseup', domMouseUp);
      window.addEventListener('mousemove', domMouseMove);
      window.addEventListener('keydown', domKeyDown);
      window.addEventListener('keyup', domKeyUp);
      window.addEventListener('blur', onBlurOrHide);
      /* PEEK-136: rotating the phone mid-touch changes the canvas rect under
       * the thumb (fullscreen + orientation lock makes this routine on first
       * tap) — stale origins produced garbage vectors. Release everything so
       * the player re-grips on the new orientation. */
      window.addEventListener('orientationchange', onBlurOrHide);
    }
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', onVisibilityChange);
      document.addEventListener('gesturestart', prevent);   // iOS pinch zoom
      installPageBlockers();         // page scroll/zoom/pull-refresh (PEEK-125)
    }
  }

  /* Release everything when the tab is hidden (PEEK-102; named for detach) */
  function onVisibilityChange() {
    if (document.hidden) releaseAll();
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
      window.removeEventListener('orientationchange', onBlurOrHide);
    }
    if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      document.removeEventListener('gesturestart', prevent);
      removePageBlockers();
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

  /* Reset per-round transient state (keys, sticks, edges, aim, pad). */
  function reset() {
    releaseAll();
    s.pausePressed = false;
    s.mutePressed = false;
    s.reloadTtl = 0;
    s.pad.connected = false;   // re-evaluated on the next update()
    intent.reload = false;
    intent.firing = false;
    intent.move.x = 0;
    intent.move.y = 0;
    intent.aimAngle = 0;
  }

  /* ------------------------------- export ------------------------------- */

  // Session preference survives menu resets, rematches and device changes.
  var autoFire = false;
  var api = {
    get autoFire() { return autoFire; },
    toggleAutoFire: function () { autoFire = !autoFire; return autoFire; },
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
    stickHomes: STICK_HOMES,   // fixed twin-stick base positions (PEEK-136)
    buttons: buttons,      // touch button zones + pressed/edge flags (PEEK-118)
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
      padFrame: function (pad) { s.padOverride = pad; }, // fake gamepad in
      setTouchCapable: function (v) { s.tcOverride = v; }, // HUD touch flag
      setFsImpl: function (fn) { s.fsImpl = fn; },       // fake fullscreen API
      setOrientImpl: function (fn) { s.orientImpl = fn; },
      mobile: function () { return mob; },               // PEEK-125 counters
      state: s
    }
  };

  Object.defineProperties(api, {
    pausePressed: { get: function () { return s.pausePressed; } },
    mutePressed:  { get: function () { return s.mutePressed; } },
    pointerMode:  { get: function () { return s.pointerMode; } },
    padConnected: { get: function () { return s.pad.connected; } },
    /* PEEK-136: true when the device has touch input — the HUD draws the
     * fixed twin-stick bases whenever this is set. */
    touchCapable: { get: function () {
      if (s.tcOverride !== null) return s.tcOverride;
      if (typeof navigator !== 'undefined' &&
          ((navigator.maxTouchPoints | 0) > 0 ||
           (navigator.msMaxTouchPoints | 0) > 0)) return true;
      return typeof window !== 'undefined' && 'ontouchstart' in window;
    } }
  });

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.PEEK = root.PEEK || {};
  root.PEEK.input = api;
})();
