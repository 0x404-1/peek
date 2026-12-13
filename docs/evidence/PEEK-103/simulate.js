// PEEK-103 seeded simulation evidence (not shipped game code).
// Loads the real js/bot.js against a synthetic arena that implements the
// frozen PEEK.arena / PEEK.combat contracts from 00-BOARD-AND-INTERFACES.md,
// then runs: (1) a hidden-player patrol/peek/stuck check, (2) turn-rate and
// reaction-delay checks, (3) seeded normal-difficulty duels vs a scripted
// player. Run: node docs/evidence/PEEK-103/simulate.js
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CONFIG = {
  W: 960, H: 540, playerSpeed: 210, botSpeed: 200, radius: 16, hp: 100,
  damage: 34, mag: 30, reloadTime: 1.4, fireInterval: 0.13,
  bulletSpeed: 720, roundTime: 60, winRounds: 5
};

const WALLS = [
  {x: 465, y: 180, w: 30, h: 180},   // centre block splitting the mid lane
  {x: 280, y: 110, w: 24, h: 170},
  {x: 656, y: 260, w: 24, h: 170},
  {x: 420, y: 70, w: 120, h: 24},
  {x: 420, y: 446, w: 120, h: 24},
  {x: 150, y: 330, w: 90, h: 24},
  {x: 720, y: 186, w: 90, h: 24}
];
const WAYPOINTS = [
  {x: 90, y: 90}, {x: 480, y: 70}, {x: 870, y: 90}, {x: 890, y: 270},
  {x: 870, y: 450}, {x: 480, y: 470}, {x: 90, y: 450}, {x: 70, y: 270},
  {x: 330, y: 270}, {x: 630, y: 270}
];
const SPAWNS = {player: {x: 80, y: 270}, bot: {x: 880, y: 270}};

function segHitsRect(ax, ay, bx, by, w) {
  let dx = bx - ax, dy = by - ay, tmin = 0, tmax = 1;
  if (Math.abs(dx) < 1e-9) { if (ax <= w.x || ax >= w.x + w.w) return false; }
  else {
    const t1 = (w.x - ax) / dx, t2 = (w.x + w.w - ax) / dx;
    tmin = Math.max(tmin, Math.min(t1, t2)); tmax = Math.min(tmax, Math.max(t1, t2));
  }
  if (Math.abs(dy) < 1e-9) { if (ay <= w.y || ay >= w.y + w.h) return false; }
  else {
    const t3 = (w.y - ay) / dy, t4 = (w.y + w.h - ay) / dy;
    tmin = Math.max(tmin, Math.min(t3, t4)); tmax = Math.min(tmax, Math.max(t3, t4));
  }
  return tmax > tmin && tmin < 1 && tmax > 0;
}
function lineOfSight(a, b) {
  return !WALLS.some(w => segHitsRect(a.x, a.y, b.x, b.y, w));
}
function collideCircle(p, r) {
  p.x = Math.max(r, Math.min(CONFIG.W - r, p.x));
  p.y = Math.max(r, Math.min(CONFIG.H - r, p.y));
  for (const w of WALLS) {
    const cx = Math.max(w.x, Math.min(w.x + w.w, p.x));
    const cy = Math.max(w.y, Math.min(w.y + w.h, p.y));
    let dx = p.x - cx, dy = p.y - cy;
    const d2 = dx * dx + dy * dy;
    if (d2 >= r * r) continue;
    if (d2 > 1e-9) {
      const d = Math.sqrt(d2);
      p.x = cx + (dx / d) * r; p.y = cy + (dy / d) * r;
    } else {
      // centre inside the rect: push out along the shallowest axis
      const l = p.x - w.x, rt = w.x + w.w - p.x, t = p.y - w.y, bt = w.y + w.h - p.y;
      const m = Math.min(l, rt, t, bt);
      if (m === l) p.x = w.x - r; else if (m === rt) p.x = w.x + w.w + r;
      else if (m === t) p.y = w.y - r; else p.y = w.y + w.h + r;
    }
  }
}

// Load the real bot module with a window.PEEK shim.
const sandbox = {console};
sandbox.window = sandbox;
sandbox.window.PEEK = {config: CONFIG, arena: {WALLS, WAYPOINTS, SPAWNS, collideCircle, lineOfSight}};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../../../js/bot.js'), 'utf8'), sandbox);
const PEEK = sandbox.window.PEEK;
if (!PEEK.bot) throw new Error('PEEK.bot not loaded');

// Minimal fighter/bullet update mirroring the frozen combat contract
// (speeds by team, spread +0.035/shot +0.02 moving, cap 0.22, recovery).
function makeFighter(spawn, team) {
  return {x: spawn.x, y: spawn.y, vx: 0, vy: 0, angle: team === 'bot' ? Math.PI : 0,
    alive: true, hp: CONFIG.hp, ammo: CONFIG.mag, reloading: 0, cooldown: 0, spread: 0.01, team};
}
function updateFighter(f, intent, dt, bullets, rng) {
  if (!f.alive) return;
  const speed = f.team === 'player' ? CONFIG.playerSpeed : CONFIG.botSpeed;
  f.angle = intent.aimAngle;
  f.vx = speed * intent.move.x; f.vy = speed * intent.move.y;
  f.x += f.vx * dt; f.y += f.vy * dt;
  collideCircle(f, CONFIG.radius);
  const moving = f.vx !== 0 || f.vy !== 0;
  f.cooldown = f.cooldown > 0 ? Math.max(0, f.cooldown - dt) : 0;
  if (f.reloading > 0) {
    f.reloading -= dt;
    if (f.reloading <= 1e-9) { f.reloading = 0; f.ammo = CONFIG.mag; }
  }
  if (!f.reloading && (intent.reload || !f.ammo) && f.ammo < CONFIG.mag) f.reloading = CONFIG.reloadTime;
  if (!intent.firing || f.reloading) {
    f.spread = Math.max(0.01, f.spread - dt * (moving ? 0.35 : 0.6));
    return;
  }
  if (f.cooldown > 1e-9) return;
  const ang = intent.aimAngle + (rng() * 2 - 1) * f.spread;
  bullets.push({x: f.x, y: f.y, team: f.team, angle: ang});
  f.ammo--; f.cooldown += CONFIG.fireInterval;
  f.spread = Math.min(0.22, f.spread + 0.035 + (moving ? 0.02 : 0));
}
function updateBullets(bullets, fighters, dt) {
  const step = CONFIG.bulletSpeed * dt;
  for (let i = bullets.length - 1; i >= 0; i--) {
    const b = bullets[i];
    const dx = Math.cos(b.angle), dy = Math.sin(b.angle);
    let hit = null;
    for (const f of fighters) {
      if (!f.alive || f.team === b.team) continue;
      const ex = f.x - b.x, ey = f.y - b.y;
      const along = ex * dx + ey * dy;
      const perp2 = ex * ex + ey * ey - along * along;
      if (perp2 <= CONFIG.radius * CONFIG.radius && along >= -CONFIG.radius && along <= step + CONFIG.radius) hit = f;
    }
    b.x += dx * step; b.y += dy * step;
    const inWall = WALLS.some(w => b.x > w.x && b.x < w.x + w.w && b.y > w.y && b.y < w.y + w.h);
    if (hit && !inWall) {
      hit.hp = Math.max(0, hit.hp - CONFIG.damage);
      if (!hit.hp) hit.alive = false;
      bullets.splice(i, 1);
    } else if (inWall || b.x < 0 || b.x > CONFIG.W || b.y < 0 || b.y > CONFIG.H) {
      bullets.splice(i, 1);
    }
  }
}

const DT = 1 / 60;
function runScenario({seed, duration, playerPolicyFactory, botDifficulty = 'normal'}) {
  const rng = mulberry32(seed);
  const botRng = mulberry32(seed * 7919 + 13);
  const state = PEEK.bot.createBot(botDifficulty, {rng: botRng});
  const bot = makeFighter(SPAWNS.bot, 'bot');
  const player = makeFighter(SPAWNS.player, 'player');
  const policy = playerPolicyFactory(rng);
  const bullets = [];
  const m = {
    seed, duration, modes: {}, peekPhases: {}, shotsFiredWhileMoving: 0,
    shotsWithoutLoS: 0, firingIntentFrames: 0, maxStuckTime: 0, botFiredStationaryShots: 0,
    outcome: 'timeout', endTime: duration, botHp: bot.hp, playerHp: player.hp,
    firstShotTime: null, peekCycles: 0, peekOutReached: 0
  };
  let prevX = bot.x, prevY = bot.y, prevIntent = null, stuckTime = 0, wasPeekOut = false, wasPeekApproach = false;
  for (let t = 0; t < duration; t += DT) {
    m.modes[state.mode] = (m.modes[state.mode] || 0) + 1;
    if (state.mode === 'peek') {
      m.peekPhases[state.peekPhase] = (m.peekPhases[state.peekPhase] || 0) + 1;
      if (state.peekPhase === 'approach' && !wasPeekApproach) m.peekCycles++;
      if (state.peekPhase === 'out' && !wasPeekOut) m.peekOutReached++;
      wasPeekApproach = state.peekPhase === 'approach';
      wasPeekOut = state.peekPhase === 'out';
    } else { wasPeekOut = false; wasPeekApproach = false; }

    const intent = PEEK.bot.botIntent(state, bot, player, DT);
    if (intent.firing) {
      if (m.firstShotTime === null) m.firstShotTime = t;
      m.firingIntentFrames++;
      if (Math.hypot(intent.move.x, intent.move.y) > 0.01) m.shotsFiredWhileMoving++;
      if (!lineOfSight(bot, player)) m.shotsWithoutLoS++;
    }
    // stuck = wanted to move last frame but barely displaced
    if (prevIntent && Math.hypot(prevIntent.move.x, prevIntent.move.y) > 0.3) {
      const disp = Math.hypot(bot.x - prevX, bot.y - prevY) / DT;
      if (disp < 15) { stuckTime += DT; m.maxStuckTime = Math.max(m.maxStuckTime, stuckTime); }
      else stuckTime = 0;
    }
    prevX = bot.x; prevY = bot.y; prevIntent = intent;

    const pIntent = policy(player, bot, t);
    const before = bullets.length;
    updateFighter(bot, intent, DT, bullets, rng);
    if (intent.firing && bullets.length > before) m.botFiredStationaryShots++;
    updateFighter(player, pIntent, DT, bullets, rng);
    updateBullets(bullets, [bot, player], DT);
    if (!player.alive) { m.outcome = 'botWins'; m.endTime = t + DT; break; }
    if (!bot.alive) { m.outcome = 'playerWins'; m.endTime = t + DT; break; }
  }
  m.botHp = bot.hp; m.playerHp = player.hp;
  m.modes = Object.fromEntries(Object.entries(m.modes).map(([k, v]) => [k, +(v * DT).toFixed(2)]));
  m.peekPhases = Object.fromEntries(Object.entries(m.peekPhases).map(([k, v]) => [k, +(v * DT).toFixed(2)]));
  m.maxStuckTime = +m.maxStuckTime.toFixed(2);
  m.endTime = +m.endTime.toFixed(2);
  return m;
}

// Scripted player: roams the left half, strafes perpendicular and fires
// stationary bursts with instant aim, moderate error, no reaction delay.
function duelistFactory(rng) {
  let phase = 'strafe', timer = 0.5, dir = 1, wp = 0;
  const pts = [{x: 120, y: 120}, {x: 120, y: 420}, {x: 360, y: 270}, {x: 360, y: 120}, {x: 360, y: 420}];
  return (player, bot) => {
    const seen = player.alive && bot.alive && lineOfSight(player, bot);
    timer -= DT;
    let move = {x: 0, y: 0}, firing = false;
    const aim = Math.atan2(bot.y - player.y, bot.x - player.x) + (rng() - 0.5) * 0.012;
    if (phase === 'strafe') {
      const tx = -Math.sin(aim) * dir, ty = Math.cos(aim) * dir;
      let t = pts[wp];
      if (Math.hypot(t.x - player.x, t.y - player.y) < 30) { wp = (wp + 1) % pts.length; t = pts[wp]; }
      move = {x: (tx * 0.6 + (t.x - player.x) / 300), y: (ty * 0.6 + (t.y - player.y) / 300)};
      const L = Math.hypot(move.x, move.y) || 1; move = {x: move.x / L, y: move.y / L};
      if (timer <= 0) { phase = 'fire'; timer = 0.45; if (rng() < 0.4) dir = -dir; }
    } else {
      if (timer <= 0) { phase = 'strafe'; timer = 0.5 + rng() * 0.4; }
      else firing = seen && player.ammo > 0 && !player.reloading;
    }
    return {move, aimAngle: aim, firing, reload: player.ammo <= 4 && !player.reloading};
  };
}
const hiddenFactory = () => () => ({move: {x: 0, y: 0}, aimAngle: 0, firing: false, reload: false});

const results = {};

// 1) Hidden player: bot must patrol+peek, never fire, never stick >2s.
results.hiddenPatrol = runScenario({seed: 101, duration: 45, playerPolicyFactory: hiddenFactory});

// 2) Turn-rate / reaction: bot facing east, live player directly behind it
//    on the open top lane, both stationary.
{
  const rng = mulberry32(7);
  const state = PEEK.bot.createBot('normal', {rng: mulberry32(99)});
  const bot = makeFighter({x: 300, y: 60}, 'bot'); bot.angle = 0; state.angle = 0;
  const player = makeFighter({x: 180, y: 60}, 'player');
  let maxTurnPerSec = 0, prev = 0, firstFire = null, facingTime = null;
  for (let t = 0; t < 3; t += DT) {
    const intent = PEEK.bot.botIntent(state, bot, player, DT);
    let d = Math.abs(intent.aimAngle - prev);
    if (d > Math.PI) d = Math.PI * 2 - d;
    maxTurnPerSec = Math.max(maxTurnPerSec, d / DT);
    prev = intent.aimAngle;
    if (intent.firing && firstFire === null) firstFire = t;
    let toPlayer = Math.abs(Math.atan2(60 - bot.y, 180 - bot.x) - intent.aimAngle);
    if (toPlayer > Math.PI) toPlayer = Math.PI * 2 - toPlayer;
    if (facingTime === null && toPlayer < 0.35) facingTime = t;
    updateFighter(bot, {...intent, firing: false}, DT, [], rng);
  }
  results.reactionAndTurn = {
    maxTurnRateRadPerSec: +maxTurnPerSec.toFixed(2),
    timeToFaceTargetBehind: facingTime === null ? null : +facingTime.toFixed(2),
    firstFiringIntentAt: firstFire === null ? null : +firstFire.toFixed(2),
    expectedReactionDelay: 0.38
  };
}

// 3) Seeded duels on normal.
results.duelsNormal = [];
for (let seed = 1; seed <= 8; seed++) {
  results.duelsNormal.push(runScenario({seed, duration: 60, playerPolicyFactory: duelistFactory}));
}

const checks = {
  hiddenBotNeverFiredWithoutLoS: results.hiddenPatrol.shotsWithoutLoS === 0,
  hiddenBotNeverFiredWhileMoving: results.hiddenPatrol.shotsFiredWhileMoving === 0,
  hiddenMaxStuckUnder2s: results.hiddenPatrol.maxStuckTime < 2,
  hiddenPeeked: (results.hiddenPatrol.peekPhases.out || 0) > 0,
  noInstant180: results.reactionAndTurn.maxTurnRateRadPerSec <= 4.2 + 0.3,
  reactionDelayRespected: results.reactionAndTurn.firstFiringIntentAt === null ||
    results.reactionAndTurn.firstFiringIntentAt >= 0.38 - DT,
  duelsNoWallhackShots: results.duelsNormal.every(r => r.shotsWithoutLoS === 0),
  duelsNoMovingShots: results.duelsNormal.every(r => r.shotsFiredWhileMoving === 0),
  duelsNoStuckOver2s: results.duelsNormal.every(r => r.maxStuckTime < 2),
  duelsBeatableOnNormal: results.duelsNormal.some(r => r.outcome === 'playerWins')
};
results.checks = checks;
results.allChecksPassed = Object.values(checks).every(Boolean);

fs.writeFileSync(path.join(__dirname, 'results.json'), JSON.stringify(results, null, 2));
console.log(JSON.stringify(results, null, 2));
console.log(results.allChecksPassed ? '\nALL CHECKS PASSED' : '\nSOME CHECKS FAILED');
process.exit(results.allChecksPassed ? 0 : 1);
