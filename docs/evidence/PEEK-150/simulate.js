// PEEK-150 movement evidence (not shipped game code).
// Loads REAL js/config.js, js/arena.js, js/combat.js, js/input.js, js/bot.js
// and measures: combat velocity ramp (accel / stop / direction change /
// diagonal), input stick ramp+release slide and digital keyboard, and a
// bot patrol regression under the new velocity model. Run:
//   node docs/evidence/PEEK-150/simulate.js
'use strict';
global.window = global;
global.document = {addEventListener() {}, querySelector() { return null; }, documentElement: {}};
require('../../../js/config');
require('../../../js/arena');
require('../../../js/combat');
require('../../../js/input');
require('../../../js/bot');
const P = global.PEEK;
const {config: C, arena: A, combat: Combat, input: Input, bot: Bot} = P;
const DT = 1 / 60;
const results = {checks: {}, combat: {}, input: {}, bot: {}};

function fighter() { return Combat.createFighter({x: 480, y: 270}, 'player', 'rifle'); }
function step(f, mx, my, dt) {
  Combat.updateFighter(f, {move: {x: mx, y: my}, aimAngle: 0, firing: false, reload: false}, dt, [], []);
}
function saturate(f, mx, my, dt, secs) {
  const n = Math.ceil(secs / dt);
  for (let i = 0; i < n; i++) step(f, mx, my, dt);
}

// A) acceleration from rest (east, 60Hz and 120Hz)
for (const dt of [1 / 60, 1 / 120]) {
  const f = fighter(); let t95 = null;
  for (let t = 0; t < 1; t += dt) {
    step(f, 1, 0, dt);
    if (t95 === null && f.vx >= 0.95 * C.playerSpeed) { t95 = t + dt; break; }
  }
  results.combat[`accel95_${dt === DT ? '60hz' : '120hz'}`] = t95 === null ? null : +t95.toFixed(4);
}

// B) stop distance/time after release at full speed
for (const dt of [1 / 60, 1 / 120]) {
  const f = fighter();
  saturate(f, 1, 0, dt, 1);
  const x0 = f.x; let tStop = null;
  for (let t = 0; t < 1; t += dt) {
    step(f, 0, 0, dt);
    if (f.vx === 0 && f.vy === 0) { tStop = t + dt; break; }
  }
  results.combat[`stop_${dt === DT ? '60hz' : '120hz'}`] = {
    timeS: tStop === null ? null : +tStop.toFixed(4),
    distPx: +(f.x - x0).toFixed(2)
  };
}

// C) direction change: full east -> full west
{
  const f = fighter();
  saturate(f, 1, 0, DT, 1);
  let tCross = null, t90 = null;
  for (let t = 0; t < 1; t += DT) {
    step(f, -1, 0, DT);
    if (tCross === null && f.vx <= 0) tCross = t + DT;
    if (tCross !== null && f.vx <= -0.9 * C.playerSpeed) { t90 = t + DT; break; }
  }
  results.combat.directionChange = {
    zeroCrossS: tCross === null ? null : +tCross.toFixed(4),
    reverse90S: t90 === null ? null : +t90.toFixed(4)
  };
}

// D) diagonal steady speed + analog partial speed (no axis snapping)
{
  const f = fighter();
  const x0 = f.x, y0 = f.y;
  saturate(f, Math.SQRT1_2, Math.SQRT1_2, DT, 1);
  results.combat.diagonal = {
    speed: +Math.hypot(f.vx, f.vy).toFixed(2),
    angleDeg: +((Math.atan2(f.vy, f.vx) * 180) / Math.PI).toFixed(2)
  };
  const g = fighter();
  saturate(g, 0.5, 0, DT, 1);
  results.combat.analogHalf = +g.vx.toFixed(2);
}

// E) input layer: touch stick ramp/release, keyboard digital
{
  Input._test.releaseAll();
  const HOME = {x: 136, y: 458}, R = 56;
  Input._test.touchStart([{id: 1, x: HOME.x, y: HOME.y}]);
  Input._test.touchMove([{id: 1, x: HOME.x + R, y: HOME.y}]);
  let firstFrame = null, t95 = null, slidePx = 0, tStop = null;
  for (let i = 0; i < 60; i++) {
    const it = Input.update(DT, {x: 480, y: 270});
    if (firstFrame === null) firstFrame = it.move.x;
    if (t95 === null && it.move.x >= 0.95) t95 = (i + 1) * DT;
    if (i === 19) { Input._test.touchEnd([1]); }
    if (i > 19) {
      slidePx += it.move.x * C.playerSpeed * DT;
      if (tStop === null && it.move.x === 0 && it.move.y === 0) tStop = (i - 19) * DT;
    }
  }
  results.input.stick = {
    firstFrameMove: +firstFrame.toFixed(3),
    ramp95S: t95 === null ? null : +t95.toFixed(4),
    releaseSlidePx: +slidePx.toFixed(2),
    releaseStopS: tStop === null ? null : +tStop.toFixed(4)
  };
  Input.reset();
  Input._test.keyDown('KeyD');
  const kd = Input.update(DT, {x: 480, y: 270});
  const kdMove = {x: kd.move.x, y: kd.move.y}; // capture now: update() reuses the intent object
  Input._test.keyUp('KeyD');
  const ku = Input.update(DT, {x: 480, y: 270});
  results.input.keyboard = {press: kdMove, release: {x: ku.move.x, y: ku.move.y}};
  Input._test.releaseAll();
}

// F) bot patrol regression under velocity model (real combat integration)
function nearestWallDist(p) {
  let best = Infinity;
  for (const w of A.WALLS) {
    const cx = Math.max(w.x, Math.min(w.x + w.w, p.x));
    const cy = Math.max(w.y, Math.min(w.y + w.h, p.y));
    best = Math.min(best, Math.hypot(p.x - cx, p.y - cy));
  }
  return best;
}
for (const personality of ['rusher', 'camper', 'peeker', 'sprayer']) {
  let minTravel = Infinity, ok = true;
  for (let seed = 1; seed <= 3; seed++) {
    const state = Bot.createBot('hard', {personality, rng: (() => { let s = seed * 12345; return () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x80000000; }; })()});
    const bot = Combat.createFighter(A.SPAWNS.bot, 'bot', 'rifle');
    const player = Combat.createFighter(A.SPAWNS.player, 'player', 'rifle');
    const x0 = bot.x, y0 = bot.y;
    for (let i = 0; i < 360; i++) {
      const intent = Bot.botIntent(state, bot, player, DT);
      Combat.updateFighter(bot, intent, DT, [], []);
      Combat.updateFighter(player, {move: {x: 0, y: 0}, aimAngle: 0, firing: false, reload: false}, DT, [], []);
      if (nearestWallDist(bot) < C.radius - 1) ok = false;
    }
    minTravel = Math.min(minTravel, Math.hypot(bot.x - x0, bot.y - y0));
  }
  results.bot[personality] = {minTravel6sPx: +minTravel.toFixed(1), noWallClip: ok};
}

const cc = results.combat;
results.checks.accelSnappy = cc['accel95_60hz'] <= 0.06 && cc['accel95_120hz'] <= 0.06;
results.checks.stopSnappy = cc.stop_60hz.timeS <= 0.06 && cc.stop_60hz.distPx <= 7 &&
  cc.stop_120hz.timeS <= 0.06 && cc.stop_120hz.distPx <= 7;
results.checks.directionResponsive = cc.directionChange.zeroCrossS <= 0.06 && cc.directionChange.reverse90S <= 0.12;
results.checks.diagonalFullSpeed = Math.abs(cc.diagonal.speed - C.playerSpeed) <= 0.6 &&
  Math.abs(cc.diagonal.angleDeg - 45) <= 1;
results.checks.analogPartialSpeed = Math.abs(cc.analogHalf - C.playerSpeed / 2) <= 0.6;
results.checks.stickRampAndRelease = results.input.stick.firstFrameMove > 0.3 && results.input.stick.firstFrameMove < 0.75 &&
  results.input.stick.ramp95S <= 0.12 && results.input.stick.releaseSlidePx <= 5 && results.input.stick.releaseStopS <= 0.08;
results.checks.keyboardDigital = results.input.keyboard.press.x === 1 && results.input.keyboard.release.x === 0;
results.checks.botPatrolsNoClip = Object.values(results.bot).every(b => b.minTravel6sPx > 150 && b.noWallClip);
results.allPassed = Object.values(results.checks).every(Boolean);

console.log(JSON.stringify(results, null, 1));
console.log(results.allPassed ? '\nALL CHECKS PASSED' : '\nSOME CHECKS FAILED');
process.exit(results.allPassed ? 0 : 1);
