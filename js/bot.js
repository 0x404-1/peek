(function (P) {
  'use strict';

  // PEEK-103 — Dai: bot AI. PEEK-113 — navigation fix + difficulty tuning.
  // Frozen contract (00-BOARD-AND-INTERFACES.md):
  //   createBot(difficulty) -> state
  //   botIntent(state, bot, player, dt) -> Intent {move:{x,y}, aimAngle, firing, reload}
  // The bot only ever targets through arena.lineOfSight. With no arena loaded
  // it falls back to its own wall-segment test so it can never wallhack.
  //
  // Navigation (PEEK-113): the bot plans on a waypoint/corner graph whose
  // edges are circle-clear segments (arena waypoints + inflated wall
  // corners + spawns), Dijkstra-routes to its current goal, and follows the
  // polyline with lookahead smoothing. Planned segments keep >= radius+3
  // centre clearance from walls, so the fighter never has to grind a wall
  // face: no push-in/push-out vibration. A slide guard (projects out the
  // into-wall component) covers momentary contact during engage strafes,
  // and a 0.4s displacement watchdog forces a repath — patrol/hunt goals
  // switch to a different waypoint — if progress ever stalls.

  var DIFFICULTIES = {
    // PEEK-121 rebalance (playtest: B won Easy 5-2, Normal 5-3, Hard 5-0
    // — bot too weak and difficulty inverted). Targets vs a strong
    // scripted player: Easy ~15% round wins, Normal ~40%, Hard ~60%.
    // All difficulties strengthened; the gaps are widened via reaction,
    // aim error, burst length/duty cycle, lead/settle and peek frequency.
    easy:   {reaction: 0.26, aimError: 0.06,  turnRate: 3.2, burst: 0.36, strafeTime: [0.75, 1.15], lead: 0.05, settleFloor: 0.5,  initialStrafe: 0.1,  peekEvery: [3.0, 4.8]},
    normal: {reaction: 0.1,  aimError: 0.025, turnRate: 4.4, burst: 0.36, strafeTime: [0.6, 0.95],  lead: 0.08, settleFloor: 0.35, initialStrafe: 0.1,  peekEvery: [3.0, 4.6]},
    hard:   {reaction: 0.04, aimError: 0.01,  turnRate: 6.0, burst: 0.38, strafeTime: [0.45, 0.75], lead: 0.08, settleFloor: 0.3,  initialStrafe: 0.06, peekEvery: [2.6, 4.0]},
    // PEEK-131 Expert (above Hard, for skilled CS-style players): faster
    // reaction, tighter aim, longer last-seen memory for hunts, fake
    // peeks and wider strafe variation (all expert-gated below so
    // Easy/Normal/Hard behave exactly as in PEEK-121). Target vs the
    // strong scripted player: ~65–75% round wins.
    expert: {reaction: 0.01, aimError: 0.004, turnRate: 7.5, burst: 0.34, strafeTime: [0.35, 0.8], lead: 0.1, settleFloor: 0.25, initialStrafe: 0.04, peekEvery: [1.7, 3.0], memory: 3.0, fakePeekChance: 0.35}
  };

  // PEEK-148 — bot personalities. A personality bends *style* on top of
  // the difficulty profile; the profile alone still sets the skill ladder
  // (reaction, aim error, turn rate, memory), so Easy < Normal < Hard <
  // Expert stays ordered for every personality. The pick is drawn once
  // per match and held across that match's rounds (setPersonality /
  // newMatch are the controls). The chosen name is exposed as data:
  // state.personalityName, and bot.personality on the fighter — the HUD
  // receives the fighter as state.bot, so it can print the name.
  var PERSONALITIES = {
    rusher:  {name: 'RUSHER',  desc: 'Fast close: pushes inside 165 units',
              strafe: 0.7,  burst: 0.95, peek: 1.6,  closeIn: 165},
    camper:  {name: 'CAMPER',  desc: 'Holds an angle from cover',
              strafe: 1.35, burst: 1.3,  peek: 1.5,  holdStill: true, holdAngle: true},
    peeker:  {name: 'PEEKER',  desc: 'Wide, narrow and fake peeks',
              strafe: 1.0,  burst: 1.0,  peek: 0.65, peekPlay: true},
    sprayer: {name: 'SPRAYER', desc: 'Long sprays, weak trigger discipline',
              strafe: 0.75, burst: 1.9,  peek: 1.1,  aimError: 1.3}
  };
  var PERSONALITY_IDS = ['rusher', 'camper', 'peeker', 'sprayer'];
  var activePersonality = null;   // per-match pick, held across rounds

  function personalityIdOf(v) {
    var k = typeof v === 'string' ? v.toLowerCase() : '';
    return PERSONALITIES[k] ? k : null;
  }
  function pickPersonality(rngFn) {
    var r = (typeof rngFn === 'function' ? rngFn : Math.random)();
    if (!(r >= 0 && r < 1)) r = 0;
    return PERSONALITY_IDS[Math.floor(r * PERSONALITY_IDS.length)];
  }
  function styleOf(state) { return (state && state.personalityConf) || {}; }
  // Camper camping rule: hold the angle while the fight is open, but hunt
  // the finishing blow once the player is one hit from death — otherwise a
  // camper can sit on a corner while a badly hurt player walks away.
  function holdsAngle(state) {
    if (!styleOf(state).holdAngle) return false;
    return state.playerHp === undefined || state.playerHp > LOW_HP + 6;
  }
  // Expert always plays the full peek repertoire (PEEK-131/132); a PEEKER
  // personality gets the same repertoire at any difficulty.
  function peekPlayOf(state) { return !!(state.peekPlay || state.difficulty === 'expert'); }

  var MEMORY_TIME = 2.0;      // s, remembers last seen position this long
  var LOW_HP = 34;            // retreat/reload threshold (one hit from death)
  var LOW_AMMO = 6;           // retreat/reload when ammo at or below this
  var BULLET_SPEED_FALLBACK = 720;
  var LEAD_FACTOR = 0.5;      // partial target lead while engaging
  var STUCK_WINDOW = 0.4;     // s of <18% expected progress => repath
  var STUCK_MIN_PROGRESS = 0.18;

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

  // PEEK-142 weapon awareness. The bot fights with whatever weapon the
  // fighter was given (bot.weapon, combat profiles in config).
  // Tactics per weapon; rifle entries are empty so rifle behaviour —
  // and therefore the whole difficulty ladder — is unchanged.
  var WEAPON_TACTICS = {
    pistol:   {burstScale: 0.55},                                        // tap pairs
    rifle:    {},
    smg:      {burstScale: 0.85, preferRange: 210, fireRange: 330, closeIn: true},
    shotgun:  {burstTime: 0.12, preferRange: 135, fireRange: 210, closeIn: true}, // one blast, then reposition
    sniper:   {burstTime: 0.06, preferRange: 360, keepDistance: true},   // single tap per burst
    bazooka:  {burstTime: 0.12, preferRange: 340, keepDistance: true, minRange: 195, wallMargin: 100, lead: 0.45}
  };
  function weaponIdOf(bot) {
    var ws = config().weapons;
    return (bot && typeof bot.weapon === 'string' && ws && ws[bot.weapon]) ? bot.weapon : 'rifle';
  }
  function weaponMagOf(bot) {
    var ws = config().weapons;
    var w = ws && ws[weaponIdOf(bot)];
    return (w && w.mag) || magSize();
  }
  function lowAmmoFor(bot) {
    var mag = weaponMagOf(bot);
    return mag >= 30 ? LOW_AMMO : Math.max(1, Math.floor(mag * 0.34));
  }
  function tacticsOf(state) { return WEAPON_TACTICS[state.weaponId || 'rifle'] || {}; }
  // Range/wall firing gates. Bazooka: never fire point-blank, and never
  // rocket a target backed by a wall within splash margin behind them
  // (the blast would come back on the bot). LOS is still required by
  // the caller — this only ever removes shots.
  function weaponFireOk(state, bot, player) {
    var t = tacticsOf(state);
    if (!t.fireRange && !t.minRange) return true;
    var d = dist(bot.x, bot.y, player.x, player.y);
    if (t.fireRange && d > t.fireRange) return false;
    if (t.minRange && d < t.minRange) return false;
    if (t.minRange) {
      var dir = norm(player.x - bot.x, player.y - bot.y);
      var bx = player.x + dir.x * t.wallMargin, by = player.y + dir.y * t.wallMargin;
      var ws = walls();
      for (var i = 0; i < ws.length; i++) {
        if (segHitsRect(player.x, player.y, bx, by, ws[i])) return false;
      }
    }
    return true;
  }
  function radius() { return config().radius || 16; }
  function bounds() {
    var c = config();
    return {W: c.W || 960, H: c.H || 540};
  }

  // --- Line of sight: arena's test if present, else wall segments. ---
  function segHitsRect(ax, ay, bx, by, w) {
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

  // --- Circle-clear geometry for navigation (centre must stay `pad` from
  // every wall rect and `radius` inside the bounds). ---
  function pointInWall(x, y, pad) {
    var ws = walls();
    for (var i = 0; i < ws.length; i++) {
      var w = ws[i];
      if (x > w.x - pad && x < w.x + w.w + pad && y > w.y - pad && y < w.y + w.h + pad) return true;
    }
    return false;
  }
  function navPointFree(x, y, pad) {
    var b = bounds(), r = radius();
    if (x < r || y < r || x > b.W - r || y > b.H - r) return false;
    return !pointInWall(x, y, pad);
  }
  function segClear(ax, ay, bx, by, pad) {
    if (!navPointFree(bx, by, pad)) return false;
    var ws = walls();
    for (var i = 0; i < ws.length; i++) {
      var w = ws[i];
      var ew = {x: w.x - pad, y: w.y - pad, w: w.w + pad * 2, h: w.h + pad * 2};
      if (segHitsRect(ax, ay, bx, by, ew)) return false;
    }
    return true;
  }
  function closestPointOnWall(bot, w) {
    return {x: clamp(bot.x, w.x, w.x + w.w), y: clamp(bot.y, w.y, w.y + w.h)};
  }
  function nearestWallInfo(bot) {
    var ws = walls(), best = null, bestD = Infinity;
    for (var i = 0; i < ws.length; i++) {
      var cp = closestPointOnWall(bot, ws[i]);
      var d = dist(bot.x, bot.y, cp.x, cp.y);
      if (d < bestD) { bestD = d; best = {cp: cp, w: ws[i], d: d}; }
    }
    return best;
  }
  // Slide guard: if the next step would enter a wall (or leave the bounds),
  // remove the into-wall/out-of-bounds component instead of pushing in and
  // letting collision push back — that projection is what killed the
  // push-in/push-out vibration. Returns a normalized direction (possibly
  // zero when fully blocked head-on).
  function slideGuard(bot, dir) {
    if (!dir.x && !dir.y) return {x: 0, y: 0};
    var r = radius(), b = bounds();
    var d = {x: dir.x, y: dir.y};
    var probe = {x: bot.x + d.x * (r + 2), y: bot.y + d.y * (r + 2)};
    if (probe.x < r + 1 && d.x < 0) d.x = 0;
    if (probe.x > b.W - r - 1 && d.x > 0) d.x = 0;
    if (probe.y < r + 1 && d.y < 0) d.y = 0;
    if (probe.y > b.H - r - 1 && d.y > 0) d.y = 0;
    if (pointInWall(probe.x, probe.y, r + 1)) {
      var info = nearestWallInfo(bot);
      if (info) {
        var n = norm(bot.x - info.cp.x, bot.y - info.cp.y);
        if (!n.x && !n.y && info.w) {
          n = norm(bot.x - (info.w.x + info.w.w / 2), bot.y - (info.w.y + info.w.h / 2));
        }
        var comp = d.x * n.x + d.y * n.y;
        if (comp < 0) { d.x -= n.x * comp; d.y -= n.y * comp; }
      }
    }
    return norm(d.x, d.y);
  }
  function pickFreeDir(bot, dir) {
    var probeDist = radius() + 18;
    var steps = [0, Math.PI / 4, -Math.PI / 4, Math.PI / 2, -Math.PI / 2, 3 * Math.PI / 4, -3 * Math.PI / 4, Math.PI];
    var best = null, bestScore = -Infinity;
    for (var i = 0; i < steps.length; i++) {
      var ca = Math.cos(steps[i]), sa = Math.sin(steps[i]);
      var rx = dir.x * ca - dir.y * sa, ry = dir.x * sa + dir.y * ca;
      if (!navPointFree(bot.x + rx * probeDist, bot.y + ry * probeDist, radius() + 2)) continue;
      var score = rx * dir.x + ry * dir.y;
      if (score > bestScore) { bestScore = score; best = {x: rx, y: ry}; }
    }
    return best || {x: -dir.x, y: -dir.y};
  }
  function awayFromNearestWall(bot) {
    var info = nearestWallInfo(bot);
    if (!info) return {x: 0, y: 0};
    var v = norm(bot.x - info.cp.x, bot.y - info.cp.y);
    if (!v.x && !v.y) v = norm(bot.x - (info.w.x + info.w.w / 2), bot.y - (info.w.y + info.w.h / 2));
    return v;
  }

  function patrolPoints(bot) {
    var a = arena();
    if (a && a.WAYPOINTS && a.WAYPOINTS.length) return a.WAYPOINTS;
    var b = bounds();
    var pts = [
      {x: 90, y: 90}, {x: b.W - 90, y: 90}, {x: b.W - 90, y: b.H - 90},
      {x: 90, y: b.H - 90}, {x: b.W / 2, y: 90}, {x: b.W / 2, y: b.H - 90},
      {x: 90, y: b.H / 2}, {x: b.W - 90, y: b.H / 2}
    ].filter(function (p) { return navPointFree(p.x, p.y, radius() + 2); });
    return pts.length ? pts : [{x: bot.x, y: bot.y}];
  }

  // --- Navigation graph: arena waypoints + spawns + corner nodes offset
  // diagonally past every wall corner. Edges are circle-clear segments
  // (centre keeps radius+3 from walls). Built once per static layout. ---
  function buildGraph(state) {
    var key = walls().map(function (w) { return w.x + ',' + w.y + ',' + w.w + ',' + w.h; }).join(';') +
      '|' + patrolPoints({x: 0, y: 0}).map(function (p) { return p.x + ',' + p.y; }).join(';');
    if (state.graph && state.graphKey === key) return state.graph;
    var r = radius(), pad = r + 3;
    var nodes = [];
    var seenPt = {};
    function addNode(x, y) {
      var k = Math.round(x) + ',' + Math.round(y);
      if (seenPt[k]) return;
      if (!navPointFree(x, y, r + 2)) return;
      seenPt[k] = 1;
      nodes.push({x: x, y: y});
    }
    var pts = patrolPoints({x: 0, y: 0});
    for (var i = 0; i < pts.length; i++) addNode(pts[i].x, pts[i].y);
    var a = arena();
    if (a && a.SPAWNS) {
      if (a.SPAWNS.bot) addNode(a.SPAWNS.bot.x, a.SPAWNS.bot.y);
      if (a.SPAWNS.player) addNode(a.SPAWNS.player.x, a.SPAWNS.player.y);
    }
    var ws = walls();
    for (var j = 0; j < ws.length; j++) {
      var w = ws[j], o = r + 4;
      addNode(w.x - o, w.y - o);
      addNode(w.x + w.w + o, w.y - o);
      addNode(w.x - o, w.y + w.h + o);
      addNode(w.x + w.w + o, w.y + w.h + o);
    }
    var adj = [];
    for (var a0 = 0; a0 < nodes.length; a0++) adj.push([]);
    for (var u = 0; u < nodes.length; u++) {
      for (var v = u + 1; v < nodes.length; v++) {
        var d = dist(nodes[u].x, nodes[u].y, nodes[v].x, nodes[v].y);
        if (d > 340) continue;
        if (segClear(nodes[u].x, nodes[u].y, nodes[v].x, nodes[v].y, pad)) {
          adj[u].push({to: v, w: d});
          adj[v].push({to: u, w: d});
        }
      }
    }
    state.graph = {nodes: nodes, adj: adj};
    state.graphKey = key;
    return state.graph;
  }

  // Dijkstra from bot to goal over graph (+ bot/goal as virtual nodes).
  // Returns {points:[...], length} or null when no clear route exists.
  function planTo(state, bot, goal) {
    var r = radius(), padEdge = r + 3, padConn = r - 1;
    if (segClear(bot.x, bot.y, goal.x, goal.y, padEdge)) {
      return {points: [{x: goal.x, y: goal.y}], length: dist(bot.x, bot.y, goal.x, goal.y)};
    }
    var g = buildGraph(state), nodes = g.nodes, adj = g.adj, n = nodes.length;
    var SRC = n, DST = n + 1, N = n + 2;
    var distArr = new Array(N).fill(Infinity);
    var prev = new Array(N).fill(-1);
    var done = new Array(N).fill(false);
    distArr[SRC] = 0;
    function neighbors(idx) {
      var out = [];
      var from = idx === SRC ? bot : idx === DST ? goal : nodes[idx];
      var toGoalPad = padConn;
      if (idx === SRC) {
        for (var i = 0; i < n; i++) {
          if (segClearEdges(bot.x, bot.y, nodes[i].x, nodes[i].y)) out.push({to: i, w: dist(from.x, from.y, nodes[i].x, nodes[i].y)});
        }
        if (segClear(bot.x, bot.y, goal.x, goal.y, padConn)) out.push({to: DST, w: dist(from.x, from.y, goal.x, goal.y)});
      } else {
        var list = adj[idx] || [];
        for (var k = 0; k < list.length; k++) out.push(list[k]);
        if (segClear(from.x, from.y, goal.x, goal.y, toGoalPad)) out.push({to: DST, w: dist(from.x, from.y, goal.x, goal.y)});
      }
      return out;
    }
    function segClearEdges(ax, ay, bx, by) {
      // Bot connection: bot may legitimately sit at exactly radius from a
      // wall, so connect with a hair less padding than graph edges.
      return segClear(ax, ay, bx, by, padConn);
    }
    for (var iter = 0; iter < N; iter++) {
      var u = -1, best = Infinity;
      for (var i2 = 0; i2 < N; i2++) {
        if (!done[i2] && distArr[i2] < best) { best = distArr[i2]; u = i2; }
      }
      if (u < 0 || u === DST) { if (u === DST) break; else break; }
      done[u] = true;
      var nbrs = neighbors(u);
      for (var e = 0; e < nbrs.length; e++) {
        var nd = distArr[u] + nbrs[e].w;
        if (nd < distArr[nbrs[e].to]) { distArr[nbrs[e].to] = nd; prev[nbrs[e].to] = u; }
      }
    }
    if (!isFinite(distArr[DST])) return null;
    var points = [], cur = DST;
    while (cur !== -1 && cur !== SRC) {
      points.unshift(cur === DST ? {x: goal.x, y: goal.y} : {x: nodes[cur].x, y: nodes[cur].y});
      cur = prev[cur];
    }
    return {points: points, length: distArr[DST]};
  }

  // Cached per-goal path following with lookahead smoothing. goalKey must
  // change when the goal does; stuck handling clears state.path to force
  // a replan. Returns {dir, arrived}.
  function followPath(state, bot, goal, arriveR, goalKey) {
    if (!state.path || state.path.key !== goalKey) {
      var plan = planTo(state, bot, goal);
      state.path = {key: goalKey, pts: plan ? plan.points : null, idx: 0};
    }
    var pts = state.path.pts;
    if (!pts || !pts.length) {
      return {dir: slideGuard(bot, norm(goal.x - bot.x, goal.y - bot.y)), arrived: false, noPath: true};
    }
    var idx = state.path.idx;
    var last = pts.length - 1;
    while (idx < last && dist(bot.x, bot.y, pts[idx].x, pts[idx].y) < 16) idx++;
    state.path.idx = idx;
    if (idx === last && dist(bot.x, bot.y, pts[last].x, pts[last].y) < arriveR) {
      return {dir: {x: 0, y: 0}, arrived: true};
    }
    // Lookahead: furthest reachable path point within a few hops whose
    // segment is circle-clear — cuts corners instead of zig-zagging.
    var targetIdx = idx;
    var lim = Math.min(last, idx + 4);
    for (var j = lim; j > idx; j--) {
      if (segClear(bot.x, bot.y, pts[j].x, pts[j].y, radius() + 1)) { targetIdx = j; break; }
    }
    var tp = pts[targetIdx];
    var dir = norm(tp.x - bot.x, tp.y - bot.y);
    return {dir: slideGuard(bot, dir), arrived: false};
  }
  function invalidatePath(state) { state.path = null; }

  // PEEK-132 expert helpers. Side key identifies a peek by its corner
  // and swing direction; nearestCornerTo uses arena knowledge only.
  function peekSideKey(spot) {
    return Math.round(spot.corner.x / 8) + ':' + Math.round(spot.corner.y / 8) + ':' +
      Math.sign(spot.exposed.x - spot.hidden.x) + ',' + Math.sign(spot.exposed.y - spot.hidden.y);
  }
  function nearestCornerTo(x, y) {
    var ws = walls(), best = null, bd = Infinity;
    for (var i = 0; i < ws.length; i++) {
      var w = ws[i];
      var cs = [{x: w.x, y: w.y}, {x: w.x + w.w, y: w.y}, {x: w.x, y: w.y + w.h}, {x: w.x + w.w, y: w.y + w.h}];
      for (var j = 0; j < cs.length; j++) {
        var d = dist(x, y, cs[j].x, cs[j].y);
        if (d < bd) { bd = d; best = cs[j]; }
      }
    }
    return best;
  }

  // Pick a cover edge to peek: a wall corner, a hidden spot tucked behind
  // the wall face near it, and an exposed spot just past the corner.
  // PEEK-113: candidates are ranked by Euclidean distance, then the best
  // few are validated with a real graph path to the hidden spot and a
  // circle-clear hidden->exposed segment; unreachable spots are skipped.
  function pickPeekSpot(state, bot) {
    var ws = walls();
    if (!ws.length) return null;
    var r = radius(), faceOff = r + 14, tuck = 26, out = 34;
    // PEEK-132 wide/narrow peeks (expert only): scale how far past the
    // corner the exposed spot swings. Wide commits (fast swing, more
    // exposure), narrow only shoulders past the edge. Candidates still
    // pass the same navPointFree/segClear validation below.
    var widthFactor = 1, widthKind = null;
    if (peekPlayOf(state)) {
      if (state.pendingSwing) { widthFactor = 1.3; widthKind = 'swing'; }
      else {
        var wr = state.rng();
        if (wr < 0.2) { widthFactor = 1.25; widthKind = 'wide'; }
        else if (wr < 0.55) { widthFactor = 0.55; widthKind = 'narrow'; }
      }
    }
    var cands = [];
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
        var hidden = {x: cn.x + cn.ox * faceOff + cn.ix * tuck, y: cn.y + cn.oy * faceOff + cn.iy * tuck};
        var exposed = {x: cn.x + cn.ox * faceOff - cn.ix * out * widthFactor, y: cn.y + cn.oy * faceOff - cn.iy * out * widthFactor};
        if (!navPointFree(hidden.x, hidden.y, r + 2) || !navPointFree(exposed.x, exposed.y, r + 2)) continue;
        if (!segClear(hidden.x, hidden.y, exposed.x, exposed.y, r + 1)) continue;
        var faceSign = (bot.x - cn.x) * cn.ox + (bot.y - cn.y) * cn.oy;
        var score = dist(bot.x, bot.y, hidden.x, hidden.y) + (faceSign < 0 ? 400 : 0);
        cands.push({hidden: hidden, exposed: exposed, faceAngle: Math.atan2(-cn.iy, -cn.ix), corner: {x: cn.x, y: cn.y}, score: score, widthKind: widthKind});
      }
    }
    cands.sort(function (a, b) { return a.score - b.score; });
    var validated = [], bestLen = Infinity;
    var tries = Math.min(cands.length, 10);
    for (var k = 0; k < tries; k++) {
      var plan = planTo(state, bot, cands[k].hidden);
      if (plan) {
        cands[k].planLength = plan.length;
        validated.push(cands[k]);
        if (plan.length < bestLen) bestLen = plan.length;
      }
    }
    if (!validated.length) return null;
    // PEEK-121 side variation: half the time take the shortest route,
    // otherwise pick randomly among validated spots whose routes are
    // comparably short — the bot peeks different corners/sides instead
    // of always the nearest one. All picks remain path-validated.
    validated.sort(function (a, b) { return a.planLength - b.planLength; });
    var eligible = validated.filter(function (c) { return c.planLength <= bestLen * 1.25 + 100; });
    // PEEK-132 (expert only): never repeat the previous peek side when
    // any alternative exists — a readable corner habit gets pre-aimed
    // after once. Swing peeks take the shortest different side.
    if (peekPlayOf(state) && eligible.length) {
      var pool = eligible.filter(function (c) { return peekSideKey(c) !== state.lastPeekSide; });
      if (!pool.length) { pool = eligible; state.peekRepeatFallbacks = (state.peekRepeatFallbacks || 0) + 1; }
      if (state.pendingSwing) return pool[0];
      if (state.rng() < 0.6) return pool[Math.floor(state.rng() * pool.length)];
      return pool[0];
    }
    if (state.rng && state.rng() < 0.4 && eligible.length > 1) {
      return eligible[Math.floor(state.rng() * eligible.length)];
    }
    return validated[0];
  }

  function createBot(difficulty, options) {
    var key = String(difficulty || 'normal').toLowerCase();
    if (!DIFFICULTIES[key]) key = 'normal';
    var p = DIFFICULTIES[key];
    var rngFn = (options && typeof options.rng === 'function') ? options.rng : Math.random;
    // Personality: forced for this brain, else the match's pick (held), else
    // drawn now — this call is then the first round of a new match.
    var persId = (options && personalityIdOf(options.personality)) || activePersonality || pickPersonality(rngFn);
    activePersonality = persId;
    var pers = PERSONALITIES[persId];
    var basePeek = p.peekEvery || [2.5, 5.0];
    var peekScale = pers.peek || 1;
    return {
      difficulty: key,
      reactionTime: p.reaction,
      aimErrorBase: p.aimError * (pers.aimError || 1),
      turnRate: p.turnRate,
      leadFactor: (p.lead !== undefined ? p.lead : LEAD_FACTOR),
      settleFloor: (p.settleFloor !== undefined ? p.settleFloor : 0.35),
      peekEvery: [basePeek[0] * peekScale, basePeek[1] * peekScale],
      personalityId: persId,
      personalityName: pers.name,
      personalityDesc: pers.desc,
      personality: {id: persId, name: pers.name, desc: pers.desc},
      personalityConf: pers,
      peekPlay: key === 'expert' || persId === 'peeker',
      memoryTime: p.memory || MEMORY_TIME,
      weaponId: 'rifle',         // updated per frame from the fighter
      rng: rngFn,
      mode: 'patrol',          // patrol | hunt | peek | engage | retreat
      peekPhase: null,         // approach | pause | out | hold | in
      angle: null,             // smoothed aim, seeded from fighter on first use
      waypointIndex: 0,
      seen: false,             // current-frame line of sight to a live player
      lastSeen: null,          // {x,y} of last visual contact
      lastContact: null,       // {x,y} of the last visual contact ever (camper)
      memoryTimer: 0,          // counts down from MEMORY_TIME after losing sight
      reactionTimer: 0,        // must elapse after (re)acquisition before firing
      stillTime: 0,            // grows while the bot stands still; shrinks aim error
      aimBias: 0,              // sampled aim offset (rad), scaled by stillness
      engagePhase: 'strafe',   // strafe | fire
      engageTimer: 0,
      strafeDir: 1,
      peekSpot: null,
      fakePeek: false,          // expert only: brief decoy exposure
      pendingSwing: false,      // expert: next peek swings wide after a fake
      peekKind: null,           // wide | narrow | swing | null (last pick)
      lastPeekSide: null,       // expert: side key of previous peek
      lastPauseBucket: null,    // expert: short|long, alternated per peek
      lastHoldBucket: null,
      preAimPoint: null,        // expert: corner near last-seen to pre-aim
      lastThreatAngle: null,    // bearing to player at last visual contact
      peekRepeatFallbacks: 0,   // expert: times no different side existed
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
      posHist: [],             // {t,x,y} ring for the stuck watchdog
      lastStuckAt: -10,
      huntStuckCount: 0,
      path: null,
      graph: null,
      graphKey: null,
      time: 0
    };
  }

  function sampleAimBias(state) {
    state.aimBias = (state.rng() * 2 - 1) * state.aimErrorBase;
  }
  function aimErrorScale(state) {
    var t = clamp(state.stillTime / 0.8, 0, 1);
    var fl = (state.settleFloor !== undefined ? state.settleFloor : 0.35);
    return 1 - (1 - fl) * t;
  }
  function startStrafe(state, initial) {
    state.engagePhase = 'strafe';
    var lo = DIFFICULTIES[state.difficulty].strafeTime[0];
    var hi = DIFFICULTIES[state.difficulty].strafeTime[1];
    var init = DIFFICULTIES[state.difficulty].initialStrafe;
    state.engageTimer = initial ? (init !== undefined ? init : 0.28) + state.rng() * 0.15 : lo + state.rng() * (hi - lo);
    var flipChance = 0.45;
    if (state.difficulty === 'expert' && !initial) {
      // PEEK-131 varied strafe: sometimes a very short sidestep (quick
      // double-shimmy) instead of a full-length strafe, and flips more
      // often — rhythm is harder to pre-aim than a metronome strafe.
      if (state.rng() < 0.3) state.engageTimer = 0.12 + state.rng() * 0.18;
      flipChance = 0.6;
    }
    // PEEK-148 rhythms: rusher repositions fast, camper settles to hold,
    // sprayer barely repositions between long bursts.
    state.engageTimer *= (styleOf(state).strafe || 1);
    if (state.rng() < flipChance) state.strafeDir = -state.strafeDir;
  }
  function startBurst(state) {
    state.engagePhase = 'fire';
    // PEEK-121: burst length varies per burst (0.8–1.25× nominal) so the
    // bot's firing rhythm is less predictable.
    // PEEK-142 tap/burst discipline per weapon: sniper/shotgun/bazooka
    // fire one shot per burst window then reposition during the long
    // strafe (their fireInterval exceeds any burst anyway); pistol
    // taps shorter bursts. Rifle keeps the PEEK-121 rhythm exactly.
    var tac = tacticsOf(state);
    if (tac.burstTime) state.engageTimer = tac.burstTime;
    else state.engageTimer = DIFFICULTIES[state.difficulty].burst * (tac.burstScale || 1) * (0.8 + state.rng() * 0.45);
    // Camper holds the angle (longer bursts); sprayer discipline is weak.
    state.engageTimer *= (styleOf(state).burst || 1);
    sampleAimBias(state);
  }
  function startPeek(state, bot) {
    var spot = pickPeekSpot(state, bot);
    if (!spot) { state.peekCooldown = 0.8; return false; }
    state.mode = 'peek';
    state.peekPhase = 'approach';
    state.peekSpot = spot;
    // PEEK-131 fake peek (expert only): briefly expose then duck out
    // early and re-peek elsewhere soon after, drawing fire/attention.
    // Short-circuit keeps Easy/Normal/Hard rng streams untouched.
    state.fakePeek = peekPlayOf(state) && !state.pendingSwing &&
      state.rng() < (DIFFICULTIES.expert.fakePeekChance || 0);
    state.peekKind = spot.widthKind || null;
    if (peekPlayOf(state)) {
      state.lastPeekSide = peekSideKey(spot);
      if (state.pendingSwing && spot.widthKind === 'swing') state.pendingSwing = false;
      // Pre-aim: if we recently saw the player, the likely place they
      // reappear is the corner nearest that last-seen spot (arena
      // knowledge + memory only — no current-LOS information used).
      state.preAimPoint = null;
      if (state.lastSeen) state.preAimPoint = nearestCornerTo(state.lastSeen.x, state.lastSeen.y);
    }
    invalidatePath(state);
    var speed = config().botSpeed || 200;
    state.peekTimer = clamp((spot.planLength || 300) / speed + 1.5, 2.5, 6);
    return true;
  }
  function endPeek(state) {
    var wasFake = state.fakePeek;
    state.mode = 'patrol';
    state.peekPhase = null;
    state.peekSpot = null;
    state.fakePeek = false;
    var pe = state.peekEvery || [2.5, 5.0];
    state.peekCooldown = pe[0] + state.rng() * (pe[1] - pe[0]);
    // After a fake peek the expert swings the other side wide, soon:
    // bait the shot at the decoy, then punish the corner immediately.
    if (wasFake && peekPlayOf(state)) {
      state.peekCooldown = Math.min(state.peekCooldown * 0.45, 0.35);
      state.pendingSwing = true;
    }
    invalidatePath(state);
  }
  // Patrol order: a greedy nearest-neighbour tour over the waypoint list
  // (arena.WAYPOINTS array order jumps across the map; following it
  // verbatim made the bot re-cross the whole arena between nearby
  // points and delayed reaching the far side). Built once per state.
  function patrolTour(state, bot) {
    var pts = patrolPoints(bot);
    if (state.tour && state.tourPts === pts) return pts;
    var order = [], used = [], cur = 0, bestD = Infinity;
    for (var i = 0; i < pts.length; i++) {
      used.push(false);
      var d0 = dist(bot.x, bot.y, pts[i].x, pts[i].y);
      if (d0 < bestD) { bestD = d0; cur = i; }
    }
    for (var k = 0; k < pts.length; k++) {
      order.push(cur); used[cur] = true;
      var bd = Infinity, nxt = -1;
      for (var j = 0; j < pts.length; j++) {
        if (used[j]) continue;
        var dj = dist(pts[cur].x, pts[cur].y, pts[j].x, pts[j].y);
        if (dj < bd) { bd = dj; nxt = j; }
      }
      if (nxt < 0) break;
      cur = nxt;
    }
    state.tour = order;
    state.tourPts = pts;
    state.tourPos = 0;
    state.waypointIndex = order[0];
    invalidatePath(state);
    return pts;
  }
  // Repath to a *different* patrol waypoint (used on stuck and after a
  // failed peek) so the bot never retries the exact route that jammed.
  function chooseDifferentWaypoint(state, bot) {
    var pts = patrolPoints(bot);
    if (!pts.length) return;
    patrolTour(state, bot);
    if (state.tour.length > 1) {
      var step = 1 + Math.floor(state.rng() * (state.tour.length - 1));
      state.tourPos = (state.tourPos + step) % state.tour.length;
      state.waypointIndex = state.tour[state.tourPos];
    }
    invalidatePath(state);
  }

  function botIntent(state, bot, player, dt) {
    if (!state) state = createBot('normal');
    if (!bot) return {move: {x: 0, y: 0}, aimAngle: 0, firing: false, reload: false};
    dt = clamp(typeof dt === 'number' && dt > 0 ? dt : 0, 0, 0.05);
    state.time += dt;
    if (state.angle === null || state.angle === undefined) {
      state.angle = (typeof bot.angle === 'number') ? bot.angle : Math.PI;
    }
    state.weaponId = weaponIdOf(bot);
    // PEEK-148 HUD data: the chosen personality rides on the fighter, and
    // the fighter is what the HUD receives as state.bot.
    if (state.personalityName) bot.personality = state.personalityName;
    if (state.personalityId) bot.personalityId = state.personalityId;
    if (!state.posHist) state.posHist = [];
    if (state.lastStuckAt === undefined) state.lastStuckAt = -10;

    // --- Perception: live target only through line of sight. ---
    var playerAlive = !!player && player.alive !== false && !(player.hp !== undefined && player.hp <= 0);
    var wasSeen = state.seen;
    var seen = false;
    if (playerAlive) seen = hasLoS(bot.x, bot.y, player.x, player.y);
    state.seen = seen;

    if (seen) {
      if (!wasSeen) {
        // Flickering LOS at a corner (seen again within the 2s memory)
        // must not restart the full reaction delay every glimpse.
        var recent = state.memoryTimer > 0;
        state.reactionTimer = state.reactionTime * (recent ? 0.4 : 1);
        sampleAimBias(state);
        state.huntStuckCount = 0;
        if (state.mode === 'patrol' || state.mode === 'hunt' || state.mode === 'peek') {
          state.mode = 'engage';
          state.peekPhase = null;
          state.peekSpot = null;
          invalidatePath(state);
          startStrafe(state, true);
        }
      }
      state.lastSeen = {x: player.x, y: player.y};
      state.lastContact = {x: player.x, y: player.y};   // camper's angle anchor
      state.lastThreatAngle = angleTo(bot.x, bot.y, player.x, player.y);
      state.memoryTimer = state.memoryTime || MEMORY_TIME;
    } else if (state.memoryTimer > 0) {
      state.memoryTimer = Math.max(0, state.memoryTimer - dt);
      if (state.memoryTimer <= 0) {
        state.lastSeen = null;
        if (state.mode === 'hunt' || state.mode === 'engage') {
          state.mode = 'patrol';
          invalidatePath(state);
          // PEEK-131 smarter peek timing (expert): losing the trail is
          // exactly when to check a corner — peek again almost at once.
          if (state.difficulty === 'expert') state.peekCooldown = Math.min(state.peekCooldown, 0.3);
        }
      }
    }
    if (playerAlive) state.playerHp = player.hp;
    if (state.reactionTimer > 0) state.reactionTimer = Math.max(0, state.reactionTimer - dt);

    // --- Stillness + stuck watchdog (0.4s window, fires within 0.5s). ---
    var wanted = len(state.prevMove.x, state.prevMove.y);
    state.posHist.push({t: state.time, x: bot.x, y: bot.y});
    while (state.posHist.length && state.posHist[0].t < state.time - STUCK_WINDOW - 0.05) state.posHist.shift();
    var movedRecent = (state.lastX === null || state.lastX === undefined || !state.posHist.length)
      ? 0 : dist(bot.x, bot.y, state.posHist[0].x, state.posHist[0].y);
    // Odometer (summed per-frame displacement) over the same window:
    // legit direction reversals at waypoints travel far but net-displace
    // little, and must not false-trigger the watchdog.
    var odoRecent = 0;
    for (var hi2 = 1; hi2 < state.posHist.length; hi2++) {
      odoRecent += dist(state.posHist[hi2].x, state.posHist[hi2].y, state.posHist[hi2 - 1].x, state.posHist[hi2 - 1].y);
    }
    if (dt > 0 && wanted < 0.1 && movedRecent / Math.max(dt, 1e-6) < 12) state.stillTime += dt;
    else if (wanted >= 0.1) state.stillTime = 0;

    var speed = config().botSpeed || 200;
    var histSpan = state.posHist.length ? (state.time - state.posHist[0].t) : 0;
    var expectedProgress = speed * histSpan;
    var stuckNow = dt > 0 && histSpan >= STUCK_WINDOW * 0.8 && wanted > 0.3 &&
      odoRecent < expectedProgress * STUCK_MIN_PROGRESS &&
      (state.time - state.lastStuckAt) > 0.6;
    state.lastX = bot.x; state.lastY = bot.y;
    if (state.unstuckTimer > 0) state.unstuckTimer = Math.max(0, state.unstuckTimer - dt);

    if (stuckNow) {
      state.lastStuckAt = state.time;
      state.posHist = [{t: state.time, x: bot.x, y: bot.y}];
      invalidatePath(state);
      var away = awayFromNearestWall(bot);
      var side = state.rng() < 0.5 ? 1 : -1;
      var wantedDir = norm(away.x * 1.4 - away.y * side, away.y * 1.4 + away.x * side);
      state.unstuckDir = pickFreeDir(bot, wantedDir);
      if (!state.unstuckDir.x && !state.unstuckDir.y) state.unstuckDir = {x: side, y: 0};
      state.unstuckTimer = 0.25;
      if (state.mode === 'peek') {
        endPeek(state);
        chooseDifferentWaypoint(state, bot);
      } else if (state.mode === 'patrol') {
        chooseDifferentWaypoint(state, bot);
      } else if (state.mode === 'hunt') {
        state.huntStuckCount = (state.huntStuckCount || 0) + 1;
        if (state.huntStuckCount >= 2) {
          state.mode = 'patrol';
          state.lastSeen = null;
          state.memoryTimer = 0;
          state.huntStuckCount = 0;
          chooseDifferentWaypoint(state, bot);
        }
      } else if (state.mode === 'engage') {
        state.strafeDir = -state.strafeDir;
      }
      // retreat: replanning from the new position after the escape suffices
    }

    // --- Mode selection: damage/ammo emergencies outrank engagement. ---
    var wmag = weaponMagOf(bot);
    var ammo = (typeof bot.ammo === 'number') ? bot.ammo : wmag;
    var reloading = bot.reloading === true || (typeof bot.reloading === 'number' && bot.reloading > 0);
    var hp = (typeof bot.hp === 'number') ? bot.hp : 100;
    var needsReload = ammo <= lowAmmoFor(bot);
    if (hp > LOW_HP) state.retreatHp = LOW_HP + 1;
    if (typeof state.retreatHp !== 'number') state.retreatHp = LOW_HP + 1;
    // PEEK-121: at 32hp with current LOS, finishing the fight beats
    // turning to flee unarmed (retreat never fires — in a 3-hit-kill
    // duel that reliably converted lost first exchanges into scoreless
    // deaths vs strong players). Low-HP retreat now triggers once LOS
    // is broken (memory still active), or on ammo regardless.
    var lowHpRetreat = hp <= LOW_HP && hp < state.retreatHp && !seen;
    if (state.mode !== 'retreat' && (lowHpRetreat || needsReload) && (seen || state.memoryTimer > 0)) {
      state.mode = 'retreat';
      state.retreatTimer = 0;
      state.peekPhase = null;
      state.peekSpot = null;
      invalidatePath(state);
    }

    var move = {x: 0, y: 0};
    var desiredAngle = state.angle;
    var firing = false;
    var reload = false;
    var aimPoint = seen ? {x: player.x, y: player.y} : state.lastSeen;

    if (state.unstuckTimer > 0 && state.mode !== 'engage') {
      move = slideGuard(bot, state.unstuckDir);
      desiredAngle = angleTo(0, 0, move.x, move.y);
      if (aimPoint) desiredAngle = angleTo(bot.x, bot.y, aimPoint.x, aimPoint.y);
    } else if (state.mode === 'retreat') {
      // PEEK-142: reload only in cover (no current LOS on the player).
      reload = ammo < wmag && !reloading && !seen;
      state.retreatTimer += dt;
      var a = arena();
      var anchor = (a && a.SPAWNS && a.SPAWNS.bot) ? a.SPAWNS.bot : null;
      if (anchor) {
        var homeKey = 'home';
        var folH = followPath(state, bot, anchor, 30, homeKey);
        move = folH.dir;
        if (folH.noPath) {
          // No graph route home (shouldn't happen on the real arena):
          // fall back to away-from-threat with the slide guard.
          var threat = aimPoint || {x: bot.x, y: bot.y};
          move = slideGuard(bot, norm(bot.x - threat.x, bot.y - threat.y));
        }
      } else {
        var threat2 = aimPoint || {x: bot.x, y: bot.y};
        move = slideGuard(bot, norm(bot.x - threat2.x, bot.y - threat2.y));
      }
      if (aimPoint) desiredAngle = angleTo(bot.x, bot.y, aimPoint.x, aimPoint.y);
      var recovered = (!needsReload || (ammo >= wmag && !reloading));
      var safe = !seen && state.memoryTimer <= 0;
      // PEEK-113: don't stay disarmed for up to 4.5s while being chased —
      // once reloaded and back near spawn (or after 2.2s), resume play;
      // retreatHp re-arming prevents an immediate re-retreat loop.
      var nearHome = anchor ? dist(bot.x, bot.y, anchor.x, anchor.y) < 110 : false;
      // PEEK-132 bait retreat (expert): pull back only until reloaded
      // and not actively seen, then re-engage the remembered threat
      // instead of forgetting it — pursuers chase the 'retreat'.
      var expertBaitExit = state.difficulty === 'expert' && recovered &&
        state.retreatTimer > 0.7 && (safe || nearHome || state.retreatTimer > 1.1);
      if (expertBaitExit ||
          (state.retreatTimer > 1 && recovered && safe) ||
          (state.retreatTimer > 1.1 && recovered && nearHome) ||
          state.retreatTimer > 1.5) {
        state.retreatHp = hp;
        invalidatePath(state);
        if (state.difficulty === 'expert' && expertBaitExit && state.lastSeen) {
          state.mode = 'hunt';
          state.memoryTimer = Math.max(state.memoryTimer, 1.2);
          state.peekCooldown = Math.min(state.peekCooldown, 0.15);
        } else if (state.difficulty === 'expert' && expertBaitExit) {
          state.mode = 'patrol';
          state.peekCooldown = Math.min(state.peekCooldown, 0.15);
          state.lastSeen = null;
          state.memoryTimer = 0;
        } else {
          state.mode = 'patrol';
          state.peekCooldown = Math.min(state.peekCooldown, 0.4);
          state.lastSeen = null;
          state.memoryTimer = 0;
        }
      }
    } else if (state.mode === 'engage' && aimPoint) {
      state.engageTimer -= dt;
      var toT = norm(aimPoint.x - bot.x, aimPoint.y - bot.y);
      if (state.engagePhase === 'strafe') {
        var strafe = {x: -toT.y * state.strafeDir, y: toT.x * state.strafeDir};
        // PEEK-142 range discipline: SMG/shotgun close the distance
        // before firing (radially, LOS-checked); sniper/bazooka back
        // off when crowded. Rifle/secondaries keep pure strafing.
        var rangeMove = null;
        var tacR = tacticsOf(state);
        if (seen && playerAlive && (tacR.closeIn || tacR.keepDistance || styleOf(state).closeIn)) {
          var dNow = dist(bot.x, bot.y, player.x, player.y);
          var radial = null;
          if (tacR.closeIn && dNow > tacR.preferRange) radial = toT;
          else if (styleOf(state).closeIn && dNow > (tacR.minRange ? tacR.minRange + 45 : styleOf(state).closeIn)) radial = toT;
          else if (tacR.keepDistance && dNow < tacR.preferRange * 0.85) radial = {x: -toT.x, y: -toT.y};
          if (radial) {
            var cand = slideGuard(bot, radial);
            var stepR = radius() + 6;
            if ((cand.x || cand.y) && hasLoS(bot.x + cand.x * stepR, bot.y + cand.y * stepR, player.x, player.y)) rangeMove = cand;
          }
        }
        move = rangeMove || slideGuard(bot, strafe);
        if (!rangeMove && !move.x && !move.y) {
          // Slammed into a wall head-on: flip instead of grinding.
          state.strafeDir = -state.strafeDir;
          move = slideGuard(bot, {x: -strafe.x, y: -strafe.y});
        }
        // PEEK-113: don't strafe around a corner out of LOS and back in
        // on a loop (that flicker reset reaction and read as vibration
        // at shutter corners). If the step loses LOS, try the other
        // strafe direction; if that loses it too, stand still and aim.
        if (seen && playerAlive && (move.x || move.y)) {
          var step = radius() + 6;
          var losesLos = !hasLoS(bot.x + move.x * step, bot.y + move.y * step, player.x, player.y);
          if (losesLos) {
            var alt = slideGuard(bot, {x: -strafe.x, y: -strafe.y});
            var altOk = (alt.x || alt.y) && hasLoS(bot.x + alt.x * step, bot.y + alt.y * step, player.x, player.y);
            if (altOk) { state.strafeDir = -state.strafeDir; move = alt; }
            else move = {x: 0, y: 0};
          }
        }
        // Camper holds the angle: stand still on the spot and shoot
        // instead of strafing through the fight. It still respects weapon
        // range — a close-range weapon keeps closing until it holds.
        if (styleOf(state).holdStill && seen && holdsAngle(state) && !tacR.closeIn) move = {x: 0, y: 0};
        if (state.engageTimer <= 0 && seen && state.reactionTimer <= 0) {
          // PEEK-121: don't open the first burst while the aim is still
          // swinging onto a target acquired from behind (patrol facing).
          // Keep strafing briefly until roughly aimed, then fire.
          var aimErrNow = Math.abs(wrapAngle(angleTo(bot.x, bot.y, aimPoint.x, aimPoint.y) - state.angle));
          var gateThresh = Math.max(0.1, Math.min(0.45, 18 / Math.max(30, dist(bot.x, bot.y, aimPoint.x, aimPoint.y))));
          if (aimErrNow < gateThresh && weaponFireOk(state, bot, player)) startBurst(state);
          else state.engageTimer = 0.08;
        }
        else if (state.engageTimer <= 0) state.engageTimer = 0.08;
      } else { // 'fire'
        move = {x: 0, y: 0};
        if (seen && state.reactionTimer <= 0 && ammo > 0 && !reloading && weaponFireOk(state, bot, player)) firing = true;
        if (state.engageTimer <= 0) startStrafe(state);
      }
      if (!seen) {
        firing = false;
        if (state.memoryTimer > 0) {
          state.mode = 'hunt';
          invalidatePath(state);
          state.peekCooldown = Math.min(state.peekCooldown, 0.3);
        } else {
          state.mode = 'patrol';
          invalidatePath(state);
        }
      }
      var ax = aimPoint.x, ay = aimPoint.y;
      if (seen && player) {
        var wprof = (config().weapons || {})[state.weaponId || 'rifle'] || {};
        var spd = wprof.speed || config().bulletSpeed || BULLET_SPEED_FALLBACK;
        var flight = dist(bot.x, bot.y, player.x, player.y) / spd;
        var lead = (state.leadFactor !== undefined ? state.leadFactor : LEAD_FACTOR);
        // Bazooka rockets are slow (240 vs 720): lead them properly.
        var tacLead = tacticsOf(state).lead;
        if (tacLead !== undefined) lead = tacLead;
        ax += (player.vx || 0) * flight * lead;
        ay += (player.vy || 0) * flight * lead;
      }
      desiredAngle = angleTo(bot.x, bot.y, ax, ay) + state.aimBias * aimErrorScale(state);
    } else if (state.mode === 'hunt' && state.lastSeen) {
      var huntKey = 'hunt:' + Math.round(state.lastSeen.x / 30) + ',' + Math.round(state.lastSeen.y / 30);
      var fol = followPath(state, bot, state.lastSeen, state.difficulty === 'expert' ? 18 : 26, huntKey);
      move = fol.arrived ? {x: 0, y: 0} : fol.dir;
      // Camper holds the angle it last saw the player from for about a
      // second instead of chasing the memory across the map; after that it
      // hunts normally so a round never stalemates on a held corner.
      if (holdsAngle(state) && state.memoryTimer > 0.9) move = {x: 0, y: 0};
      // Hold over: re-check the corner instead of waiting out the round.
      else if (holdsAngle(state)) state.peekCooldown = Math.min(state.peekCooldown, 0.25);
      desiredAngle = angleTo(bot.x, bot.y, state.lastSeen.x, state.lastSeen.y);
      // PEEK-132 (expert): arrived at last-seen with no contact — scan
      // the likely corners around it instead of staring at one point.
      if (state.difficulty === 'expert' && fol.arrived) desiredAngle += Math.sin(state.time * 1.7) * 0.3;
      if (state.memoryTimer <= 0) { state.mode = 'patrol'; invalidatePath(state); }
    } else if (state.mode === 'peek' && state.peekSpot) {
      state.peekTimer -= dt;
      var spot = state.peekSpot;
      if (state.peekPhase === 'approach') {
        var folP = followPath(state, bot, spot.hidden, 12, 'peek-hidden');
        move = folP.arrived ? {x: 0, y: 0} : folP.dir;
        // Expert pre-aim at the corner near last-seen while approaching.
        desiredAngle = (peekPlayOf(state) && state.preAimPoint)
          ? angleTo(bot.x, bot.y, state.preAimPoint.x, state.preAimPoint.y) : spot.faceAngle;
        if (folP.arrived || state.peekTimer <= 0) {
          if (folP.arrived) {
            state.peekPhase = 'pause';
            if (peekPlayOf(state) && (state.fakePeek || state.peekKind === 'swing')) {
              state.peekTimer = 0.05 + state.rng() * 0.15;
            } else if (peekPlayOf(state)) {
              // Alternating pause buckets: never the same peek timing twice.
              var pb = state.rng() < 0.5 ? 'short' : 'long';
              if (pb === state.lastPauseBucket) pb = pb === 'short' ? 'long' : 'short';
              state.lastPauseBucket = pb;
              state.peekTimer = pb === 'short' ? 0.08 + state.rng() * 0.17 : 0.4 + state.rng() * 0.4;
            } else {
              state.peekTimer = 0.25 + state.rng() * 0.55;
            }
          } else {
            endPeek(state);
            chooseDifferentWaypoint(state, bot);
          }
          invalidatePath(state);
        }
      } else if (state.peekPhase === 'pause') {
        move = {x: 0, y: 0};
        desiredAngle = (peekPlayOf(state) && state.preAimPoint)
          ? angleTo(bot.x, bot.y, state.preAimPoint.x, state.preAimPoint.y) : spot.faceAngle;
        if (state.peekTimer <= 0) { state.peekPhase = 'out'; state.peekTimer = 1.2; }
      } else if (state.peekPhase === 'out') {
        // hidden->exposed was validated circle-clear at pick time: go direct.
        if (dist(bot.x, bot.y, spot.exposed.x, spot.exposed.y) < 12) {
          // PEEK-121 timing variation: linger exposed for a random
          // 0.15–0.65s before ducking back (if the player shows, the
          // engage branch pre-empts this on the next frame anyway).
          state.peekPhase = 'hold';
          if (peekPlayOf(state) && state.fakePeek) {
            // Fake peeks barely expose: a decoy glimpse, then duck back.
            state.peekTimer = 0.03 + state.rng() * 0.12;
          } else if (peekPlayOf(state)) {
            // Alternating hold buckets: vary exposure length, never repeat.
            var hb = state.rng() < 0.5 ? 'short' : 'long';
            if (hb === state.lastHoldBucket) hb = hb === 'short' ? 'long' : 'short';
            state.lastHoldBucket = hb;
            state.peekTimer = hb === 'short' ? 0.05 + state.rng() * 0.1 : 0.25 + state.rng() * 0.2;
          } else {
            state.peekTimer = 0.12 + state.rng() * 0.35;
          }
          move = {x: 0, y: 0};
        } else if (state.peekTimer <= 0) {
          state.peekPhase = 'in';
          state.peekTimer = 1.2;
          move = {x: 0, y: 0};
        } else {
          move = slideGuard(bot, norm(spot.exposed.x - bot.x, spot.exposed.y - bot.y));
        }
        desiredAngle = angleTo(bot.x, bot.y, spot.corner.x, spot.corner.y);
      } else if (state.peekPhase === 'hold') {
        move = {x: 0, y: 0};
        desiredAngle = angleTo(bot.x, bot.y, spot.corner.x, spot.corner.y);
        if (state.peekTimer <= 0) { state.peekPhase = 'in'; state.peekTimer = 1.2; }
      } else { // 'in' — duck back behind cover
        if (dist(bot.x, bot.y, spot.hidden.x, spot.hidden.y) < 12 || state.peekTimer <= 0) {
          move = {x: 0, y: 0};
          endPeek(state);
        } else {
          move = slideGuard(bot, norm(spot.hidden.x - bot.x, spot.hidden.y - bot.y));
        }
        desiredAngle = spot.faceAngle;
      }
    } else {
      state.mode = 'patrol';
      state.peekCooldown -= dt;
      if (state.peekCooldown <= 0 && walls().length && startPeek(state, bot)) {
        move = {x: 0, y: 0};
        desiredAngle = state.angle;
      } else if (holdsAngle(state) && state.lastContact) {
        // Camper camps the angle where it last met the player instead of
        // touring the whole map: go back there, hold, and check corners
        // from that spot — a camper that wanders never finishes a fight.
        var campKey = 'camp:' + Math.round(state.lastContact.x / 40) + ',' + Math.round(state.lastContact.y / 40);
        var folC = followPath(state, bot, state.lastContact, 60, campKey);
        move = folC.arrived ? {x: 0, y: 0} : folC.dir;
        desiredAngle = folC.arrived
          ? angleTo(bot.x, bot.y, state.lastContact.x, state.lastContact.y)
          : angleTo(0, 0, move.x, move.y);
        if (folC.arrived) state.peekCooldown = Math.min(state.peekCooldown, 0.6);
      } else {
        var pts = patrolTour(state, bot);
        if (state.waypointIndex >= pts.length) state.waypointIndex = 0;
        var wp = pts[state.waypointIndex];
        if (dist(bot.x, bot.y, wp.x, wp.y) < 26) {
          state.tourPos = (state.tourPos + 1) % state.tour.length;
          state.waypointIndex = state.tour[state.tourPos];
          invalidatePath(state);
          wp = pts[state.waypointIndex];
        }
        var folW = followPath(state, bot, wp, 26, 'wp:' + state.waypointIndex);
        move = folW.arrived ? {x: 0, y: 0} : folW.dir;
        if (move.x || move.y) desiredAngle = angleTo(0, 0, move.x, move.y);
      }
    }

    // PEEK-142: never *choose* to reload in the open — low ammo routes
    // through retreat-to-cover, and the reload intent fires only with
    // no LOS on the player (combat still auto-reloads a truly empty gun).
    if (ammo <= 0 && !reloading && !seen) reload = true;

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

  // PEEK-148 controls: the personality is drawn once per match and held;
  // newMatch() drops the pick so the next createBot() draws again (call it
  // from the title-screen start of a match), setPersonality() forces one.
  P.bot = {
    createBot: createBot,
    botIntent: botIntent,
    personalities: PERSONALITY_IDS.slice(),
    personalityName: function (id) {
      var k = personalityIdOf(id);
      return k ? PERSONALITIES[k].name : null;
    },
    setPersonality: function (id) {
      var k = personalityIdOf(id);
      if (k) activePersonality = k;
      return activePersonality;
    },
    currentPersonality: function () { return activePersonality; },
    newMatch: function (rngFn) {
      activePersonality = pickPersonality(rngFn);
      return activePersonality;
    }
  };
})(window.PEEK = window.PEEK || {});
