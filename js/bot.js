(function (P) {
  'use strict';

  // PEEK-103 — Dai: bot AI.
  // Frozen contract (00-BOARD-AND-INTERFACES.md):
  //   createBot(difficulty) -> state
  //   botIntent(state, bot, player, dt) -> Intent {move:{x,y}, aimAngle, firing, reload}
  // The bot only ever targets through arena.lineOfSight. With no arena loaded
  // it falls back to its own wall-segment test so it can never wallhack.

  var DIFFICULTIES = {
    easy:   {reaction: 0.55, aimError: 0.09,  turnRate: 3.2, burst: 0.34, strafeTime: [0.7, 1.1]},
    normal: {reaction: 0.38, aimError: 0.055, turnRate: 4.2, burst: 0.42, strafeTime: [0.55, 0.95]},
    hard:   {reaction: 0.25, aimError: 0.03,  turnRate: 5.5, burst: 0.5,  strafeTime: [0.45, 0.8]}
  };

  var MEMORY_TIME = 2.0;      // s, remembers last seen position this long
  var LOW_HP = 34;            // retreat/reload threshold (one hit from death)
  var LOW_AMMO = 6;           // retreat/reload when ammo at or below this
  var BULLET_SPEED_FALLBACK = 720;
  var LEAD_FACTOR = 0.5;      // partial target lead while engaging

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function len(x, y) { return Math.sqrt(x * x + y * y) || 0; }
  function norm(x, y) {
    var m = len(x, y);
    return m > 1e-9 ? {x: x / m, y: y / m} : {x: 0, y: 0};
  }
  function angleTo(fromX, fromY, toX, toY) { return Math.atan2(toY - fromY, toX - fromX); }
  function wrapAngle(a) {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  }
  // Turn `current` toward `desired` by at most maxStep — no instant 180 aim.
  function turnToward(current, desired, maxStep) {
    var d = wrapAngle(desired - current);
    if (d > maxStep) d = maxStep;
    if (d < -maxStep) d = -maxStep;
    return wrapAngle(current + d);
  }
  function dist(ax, ay, bx, by) { return len(bx - ax, by - ay); }

  function arena() { return P.arena || null; }
  function walls() {
    var a = arena();
    return (a && a.WALLS) || [];
  }
  function config() { return P.config || {}; }
  function magSize() { return config().mag || 30; }
  function radius() { return config().radius || 16; }

  // --- Line of sight: arena's test if present, else wall segments. ---
  function segHitsRect(ax, ay, bx, by, w) {
    // Slab test; touching an edge counts as blocked only strictly inside.
    var dx = bx - ax, dy = by - ay, tmin = 0, tmax = 1;
    if (Math.abs(dx) < 1e-9) {
      if (ax <= w.x || ax >= w.x + w.w) return false;
    } else {
      var t1 = (w.x - ax) / dx, t2 = (w.x + w.w - ax) / dx;
      tmin = Math.max(tmin, Math.min(t1, t2));
      tmax = Math.min(tmax, Math.max(t1, t2));
    }
    if (Math.abs(dy) < 1e-9) {
      if (ay <= w.y || ay >= w.y + w.h) return false;
    } else {
      var t3 = (w.y - ay) / dy, t4 = (w.y + w.h - ay) / dy;
      tmin = Math.max(tmin, Math.min(t3, t4));
      tmax = Math.min(tmax, Math.max(t3, t4));
    }
    return tmax > tmin && tmin < 1 && tmax > 0;
  }
  function hasLoS(ax, ay, bx, by) {
    var a = arena();
    if (a && typeof a.lineOfSight === 'function') {
      try { return !!a.lineOfSight({x: ax, y: ay}, {x: bx, y: by}); } catch (e) { /* fall through */ }
    }
    var ws = walls();
    for (var i = 0; i < ws.length; i++) {
      if (segHitsRect(ax, ay, bx, by, ws[i])) return false;
    }
    return true;
  }

  // --- Geometry helpers against arena.WALLS (read-only). ---
  function pointInWall(x, y, pad) {
    var ws = walls();
    for (var i = 0; i < ws.length; i++) {
      var w = ws[i];
      if (x > w.x - pad && x < w.x + w.w + pad && y > w.y - pad && y < w.y + w.h + pad) return true;
    }
    return false;
  }
  function probeFree(x, y) {
    var c = config(), W = c.W || 960, H = c.H || 540, r = radius();
    if (x < r || y < r || x > W - r || y > H - r) return false;
    return !pointInWall(x, y, r + 2);
  }
  // Rotate a direction until its probe point is inside the arena and clear
  // of walls, preferring the candidate closest to the original direction.
  // (Keeps the bot out of map corners, where 'away from wall' can point
  // straight into the bounds on both axes.)
  function pickFreeDir(bot, dir) {
    var probeDist = radius() + 18;
    var steps = [0, Math.PI / 4, -Math.PI / 4, Math.PI / 2, -Math.PI / 2, 3 * Math.PI / 4, -3 * Math.PI / 4, Math.PI];
    var best = null, bestScore = -Infinity;
    for (var i = 0; i < steps.length; i++) {
      var ca = Math.cos(steps[i]), sa = Math.sin(steps[i]);
      var rx = dir.x * ca - dir.y * sa, ry = dir.x * sa + dir.y * ca;
      if (!probeFree(bot.x + rx * probeDist, bot.y + ry * probeDist)) continue;
      var score = rx * dir.x + ry * dir.y;
      if (score > bestScore) { bestScore = score; best = {x: rx, y: ry}; }
    }
    return best || {x: -dir.x, y: -dir.y};
  }
  // Deflect a desired direction whose probe point would enter a wall.
  function steer(bot, dir) {
    if (!dir.x && !dir.y) return dir;
    var probeDist = radius() + 16;
    var px = bot.x + dir.x * probeDist, py = bot.y + dir.y * probeDist;
    if (probeFree(px, py)) return dir;
    var best = null, bestScore = -Infinity;
    var signs = [1, -1];
    for (var s = 0; s < 2; s++) {
      for (var i = 1; i <= 3; i++) {
        var ang = signs[s] * i * (Math.PI / 6); // up to 90 degrees either way
        var ca = Math.cos(ang), sa = Math.sin(ang);
        var rx = dir.x * ca - dir.y * sa, ry = dir.x * sa + dir.y * ca;
        var qx = bot.x + rx * probeDist, qy = bot.y + ry * probeDist;
        if (!probeFree(qx, qy)) continue;
        var score = rx * dir.x + ry * dir.y;
        if (score > bestScore) { bestScore = score; best = {x: rx, y: ry}; }
      }
    }
    return best || {x: -dir.y, y: dir.x}; // last resort: slide sideways
  }
  function awayFromNearestWall(bot) {
    var ws = walls(), best = null, bestD = Infinity;
    for (var i = 0; i < ws.length; i++) {
      var w = ws[i];
      var cx = clamp(bot.x, w.x, w.x + w.w), cy = clamp(bot.y, w.y, w.y + w.h);
      var d = dist(bot.x, bot.y, cx, cy);
      if (d < bestD) { bestD = d; best = {x: cx, y: cy, w: w}; }
    }
    if (!best) return {x: 0, y: 0};
    var v = norm(bot.x - best.x, bot.y - best.y);
    if (!v.x && !v.y) v = norm(bot.x - (best.w.x + best.w.w / 2), bot.y - (best.w.y + best.w.h / 2));
    return v;
  }

  function patrolPoints(bot) {
    var a = arena();
    if (a && a.WAYPOINTS && a.WAYPOINTS.length) return a.WAYPOINTS;
    var c = config(), W = c.W || 960, H = c.H || 540;
    var pts = [
      {x: 90, y: 90}, {x: W - 90, y: 90}, {x: W - 90, y: H - 90},
      {x: 90, y: H - 90}, {x: W / 2, y: 90}, {x: W / 2, y: H - 90},
      {x: 90, y: H / 2}, {x: W - 90, y: H / 2}
    ].filter(function (p) { return probeFree(p.x, p.y); });
    return pts.length ? pts : [{x: bot.x, y: bot.y}];
  }

  // Pick a cover edge to peek: a wall corner, a hidden spot tucked behind the
  // wall face near it, and an exposed spot just past the corner. Uses only
  // static map geometry — never the player's position (no wallhack).
  function pickPeekSpot(state, bot) {
    var ws = walls();
    if (!ws.length) return null;
    var r = radius(), faceOff = r + 14, tuck = 26, out = 34;
    var best = null, bestScore = Infinity;
    for (var i = 0; i < ws.length; i++) {
      var w = ws[i];
      var corners = [
        {x: w.x, y: w.y, ix: 1, iy: 0, ox: 0, oy: -1},
        {x: w.x + w.w, y: w.y, ix: -1, iy: 0, ox: 0, oy: -1},
        {x: w.x, y: w.y + w.h, ix: 1, iy: 0, ox: 0, oy: 1},
        {x: w.x + w.w, y: w.y + w.h, ix: -1, iy: 0, ox: 0, oy: 1},
        {x: w.x, y: w.y, ix: 0, iy: 1, ox: -1, oy: 0},
        {x: w.x + w.w, y: w.y, ix: 0, iy: 1, ox: 1, oy: 0},
        {x: w.x, y: w.y + w.h, ix: 0, iy: -1, ox: -1, oy: 0},
        {x: w.x + w.w, y: w.y + w.h, ix: 0, iy: -1, ox: 1, oy: 0}
      ];
      for (var j = 0; j < corners.length; j++) {
        var cn = corners[j];
        var inLen = Math.hypot(cn.ix, cn.iy) || 1;
        var ix = cn.ix / inLen, iy = cn.iy / inLen;
        var hidden = {x: cn.x + cn.ox * faceOff + ix * tuck, y: cn.y + cn.oy * faceOff + iy * tuck};
        var exposed = {x: cn.x + cn.ox * faceOff - ix * out, y: cn.y + cn.oy * faceOff - iy * out};
        if (!probeFree(hidden.x, hidden.y) || !probeFree(exposed.x, exposed.y)) continue;
        // Prefer spots reachable from the bot's current side of the wall face.
        var faceSign = (bot.x - cn.x) * cn.ox + (bot.y - cn.y) * cn.oy;
        var score = dist(bot.x, bot.y, hidden.x, hidden.y) + (faceSign < 0 ? 400 : 0);
        if (score < bestScore) {
          bestScore = score;
          best = {hidden: hidden, exposed: exposed, faceAngle: Math.atan2(-iy, -ix), corner: {x: cn.x, y: cn.y}};
        }
      }
    }
    return best;
  }

  function createBot(difficulty, options) {
    var key = String(difficulty || 'normal').toLowerCase();
    if (!DIFFICULTIES[key]) key = 'normal';
    var p = DIFFICULTIES[key];
    return {
      difficulty: key,
      reactionTime: p.reaction,
      aimErrorBase: p.aimError,
      turnRate: p.turnRate,
      rng: (options && typeof options.rng === 'function') ? options.rng : Math.random,
      mode: 'patrol',          // patrol | hunt | peek | engage | retreat
      peekPhase: null,         // approach | pause | out | in
      angle: null,             // smoothed aim, seeded from fighter on first use
      waypointIndex: 0,
      seen: false,             // current-frame line of sight to a live player
      lastSeen: null,          // {x,y} of last visual contact
      memoryTimer: 0,          // counts down from MEMORY_TIME after losing sight
      reactionTimer: 0,        // must elapse after (re)acquisition before firing
      stillTime: 0,            // grows while the bot stands still; shrinks aim error
      aimBias: 0,              // sampled aim offset (rad), scaled by stillness
      engagePhase: 'strafe',   // strafe | fire
      engageTimer: 0,
      strafeDir: 1,
      peekSpot: null,
      peekTimer: 0,
      peekCooldown: 1.2,       // first peek comes soon so it is easy to scout
      retreatTimer: 0,
      retreatHp: LOW_HP + 1,   // HP at last completed retreat; low-HP retreat
                               // re-arms only after taking further damage
      lastX: null, lastY: null,
      stuckTimer: 0,
      unstuckTimer: 0,
      unstuckDir: {x: 0, y: 0},
      prevMove: {x: 0, y: 0},
      time: 0
    };
  }

  function sampleAimBias(state) {
    state.aimBias = (state.rng() * 2 - 1) * state.aimErrorBase;
  }
  function aimErrorScale(state) {
    // Standing still settles the aim: 1.0 -> 0.35 over ~0.8s.
    var t = clamp(state.stillTime / 0.8, 0, 1);
    return 1 - 0.65 * t;
  }
  function startStrafe(state, initial) {
    state.engagePhase = 'strafe';
    var lo = DIFFICULTIES[state.difficulty].strafeTime[0];
    var hi = DIFFICULTIES[state.difficulty].strafeTime[1];
    // On first contact a short strafe: the bot settles and fires its first
    // burst just after the reaction delay instead of dancing away first.
    state.engageTimer = initial ? 0.28 + state.rng() * 0.15 : lo + state.rng() * (hi - lo);
    if (state.rng() < 0.45) state.strafeDir = -state.strafeDir; // sometimes reverse
  }
  function startBurst(state) {
    state.engagePhase = 'fire';
    state.engageTimer = DIFFICULTIES[state.difficulty].burst;
    sampleAimBias(state);
  }
  function startPeek(state, bot) {
    var spot = pickPeekSpot(state, bot);
    if (!spot) return false;
    state.mode = 'peek';
    state.peekPhase = 'approach';
    state.peekSpot = spot;
    state.peekTimer = 3.5; // give up on an unreachable edge instead of grinding
    return true;
  }
  function endPeek(state) {
    state.mode = 'patrol';
    state.peekPhase = null;
    state.peekSpot = null;
    state.peekCooldown = 2.5 + state.rng() * 2.5;
  }

  function botIntent(state, bot, player, dt) {
    if (!state) state = createBot('normal');
    if (!bot) return {move: {x: 0, y: 0}, aimAngle: 0, firing: false, reload: false};
    dt = clamp(typeof dt === 'number' && dt > 0 ? dt : 0, 0, 0.05);
    state.time += dt;
    if (state.angle === null || state.angle === undefined) {
      state.angle = (typeof bot.angle === 'number') ? bot.angle : Math.PI;
    }

    // --- Perception: live target only through line of sight. ---
    var playerAlive = !!player && player.alive !== false && !(player.hp !== undefined && player.hp <= 0);
    var wasSeen = state.seen;
    var seen = false;
    if (playerAlive) seen = hasLoS(bot.x, bot.y, player.x, player.y);
    state.seen = seen;

    if (seen) {
      if (!wasSeen) {
        // New acquisition. A glimpse within the last half-second of memory
        // shortens the delay; a fresh target gets the full reaction time.
        var recent = state.memoryTimer > MEMORY_TIME - 0.5;
        state.reactionTimer = state.reactionTime * (recent ? 0.5 : 1);
        sampleAimBias(state);
        if (state.mode === 'patrol' || state.mode === 'hunt' || state.mode === 'peek') {
          state.mode = 'engage';
          state.peekPhase = null;
          state.peekSpot = null;
          startStrafe(state, true);
        }
      }
      state.lastSeen = {x: player.x, y: player.y};
      state.memoryTimer = MEMORY_TIME;
    } else if (state.memoryTimer > 0) {
      state.memoryTimer = Math.max(0, state.memoryTimer - dt);
      if (state.memoryTimer <= 0) {
        state.lastSeen = null;
        if (state.mode === 'hunt' || state.mode === 'engage') {
          state.mode = 'patrol';
        }
      }
    }
    if (state.reactionTimer > 0) state.reactionTimer = Math.max(0, state.reactionTimer - dt);

    // --- Stillness (aim settles while standing still) and stuck detection. ---
    var moved = (state.lastX === null) ? 0 : dist(bot.x, bot.y, state.lastX, state.lastY);
    var wanted = len(state.prevMove.x, state.prevMove.y);
    if (dt > 0 && moved / dt < 12 && wanted < 0.1) state.stillTime += dt;
    else if (wanted >= 0.1 || moved / dt >= 12) state.stillTime = 0;
    var expectedMove = (config().botSpeed || 200) * dt;
    if (dt > 0 && wanted > 0.3 && moved < expectedMove * 0.25) state.stuckTimer += dt;
    else state.stuckTimer = 0;
    state.lastX = bot.x; state.lastY = bot.y;
    if (state.unstuckTimer > 0) state.unstuckTimer = Math.max(0, state.unstuckTimer - dt);
    if (state.stuckTimer > 0.45 && state.unstuckTimer <= 0) {
      // Grinding on a wall: back off along the wall normal plus a tangent,
      // alternating sides, long enough to clear the corner/face.
      var away = awayFromNearestWall(bot);
      var side = state.rng() < 0.5 ? 1 : -1;
      var wantedDir = norm(away.x * 1.4 - away.y * side, away.y * 1.4 + away.x * side);
      state.unstuckDir = pickFreeDir(bot, wantedDir);
      if (!state.unstuckDir.x && !state.unstuckDir.y) state.unstuckDir = {x: side, y: 0};
      state.unstuckTimer = 0.45;
      state.stuckTimer = 0;
      if (state.mode === 'peek') endPeek(state); // that edge is not reachable now
      state.mode = (state.mode === 'peek') ? 'patrol' : state.mode;
    }

    // --- Mode selection: damage/ammo emergencies outrank engagement. ---
    var ammo = (typeof bot.ammo === 'number') ? bot.ammo : magSize();
    var reloading = bot.reloading === true || (typeof bot.reloading === 'number' && bot.reloading > 0);
    var hp = (typeof bot.hp === 'number') ? bot.hp : 100;
    var needsReload = ammo <= LOW_AMMO;
    if (hp > LOW_HP) state.retreatHp = LOW_HP + 1; // new round / healed: re-arm
    if (typeof state.retreatHp !== 'number') state.retreatHp = LOW_HP + 1;
    // Low HP retreats once to cover, then fights cautiously from there;
    // re-triggering on the same HP would loop forever and stall the round.
    var lowHpRetreat = hp <= LOW_HP && hp < state.retreatHp;
    if (state.mode !== 'retreat' && (lowHpRetreat || needsReload) && (seen || state.memoryTimer > 0)) {
      state.mode = 'retreat';
      state.retreatTimer = 0;
      state.peekPhase = null;
      state.peekSpot = null;
    }

    var move = {x: 0, y: 0};
    var desiredAngle = state.angle;
    var firing = false;
    var reload = false;
    var aimPoint = seen ? {x: player.x, y: player.y} : state.lastSeen;

    if (state.unstuckTimer > 0 && state.mode !== 'engage') {
      move = state.unstuckDir;
      desiredAngle = angleTo(0, 0, move.x, move.y);
      if (aimPoint) desiredAngle = angleTo(bot.x, bot.y, aimPoint.x, aimPoint.y);
    } else if (state.mode === 'retreat') {
      reload = ammo < magSize() && !reloading;
      state.retreatTimer += dt;
      var threat = aimPoint || {x: bot.x, y: bot.y};
      var awayDir = norm(bot.x - threat.x, bot.y - threat.y);
      var a = arena();
      var anchor = (a && a.SPAWNS && a.SPAWNS.bot) ? a.SPAWNS.bot : null;
      var dir = awayDir;
      if (anchor) {
        var home = norm(anchor.x - bot.x, anchor.y - bot.y);
        dir = norm(awayDir.x * 1.6 + home.x, awayDir.y * 1.6 + home.y);
      }
      move = steer(bot, dir);
      if (aimPoint) desiredAngle = angleTo(bot.x, bot.y, aimPoint.x, aimPoint.y);
      // Come back once reloaded, out of sight, and clear of the threat —
      // or after a hard cap so the round never stalls in retreat.
      var recovered = (!needsReload || (ammo >= magSize() && !reloading));
      var safe = !seen && state.memoryTimer <= 0;
      if ((state.retreatTimer > 1 && recovered && safe) || state.retreatTimer > 3.5) {
        state.retreatHp = hp;
        state.mode = 'patrol';
        state.peekCooldown = Math.min(state.peekCooldown, 0.4);
        state.lastSeen = null;
        state.memoryTimer = 0;
      }
    } else if (state.mode === 'engage' && aimPoint) {
      // Engage: strafe, then stop dead and fire a short burst, repeat.
      // Firing only while standing still keeps the bot inside the same
      // recoil rules as the player (spread grows per shot, recovers when idle).
      state.engageTimer -= dt;
      var toT = norm(aimPoint.x - bot.x, aimPoint.y - bot.y);
      if (state.engagePhase === 'strafe') {
        // Strafe perpendicular to the aim line; flip when the timer ends,
        // and if a wall blocks the probe steer() slides us along it.
        var strafe = {x: -toT.y * state.strafeDir, y: toT.x * state.strafeDir};
        move = steer(bot, strafe);
        if (state.engageTimer <= 0 && seen && state.reactionTimer <= 0) startBurst(state);
        else if (state.engageTimer <= 0) state.engageTimer = 0.08;
      } else { // 'fire'
        move = {x: 0, y: 0};
        if (seen && state.reactionTimer <= 0 && ammo > 0 && !reloading) firing = true;
        if (state.engageTimer <= 0) startStrafe(state);
      }
      if (!seen) {
        firing = false;
        if (state.memoryTimer > 0) {
          state.mode = 'hunt';
          state.peekCooldown = Math.min(state.peekCooldown, 0.3);
        } else {
          state.mode = 'patrol';
        }
      }
      // Aim: at the live player (light lead), else the remembered position.
      // No firing without current line of sight — memory only steers the hunt.
      var ax = aimPoint.x, ay = aimPoint.y;
      if (seen && player) {
        var spd = config().bulletSpeed || BULLET_SPEED_FALLBACK;
        var flight = dist(bot.x, bot.y, player.x, player.y) / spd;
        ax += (player.vx || 0) * flight * LEAD_FACTOR;
        ay += (player.vy || 0) * flight * LEAD_FACTOR;
      }
      desiredAngle = angleTo(bot.x, bot.y, ax, ay) + state.aimBias * aimErrorScale(state);
    } else if (state.mode === 'hunt' && state.lastSeen) {
      var hd = norm(state.lastSeen.x - bot.x, state.lastSeen.y - bot.y);
      if (dist(bot.x, bot.y, state.lastSeen.x, state.lastSeen.y) < 26) {
        move = {x: 0, y: 0}; // reached the spot; hold and watch the angle
      } else {
        move = steer(bot, hd);
      }
      desiredAngle = angleTo(bot.x, bot.y, state.lastSeen.x, state.lastSeen.y);
      if (state.memoryTimer <= 0) state.mode = 'patrol';
    } else if (state.mode === 'peek' && state.peekSpot) {
      state.peekTimer -= dt;
      var spot = state.peekSpot;
      var target = null, arriveR = 10, phaseMove = {x: 0, y: 0};
      if (state.peekPhase === 'approach') {
        target = spot.hidden;
        phaseMove = steer(bot, norm(target.x - bot.x, target.y - bot.y));
        desiredAngle = spot.faceAngle;
        if (dist(bot.x, bot.y, target.x, target.y) < arriveR || state.peekTimer <= 0) {
          state.peekPhase = 'pause';
          state.peekTimer = 0.3 + state.rng() * 0.3;
        }
      } else if (state.peekPhase === 'pause') {
        desiredAngle = spot.faceAngle;
        if (state.peekTimer <= 0) { state.peekPhase = 'out'; state.peekTimer = 1.2; }
      } else if (state.peekPhase === 'out') {
        target = spot.exposed;
        phaseMove = steer(bot, norm(target.x - bot.x, target.y - bot.y));
        desiredAngle = angleTo(bot.x, bot.y, spot.corner.x, spot.corner.y);
        if (dist(bot.x, bot.y, target.x, target.y) < arriveR || state.peekTimer <= 0) {
          state.peekPhase = 'in';
          state.peekTimer = 1.2;
        }
      } else { // 'in' — duck back behind cover
        target = spot.hidden;
        phaseMove = steer(bot, norm(target.x - bot.x, target.y - bot.y));
        desiredAngle = spot.faceAngle;
        if (dist(bot.x, bot.y, target.x, target.y) < arriveR || state.peekTimer <= 0) endPeek(state);
      }
      move = phaseMove;
      if (state.mode === 'peek' && state.peekTimer <= 0 && state.peekPhase === 'approach') endPeek(state);
    } else {
      // Patrol: waypoint loop, with a peek at a cover edge every few seconds.
      state.mode = 'patrol';
      state.peekCooldown -= dt;
      if (state.peekCooldown <= 0 && walls().length && startPeek(state, bot)) {
        // fall through peek handling next frame
        move = {x: 0, y: 0};
        desiredAngle = state.angle;
      } else {
        var pts = patrolPoints(bot);
        if (state.waypointIndex >= pts.length) state.waypointIndex = 0;
        var wp = pts[state.waypointIndex];
        if (dist(bot.x, bot.y, wp.x, wp.y) < 26) {
          state.waypointIndex = (state.waypointIndex + 1) % pts.length;
          wp = pts[state.waypointIndex];
        }
        move = steer(bot, norm(wp.x - bot.x, wp.y - bot.y));
        if (move.x || move.y) desiredAngle = angleTo(0, 0, move.x, move.y);
      }
    }

    // Low ammo outside retreat (e.g. just spawned dry): reload in place.
    if (ammo <= 0 && !reloading) reload = true;

    // Rate-limited aim always applies, including memory/hunt aiming.
    state.angle = turnToward(state.angle, desiredAngle, DIFFICULTIES[state.difficulty].turnRate * dt);
    var m = norm(move.x, move.y);
    state.prevMove = m;
    if (firing) move = {x: 0, y: 0}; // belt and braces: bursts are stationary
    if (state.mode === 'engage' && state.engagePhase === 'fire') move = {x: 0, y: 0};
    return {
      move: {x: move.x, y: move.y},
      aimAngle: state.angle,
      firing: !!firing && seen && state.reactionTimer <= 0,
      reload: !!reload
    };
  }

  P.bot = {createBot: createBot, botIntent: botIntent};
})(window.PEEK = window.PEEK || {});
