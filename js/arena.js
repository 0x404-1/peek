/* =========================================================================
 * PEEK-102 (goose) — js/arena.js
 * Symmetric duel arenas: walls/crates, two peek corners, a lane that
 * opens only after moving. PEEK-133 adds a second layout selectable on
 * the title screen; the frozen contract keeps working unchanged.
 *
 * Frozen contract (docs/packets/00-BOARD-AND-INTERFACES.md):
 *   WALLS = [{x,y,w,h}...], SPAWNS = {player:{x,y}, bot:{x,y}},
 *   WAYPOINTS = [{x,y}...],
 *   collideCircle(p, r)            -> mutates/clamps p out of walls+bounds
 *   lineOfSight(a, b)              -> boolean (segment vs AABB, walls only)
 *   rayHitWall(a, angle, maxDist)  -> distance to first wall or Infinity
 *
 * PEEK-133 extras: setMap(name) / mapName() / maps() switch the ACTIVE
 * layout. WALLS/SPAWNS/WAYPOINTS are refilled IN PLACE (same array/object
 * identity), so consumers that captured references at load time keep
 * seeing the active map. Default is and stays 'yard' (the PEEK-110 map),
 * so nothing changes unless the player picks the other arena.
 * QA extras: W, H, draw(ctx, opts).
 * Logical space is 960x540 (from PEEK.config when present, else frozen).
 * ========================================================================= */
(function () {
  'use strict';

  var root = typeof self !== 'undefined' ? self : globalThis;
  var cfg = root.PEEK && root.PEEK.config ? root.PEEK.config : {};
  var W = cfg.W || 960;
  var H = cfg.H || 540;

  /* ---- Map A: "yard" (the original PEEK-110 layout, unchanged) ----
   * 180-degree rotationally symmetric about (480, 270), so both spawns
   * are exactly fair. Two walls are attached to the top/bottom edges to
   * form the "peek corners" (top-left, bottom-right). The lane at
   * y ~= 270 between the spawns is NOT a straight sightline: two
   * "shutters" (13/14) block LOS spawn-to-spawn (PEEK-110: rounds
   * started as instant 3.6s shootouts). The lane still opens after
   * moving — step around a shutter (via the ~40px S-gates beside the
   * centre crates) and down-lane sight returns. */
  var MAPS = {
    /* Map A: the original PEEK-110 layout, decluttered by PEEK-147
     * (14 -> 10 walls: mid-field crates and the side peek walls went away;
     * the two lane shutters became wooden DOORS you can wallbang through
     * and break open). Materials: concrete/metal stop bullets, wood leaks
     * half damage, doors take damage and break (see combat.js). */
    yard: {
      WALLS: [
        // peek corners (attached to map edges, concrete)
        { x: 140, y:   0, w: 24,  h: 130, material: 'concrete' },  //  1 top-left corner
        { x: 796, y: 410, w: 24,  h: 130, material: 'concrete' },  //  2 bottom-right corner (mirror of 1)
        // centre crates, one above / one below the open lane (wooden: wallbang)
        { x: 430, y: 150, w: 100, h: 70,  material: 'wood' },      //  3 top-centre crate
        { x: 430, y: 320, w: 100, h: 70,  material: 'wood' },      //  4 bottom-centre crate (mirror of 3)
        // mid-field concrete crates
        { x: 230, y: 110, w: 60,  h: 60,  material: 'concrete' },  //  5
        { x: 670, y: 370, w: 60,  h: 60,  material: 'concrete' },  //  6 (mirror of 5)
        // spawn covers (metal: stops bullets like concrete)
        { x: 60,  y: 150, w: 50,  h: 50,  material: 'metal' },     //  7
        { x: 850, y: 340, w: 50,  h: 50,  material: 'metal' },     //  8 (mirror of 7)
        // lane doors (PEEK-147): the old shutters, now wooden and breakable.
        // Block LOS spawn-to-spawn down y=270; ~40px S-gates against the
        // centre crates still weave; bullets penetrate with half damage and
        // each door breaks after 100 damage, opening the straight lane.
        { x: 350, y: 240, w: 40,  h: 60,  material: 'door', hp: 100, maxHp: 100 },  //  9 left door
        { x: 570, y: 240, w: 40,  h: 60,  material: 'door', hp: 100, maxHp: 100 }   // 10 right door (mirror of 9)
      ],
      SPAWNS: {
        player: { x: 80,  y: 270 },
        bot:    { x: 880, y: 270 }
      },
      /* 13 nav waypoints (contract asks 10-14), rotationally symmetric like
       * everything else, >= 16 logical px clear of every wall and of the map
       * bounds. The lane chain follows the shutter weave ({135,270} over the
       * left shutter, through the pocket, under the right one, to {825,270})
       * and every consecutive pair has clear LOS, so a LOS-edge waypoint
       * graph stays connected spawn-to-spawn. */
      WAYPOINTS: [
        { x: 135, y: 270 }, { x: 825, y: 270 },   // lane stubs at both spawns
        { x: 330, y: 222 }, { x: 480, y: 240 },   // weave: over the left shutter,
        { x: 480, y: 300 }, { x: 630, y: 318 },   // through the pocket, under the right
        { x: 480, y: 270 },                       // pocket centre (self-symmetric)
        { x: 200, y: 140 }, { x: 760, y: 400 },   // behind peek corners
        { x: 760, y: 80 },  { x: 200, y: 460 },   // around the crates
        { x: 480, y: 100 }, { x: 480, y: 440 }    // top / bottom cut-throughs
      ]
    },
    /* Map B: "hall" (PEEK-133), decluttered by PEEK-147 (13 -> 11 walls:
     * two mid crates went away; the two gate pillars became wooden DOORS —
     * break them to open fresh vertical cut-throughs beside the lane
     * block; the two remaining crates are wooden wallbang cover). */
    hall: {
      WALLS: [
        { x: 796, y:   0, w: 24,  h: 130, material: 'concrete' },  //  1 peek corner top-RIGHT
        { x: 140, y: 410, w: 24,  h: 130, material: 'concrete' },  //  2 peek corner bottom-LEFT (mirror)
        { x: 410, y: 235, w: 140, h: 70,  material: 'concrete' },  //  3 central lane block (self-symmetric;
                                             //     rotation maps it onto itself)
        { x: 430, y: 120, w: 60,  h: 70,  material: 'door', hp: 100, maxHp: 100 },  //  4 door above the lane
        { x: 470, y: 350, w: 60,  h: 70,  material: 'door', hp: 100, maxHp: 100 },  //  5 door below (mirror of 4)
        { x: 200, y:  60, w: 24,  h: 90,  material: 'concrete' },  //  6 side peek wall top-left
        { x: 736, y: 390, w: 24,  h: 90,  material: 'concrete' },  //  7 (mirror of 6)
        { x: 240, y: 180, w: 60,  h: 60,  material: 'wood' },      //  8
        { x: 660, y: 300, w: 60,  h: 60,  material: 'wood' },      //  9 (mirror of 8)
        { x:  60, y: 340, w: 50,  h: 50,  material: 'metal' },     // 10 spawn cover (low side)
        { x: 850, y: 150, w: 50,  h: 50,  material: 'metal' }      // 11 (mirror of 10)
      ],
      SPAWNS: {
        player: { x: 80,  y: 270 },
        bot:    { x: 880, y: 270 }
      },
      /* 12 nav waypoints, rotationally symmetric as a set, all >= 16px clear
       * of walls/bounds. The lane chain runs through the OVER gate
       * ({320,240} -> {480,210} -> {640,240}); its mirror runs through the
       * UNDER gate ({320,300} -> {480,330} -> {640,300}), so the bot can
       * route either side of the central block and every consecutive pair
       * has clear LOS. */
      WAYPOINTS: [
        { x: 135, y: 270 }, { x: 825, y: 270 },   // lane stubs at both spawns
        { x: 320, y: 240 }, { x: 640, y: 300 },   // over-gate chain + its mirror
        { x: 480, y: 210 }, { x: 480, y: 330 },   // gate mouths (over / under)
        { x: 640, y: 240 }, { x: 320, y: 300 },   // mirrored chain (under-gate)
        { x: 180, y: 90  }, { x: 780, y: 450 },   // behind the peek corners
        { x: 720, y: 100 }, { x: 240, y: 440 }    // crate cut-throughs
      ]
    }
  };

  /* Active-map state. WALLS/WAYPOINTS/SPAWNS keep a stable identity and are
   * refilled in place by loadMap(), so anything that captured references at
   * load time (bot, tests, harnesses) keeps working across switches. */
  var WALLS = [];
  var WAYPOINTS = [];
  var SPAWNS = {
    player: { x: 80,  y: 270 },
    bot:    { x: 880, y: 270 }
  };
  var activeName = null;

  function loadMap(name) {
    var m = MAPS[name];
    if (!m) return false;
    WALLS.length = 0;
    /* PEEK-147: clone walls per load so door hp damage never leaks into the
     * template or across setMap round-trips (PEEK-133 asserts exact
     * round-trip values). */
    for (var i = 0; i < m.WALLS.length; i++) WALLS.push(Object.assign({}, m.WALLS[i]));
    WAYPOINTS.length = 0;
    for (var j = 0; j < m.WAYPOINTS.length; j++) WAYPOINTS.push(m.WAYPOINTS[j]);
    SPAWNS.player.x = m.SPAWNS.player.x;
    SPAWNS.player.y = m.SPAWNS.player.y;
    SPAWNS.bot.x = m.SPAWNS.bot.x;
    SPAWNS.bot.y = m.SPAWNS.bot.y;
    activeName = name;
    return true;
  }
  loadMap('yard');                       // default: the pre-PEEK-133 map
  function setMap(name) { return loadMap(name) ? name : activeName; }
  function mapName() { return activeName; }
  function maps() { return Object.keys(MAPS); }

  function clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  /* Push circle at p (mutated) out of every wall, then clamp inside the
   * map bounds. Handles centre-inside-wall cases with a bounds-aware
   * escape axis. All wall-to-wall gaps on this map are wider than a
   * fighter diameter, so a circle never overlaps two walls at once and
   * the passes always settle. Returns p for chaining. */
  function collideCircle(p, r) {
    if (!p) return p;
    r = r || 0;
    for (var pass = 0; pass < 3; pass++) {
      for (var i = 0; i < WALLS.length; i++) {
        var w = WALLS[i];
        var cx = clamp(p.x, w.x, w.x + w.w);
        var cy = clamp(p.y, w.y, w.y + w.h);
        var dx = p.x - cx;
        var dy = p.y - cy;
        var d2 = dx * dx + dy * dy;
        if (d2 > r * r) continue;          // clear of this wall
        if (d2 > 1e-8) {                   // overlapping from outside
          var d = Math.sqrt(d2);
          p.x = cx + (dx / d) * r;
          p.y = cy + (dy / d) * r;
        } else {                           // centre inside the rect
          /* Escaping along the shallowest axis can be impossible next to a
           * map edge (pushed out of bounds, clamped back into the wall).
           * Try escape candidates shallowest-first and take the first one
           * that lands inside the playable bounds. */
          var l = p.x - w.x;
          var rt = w.x + w.w - p.x;
          var t = p.y - w.y;
          var b = w.y + w.h - p.y;
          var cands = [
            { pen: l,  x: w.x - r,       y: p.y },
            { pen: rt, x: w.x + w.w + r, y: p.y },
            { pen: t,  x: p.x,           y: w.y - r },
            { pen: b,  x: p.x,           y: w.y + w.h + r }
          ];
          cands.sort(function (a, c) { return a.pen - c.pen; });
          var placed = false;
          for (var ci = 0; ci < cands.length; ci++) {
            var cn = cands[ci];
            if (cn.x >= r - 1e-9 && cn.x <= W - r + 1e-9 &&
                cn.y >= r - 1e-9 && cn.y <= H - r + 1e-9) {
              p.x = cn.x; p.y = cn.y; placed = true; break;
            }
          }
          if (!placed) { p.x = cands[0].x; p.y = cands[0].y; }
        }
      }
    }
    p.x = clamp(p.x, r, W - r);
    p.y = clamp(p.y, r, H - r);
    return p;
  }

  /* Liang-Barsky: does segment (ax,ay)->(bx,by) intersect rect w? */
  function segmentHitsRect(ax, ay, bx, by, w) {
    var dx = bx - ax;
    var dy = by - ay;
    var t0 = 0, t1 = 1, ta, tb, tmp;
    if (Math.abs(dx) < 1e-9) {
      if (ax < w.x || ax > w.x + w.w) return false;
    } else {
      ta = (w.x - ax) / dx;
      tb = (w.x + w.w - ax) / dx;
      if (ta > tb) { tmp = ta; ta = tb; tb = tmp; }
      t0 = Math.max(t0, ta);
      t1 = Math.min(t1, tb);
      if (t0 > t1) return false;
    }
    if (Math.abs(dy) < 1e-9) {
      if (ay < w.y || ay > w.y + w.h) return false;
    } else {
      ta = (w.y - ay) / dy;
      tb = (w.y + w.h - ay) / dy;
      if (ta > tb) { tmp = ta; ta = tb; tb = tmp; }
      t0 = Math.max(t0, ta);
      t1 = Math.min(t1, tb);
      if (t0 > t1) return false;
    }
    return true;
  }

  /* True when nothing blocks the straight line a->b (walls only). */
  function lineOfSight(a, b) {
    if (!a || !b) return false;
    for (var i = 0; i < WALLS.length; i++) {
      if (segmentHitsRect(a.x, a.y, b.x, b.y, WALLS[i])) return false;
    }
    return true;
  }

  /* Entry t of ray (px,py)+t*(dx,dy) into rect, or null when it misses.
   * tmin==0 means the origin is already inside/on the rect. */
  function rayRectSpan(px, py, dx, dy, w) {
    var tmin = 0, tmax = Infinity, t1, t2, tmp;
    if (Math.abs(dx) < 1e-9) {
      if (px < w.x || px > w.x + w.w) return null;
    } else {
      t1 = (w.x - px) / dx;
      t2 = (w.x + w.w - px) / dx;
      if (t1 > t2) { tmp = t1; t1 = t2; t2 = tmp; }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return null;
    }
    if (Math.abs(dy) < 1e-9) {
      if (py < w.y || py > w.y + w.h) return null;
    } else {
      t1 = (w.y - py) / dy;
      t2 = (w.y + w.h - py) / dy;
      if (t1 > t2) { tmp = t1; t1 = t2; t2 = tmp; }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return null;
    }
    return { tmin: tmin, tmax: tmax };
  }

  function rayRectT(px, py, dx, dy, w) {
    var s = rayRectSpan(px, py, dx, dy, w);
    return s === null ? null : s.tmin;
  }

  /* Distance along the ray from a at `angle` to the first wall hit,
   * or Infinity when it flies `maxDist` (default: forever) unobstructed.
   * Returns 0 when the origin is already inside a wall. */
  function rayHitWall(a, angle, maxDist) {
    if (!a) return Infinity;
    var md = (typeof maxDist === 'number' && isFinite(maxDist)) ? maxDist : Infinity;
    var dx = Math.cos(angle);
    var dy = Math.sin(angle);
    var best = Infinity;
    for (var i = 0; i < WALLS.length; i++) {
      var t = rayRectT(a.x, a.y, dx, dy, WALLS[i]);
      if (t !== null && t >= 0 && t < best) best = t;
    }
    return best <= md ? best : Infinity;
  }

  /* ---- PEEK-147 material data --------------------------------------
   * concrete/metal stop bullets; wood crates and wooden doors are
   * penetrable (bullets continue with half damage); doors are breakable
   * and open new angles once destroyed. Sight/movement semantics are
   * untouched: every wall still blocks LOS, rays and collision. */

  function materialOf(w) { return (w && w.material) || 'concrete'; }

  /* Same geometry as rayHitWall, but reports WHICH wall (with material)
   * and the exit distance, so bullets can pass through penetrable slabs
   * and chip breakable doors. Returns {d, exit, wall} or null. */
  function rayWall(a, angle, maxDist) {
    if (!a) return null;
    var md = (typeof maxDist === 'number' && isFinite(maxDist)) ? maxDist : Infinity;
    var dx = Math.cos(angle);
    var dy = Math.sin(angle);
    var best = null;
    for (var i = 0; i < WALLS.length; i++) {
      var span = rayRectSpan(a.x, a.y, dx, dy, WALLS[i]);
      if (span !== null && span.tmin >= 0 && (!best || span.tmin < best.d)) {
        best = { d: span.tmin, exit: span.tmax, wall: WALLS[i] };
      }
    }
    return best && best.d <= md ? best : null;
  }

  /* Breakable doors only: subtract damage; at hp<=0 the door is removed
   * from WALLS in place so sight, movement and bullets all take the new
   * opening immediately. Returns 'broken' | 'hit' | false. */
  function damageWall(wall, dmg) {
    if (!wall || materialOf(wall) !== 'door') return false;
    wall.hp = Math.max(0, (wall.hp || 0) - dmg);
    if (wall.hp > 0) return 'hit';
    var i = WALLS.indexOf(wall);
    if (i >= 0) WALLS.splice(i, 1);
    return 'broken';
  }

  /* Fresh doors for a new round: reload the active map (walls re-cloned). */
  function restoreDoors() { loadMap(activeName); return activeName; }

  /* QA/debug renderer in logical coordinates (caller sets the transform).
   * Fills walls, marks spawns and waypoints. The real game render lives
   * in js/main.js; this just has to be honest for harnesses/QA. */
  function draw(ctx, opts) {
    if (!ctx) return;
    var o = opts || {};
    if (o.floor !== false) {
      ctx.fillStyle = '#11151f';
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = 'rgba(110,130,170,0.10)';
      ctx.lineWidth = 1;
      for (var gx = 60; gx < W; gx += 60) {
        ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, H); ctx.stroke();
      }
      for (var gy = 60; gy < H; gy += 60) {
        ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(W, gy); ctx.stroke();
      }
    }
    var MAT_COLORS = {                    // PEEK-147: honest QA material colors
      concrete: ['#2c3446', '#5d6b8c'],
      metal:    ['#31424f', '#7c93a8'],
      wood:     ['#54401f', '#a07a3a'],
      door:     ['#6b4a1d', '#c99a4b']
    };
    for (var i = 0; i < WALLS.length; i++) {
      var w = WALLS[i];
      var mc = MAT_COLORS[materialOf(w)] || MAT_COLORS.concrete;
      ctx.fillStyle = mc[0];
      ctx.fillRect(w.x, w.y, w.w, w.h);
      ctx.strokeStyle = mc[1];
      ctx.lineWidth = 2;
      ctx.strokeRect(w.x + 1, w.y + 1, w.w - 2, w.h - 2);
      if (materialOf(w) === 'door' && w.maxHp) {   // door hp gauge strip
        ctx.fillStyle = mc[1];
        ctx.fillRect(w.x + 3, w.y + w.h - 5, Math.max(0, (w.w - 6) * (w.hp / w.maxHp)), 3);
      }
    }
    if (o.spawns !== false) {
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#4fc26b';
      ctx.beginPath(); ctx.arc(SPAWNS.player.x, SPAWNS.player.y, 22, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = '#d2694f';
      ctx.beginPath(); ctx.arc(SPAWNS.bot.x, SPAWNS.bot.y, 22, 0, Math.PI * 2); ctx.stroke();
    }
    if (o.waypoints) {
      ctx.fillStyle = 'rgba(130,160,220,0.55)';
      for (var k = 0; k < WAYPOINTS.length; k++) {
        var p = WAYPOINTS[k];
        ctx.fillRect(p.x - 2, p.y - 2, 4, 4);
      }
    }
  }

  var arena = {
    W: W,
    H: H,
    WALLS: WALLS,
    SPAWNS: SPAWNS,
    WAYPOINTS: WAYPOINTS,
    collideCircle: collideCircle,
    lineOfSight: lineOfSight,
    rayHitWall: rayHitWall,
    rayWall: rayWall,
    materialOf: materialOf,
    damageWall: damageWall,
    restoreDoors: restoreDoors,
    draw: draw,
    setMap: setMap,
    mapName: mapName,
    maps: maps
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = arena;
  root.PEEK = root.PEEK || {};
  root.PEEK.arena = arena;
})();
