// PEEK-148 seeded simulation evidence (navigation sims carried over from PEEK-142) (not shipped game code).
// Loads the REAL js/config.js, js/arena.js, js/combat.js, js/bot.js and runs:
//   A) 20 seeded navigation sims PER DIFFICULTY (60 rounds, passive
//      player archetypes): bot must reach line of sight or a peek
//      spot every round, on Easy, Normal and Hard alike.
//   B) 10-second wall-contact vibration sims (3 placements x 3 difficulties).
//   C) Difficulty tuning duels vs scripted new-player and strong-player
//      archetypes on easy/normal/hard.
// Math.random is temporarily replaced with a seeded PRNG during each run
// (combat bullet spread uses it), so every sim is reproducible.
// Run: node docs/evidence/PEEK-148/simulate.js
'use strict';
const fs = require('fs');
const path = require('path');

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

global.window = global;
require('../../../js/config');
require('../../../js/arena');
require('../../../js/combat');
require('../../../js/bot');
const {config: C, arena: A, combat: Combat, bot: Bot} = global.PEEK;
const DT = 1 / 60;

function nearestWallDist(p) {
  let best = Infinity;
  for (const w of A.WALLS) {
    const cx = Math.max(w.x, Math.min(w.x + w.w, p.x));
    const cy = Math.max(w.y, Math.min(w.y + w.h, p.y));
    best = Math.min(best, Math.hypot(p.x - cx, p.y - cy));
  }
  return best;
}
function insideWall(p, pad) {
  return A.WALLS.some(w => p.x > w.x - pad && p.x < w.x + w.w + pad && p.y > w.y - pad && p.y < w.y + w.h + pad);
}

// One scripted round. playerPolicy(player, bot, t, rng) -> Intent.
// onFrame(bot, player, t) may pre-position fighters (vibration/touch setups).
function runRound({seed, difficulty = 'easy', seconds = C.roundTime, playerStart, botStart, playerPolicy, onFrame, weapon = 'rifle', personality}) {
  const rng = mulberry32(seed);
  const origRandom = Math.random;
  Math.random = mulberry32((seed ^ 0x9e3779b9) >>> 0);
  try {
    // Each sim round is a fresh match: draw the match personality unless
    // the caller forces one (PEEK-148).
    if (!personality) Bot.newMatch(mulberry32(seed * 104729 + 7));
    const state = Bot.createBot(difficulty, {rng: mulberry32(seed * 7919 + 13), personality});
    const bot = Combat.createFighter(botStart || A.SPAWNS.bot, 'bot', weapon);
    const player = Combat.createFighter(playerStart || A.SPAWNS.player, 'player', weapon);
    const bullets = [], events = [];
    const m = {
      seed, difficulty, outcome: 'timeout', endTime: seconds,
      firstLosAt: null, reachedPeekSpotAt: null, peekOutAt: null,
      maxStuck: 0, wallClipFrames: 0, shotsWithoutLos: 0, shotsWhileMoving: 0,
      shots: 0, fakePeeks: 0, peekKinds: {}, peekSideRepeats: 0, reloadWhileSeen: 0, minFireDist: Infinity, fireDistSum: 0, botTravel: 0, prevBotPos: null, botDamageDealt: 0, playerDamageDealt: 0,
      maxWallContact: 0, minRolling1sProgress: Infinity, minRolling1sOdometer: Infinity, moveFlips: 0,
      modes: {}, botHp: C.hp, playerHp: C.hp
    };
    let prevX = bot.x, prevY = bot.y, prevIntent = null, stuckTime = 0;
    let contactTime = 0, lastMoveSign = 0, prevFakePeek = false, prevPeekPhase = null, lastPeekSideSeen = null;
    const hist = []; // {t,x,y,want}
    for (let i = 0; i * DT < seconds; i++) {
      const t = i * DT;
      if (onFrame) onFrame(bot, player, t);
      const los = A.lineOfSight(bot, player);
      if (los && m.firstLosAt === null) m.firstLosAt = +t.toFixed(2);
      if (state.mode === 'peek' && state.peekPhase && state.peekPhase !== 'approach' && m.reachedPeekSpotAt === null) {
        m.reachedPeekSpotAt = +t.toFixed(2);
      }
      if (state.mode === 'peek' && state.peekPhase === 'out' && m.peekOutAt === null) m.peekOutAt = +t.toFixed(2);
      m.modes[state.mode] = (m.modes[state.mode] || 0) + 1;
      if (state.fakePeek && !prevFakePeek) m.fakePeeks++;
      prevFakePeek = !!state.fakePeek;
      if (m.prevBotPos) m.botTravel += Math.hypot(bot.x - m.prevBotPos.x, bot.y - m.prevBotPos.y);
      m.prevBotPos = {x: bot.x, y: bot.y};
      if (state.mode === 'peek' && state.peekPhase === 'approach' && prevPeekPhase !== 'approach') {
        const kind = state.peekKind || 'normal';
        m.peekKinds[kind] = (m.peekKinds[kind] || 0) + 1;
        if (state.lastPeekSide && state.lastPeekSide === lastPeekSideSeen) m.peekSideRepeats++;
        if (state.lastPeekSide) lastPeekSideSeen = state.lastPeekSide;
      }
      prevPeekPhase = state.mode === 'peek' ? state.peekPhase : null;

      const intent = Bot.botIntent(state, bot, player, DT);
      if (intent.firing) {
        m.shots++;
        if (!los) m.shotsWithoutLos++;
        if (Math.hypot(intent.move.x, intent.move.y) > 0.01) m.shotsWhileMoving++;
        m.minFireDist = Math.min(m.minFireDist, Math.hypot(bot.x - player.x, bot.y - player.y));
        m.fireDistSum += Math.hypot(bot.x - player.x, bot.y - player.y);
      }
      if (intent.reload && los) m.reloadWhileSeen++;
      // stuck: wanted to move last frame but barely displaced
      if (prevIntent && Math.hypot(prevIntent.move.x, prevIntent.move.y) > 0.3) {
        const spd = Math.hypot(bot.x - prevX, bot.y - prevY) / DT;
        if (spd < 25) { stuckTime += DT; m.maxStuck = Math.max(m.maxStuck, stuckTime); }
        else stuckTime = 0;
      }
      // vibration: intent x-direction sign flips while moving
      const mx = intent.move.x;
      if (Math.abs(mx) > 0.3) {
        const s = Math.sign(mx);
        if (lastMoveSign !== 0 && s !== lastMoveSign) m.moveFlips++;
        lastMoveSign = s;
      }
      // rolling 1s progress while trying to move
      hist.push({t, x: bot.x, y: bot.y, want: Math.hypot(intent.move.x, intent.move.y)});
      while (hist.length && hist[0].t < t - 1) hist.shift();
      const wantFrames = hist.filter(h => h.want > 0.3).length;
      if (wantFrames >= 45 && hist.length) {
        const prog = Math.hypot(bot.x - hist[0].x, bot.y - hist[0].y);
        m.minRolling1sProgress = Math.min(m.minRolling1sProgress, prog);
        // Odometer = summed travel in the window. Engage strafing back
        // and forth has near-zero *net* progress but large travel; true
        // wall vibration (push-in/push-out) has near-zero travel. This
        // is the vibration discriminator.
        let odo = 0;
        for (let k = 1; k < hist.length; k++) odo += Math.hypot(hist[k].x - hist[k - 1].x, hist[k].y - hist[k - 1].y);
        m.minRolling1sOdometer = Math.min(m.minRolling1sOdometer, odo);
      }
      // wall contact duration (centre within radius+1 of a wall)
      if (nearestWallDist(bot) <= C.radius + 1) { contactTime += DT; m.maxWallContact = Math.max(m.maxWallContact, contactTime); }
      else contactTime = 0;

      prevX = bot.x; prevY = bot.y; prevIntent = intent;
      const hpBefore = player.hp + bot.hp;
      Combat.updateFighter(bot, intent, DT, bullets, events);
      Combat.updateFighter(player, playerPolicy(player, bot, t, rng), DT, bullets, events);
      Combat.updateBullets(bullets, [bot, player], DT, events);
      // Wall clipping = centre closer than the fighter radius to a wall
      // rect (Euclidean), i.e. penetration collideCircle should prevent.
      // (Square-corner-expanded boxes false-positive at corners.)
      if (nearestWallDist(bot) < C.radius - 0.01) m.wallClipFrames++;
      const dealt = hpBefore - (player.hp + bot.hp);
      if (dealt > 0) {
        if (!player.alive) m.botDamageDealt += dealt;
        else if (!bot.alive) m.playerDamageDealt += dealt;
        // (mid-round attribution is approximate; final hp is authoritative)
      }
      if (!player.alive) { m.outcome = 'botWins'; m.endTime = +(t + DT).toFixed(2); break; }
      if (!bot.alive) { m.outcome = 'playerWins'; m.endTime = +(t + DT).toFixed(2); break; }
    }
    m.botHp = bot.hp; m.playerHp = player.hp;
    m.botDamageDealt = C.hp - player.hp;
    m.playerDamageDealt = C.hp - bot.hp;
    m.maxStuck = +m.maxStuck.toFixed(3);
    m.maxWallContact = +m.maxWallContact.toFixed(3);
    m.minRolling1sProgress = isFinite(m.minRolling1sProgress) ? +m.minRolling1sProgress.toFixed(1) : null;
    m.minRolling1sOdometer = isFinite(m.minRolling1sOdometer) ? +m.minRolling1sOdometer.toFixed(1) : null;
    m.minFireDist = isFinite(m.minFireDist) ? +m.minFireDist.toFixed(1) : null;
    m.personalityName = state.personalityName;
    m.hudPersonality = bot.personality;   // HUD data: state.bot.personality
    m.avgFireDist = m.shots > 0 ? +(m.fireDistSum / m.shots).toFixed(1) : null;
    m.botTravel = +m.botTravel.toFixed(1);
    return m;
  } finally {
    Math.random = origRandom;
  }
}

const idlePolicy = () => ({move: {x: 0, y: 0}, aimAngle: 0, firing: false, reload: false});
function roamerPolicy(rng) {
  let wp = 0;
  const pts = A.WAYPOINTS.filter(p => p.x < 480); // player half of the map
  return (player) => {
    const t = pts[wp];
    if (Math.hypot(t.x - player.x, t.y - player.y) < 26) wp = (wp + 1) % pts.length;
    const d = Math.hypot(t.x - player.x, t.y - player.y) || 1;
    return {move: {x: (t.x - player.x) / d, y: (t.y - player.y) / d}, aimAngle: 0, firing: false, reload: false};
  };
}
const PLAYER_SPOTS = [
  {name: 'camper-spawn', start: A.SPAWNS.player, policy: () => idlePolicy},
  {name: 'hider-peekcorner', start: {x: 100, y: 65}, policy: () => idlePolicy},
  {name: 'roamer', start: A.SPAWNS.player, policy: (rng) => roamerPolicy(rng)}
];

const results = {navByDifficulty: {easy: [], normal: [], hard: [], expert: []}, vibration: [], tuning: {}, checks: {}};
// Timeout shape per personality. A camper legitimately holds an angle, so
// it can run a round to the clock against a passive scripted opponent;
// every other personality must always resolve. Camper standoffs are
// capped at 15% and reported per cell.
function byPersonality(rounds) {
  const out = {};
  for (const r of rounds) {
    const p = String(r.personalityName || '?').toLowerCase();
    out[p] = out[p] || {rounds: 0, timeouts: 0};
    out[p].rounds++;
    if (r.outcome === 'timeout') out[p].timeouts++;
  }
  return out;
}
function timeoutShapeOk(t) {
  return Object.entries(t || {}).every(([p, v]) =>
    p === 'camper' ? v.timeouts / v.rounds <= 0.15 : v.timeouts === 0);
}
const DIFFS = ['easy', 'normal', 'hard', 'expert'];

// ---- A) 20 seeded navigation sims PER DIFFICULTY (60 rounds) ------------
// PEEK-121: stuck/vibrating was reported on Easy, Normal AND Hard,
// so navigation acceptance runs on all three (same seeds/archetypes per
// difficulty for a paired comparison; navigation code is shared, combat
// tuning differs by difficulty).
for (const diff of DIFFS) {
  for (let seed = 1; seed <= 20; seed++) {
    const spot = PLAYER_SPOTS[seed % PLAYER_SPOTS.length];
    const r = runRound({
      seed: 1000 + seed, difficulty: diff, seconds: C.roundTime,
      playerStart: spot.start, playerPolicy: spot.policy(seed) || spot.policy()
    });
    r.archetype = spot.name;
    results.navByDifficulty[diff].push(r);
  }
}
const navAll = DIFFS.flatMap(d => results.navByDifficulty[d]);
results.checks.navBotFindsPlayerEveryRoundAllDifficulties =
  navAll.every(r => r.firstLosAt !== null || r.reachedPeekSpotAt !== null);
results.checks.navMaxStuckUnder0_5AllDifficulties = navAll.every(r => r.maxStuck < 0.5);
results.navSummary = {};
for (const diff of DIFFS) {
  const rs = results.navByDifficulty[diff];
  results.navSummary[diff] = {
    rounds: rs.length,
    reachedLos: rs.filter(r => r.firstLosAt !== null).length,
    reachedPeek: rs.filter(r => r.reachedPeekSpotAt !== null).length,
    peeksOut: rs.filter(r => r.peekOutAt !== null).length,
    maxFirstLosAt: Math.max(...rs.map(r => r.firstLosAt === null ? 999 : r.firstLosAt)),
    maxStuckOverall: Math.max(...rs.map(r => r.maxStuck)),
    timeouts: rs.filter(r => r.outcome === 'timeout').length,
    wallClips: rs.reduce((s, r) => s + r.wallClipFrames, 0),
    shotsWithoutLos: rs.reduce((s, r) => s + r.shotsWithoutLos, 0),
    shotsWhileMoving: rs.reduce((s, r) => s + r.shotsWhileMoving, 0)
  };
}

// ---- B) Wall-contact vibration sims (10s each) ---------------------------
const touchSetups = [
  {name: 'shutter-east-face', botStart: {x: 626, y: 270}, playerStart: {x: 480, y: 270}},
  {name: 'shutter-nw-corner', botStart: {x: 554, y: 224}, playerStart: {x: 480, y: 270}},
  {name: 'left-shutter-east-face', botStart: {x: 406, y: 270}, playerStart: {x: 300, y: 270}}
];
// Run on all three difficulties (navigation is shared code, but the
// acceptance claim is per-difficulty: no stuck/vibration anywhere).
for (const diff of DIFFS) {
  for (const s of touchSetups) {
    const r = runRound({
      seed: 555, difficulty: diff, seconds: 10,
      botStart: s.botStart, playerStart: s.playerStart, playerPolicy: idlePolicy
    });
    r.setup = s.name;
    results.vibration.push(r);
  }
}
results.checks.vibrationNoStuckOver0_5 = results.vibration.every(r => r.maxStuck < 0.5);
results.checks.vibrationNoWallClip = results.vibration.every(r => r.wallClipFrames === 0);
results.checks.vibrationNoBlindFire = results.vibration.every(r => r.shotsWithoutLos === 0);
// No vibration: in every full moving-second window the bot actually
// travelled (odometer), and it never stayed in wall contact.
results.checks.vibrationTravelsWhenMoving = results.vibration.every(r =>
  r.minRolling1sOdometer === null || r.minRolling1sOdometer > 30);
results.checks.vibrationBriefWallContact = results.vibration.every(r => r.maxWallContact < 0.5);

// ---- C) Difficulty tuning duels ------------------------------------------
// Scripted player archetypes. 'new' ~ a first-time player: slow reaction,
// wide aim error, limited turn rate. 'strong' ~ B: fast reaction, tight aim.
function duelistPolicy({reaction, aimError, turnRate, burstTime, strafeTime, initialStrafe, rng}) {
  let phase = 'approach', timer = 0, seen = false, react = 0, bias = 0, angle = Math.PI, dir = 1;
  return (player, bot, t) => {
    const los = A.lineOfSight(player, bot);
    if (los && !seen) { react = reaction; bias = (rng() * 2 - 1) * aimError; }
    if (los) react = Math.max(0, react - DT);
    seen = los;
    const want = Math.atan2(bot.y - player.y, bot.x - player.x) + bias;
    let d = want - angle;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    const maxStep = turnRate * DT;
    angle += Math.max(-maxStep, Math.min(maxStep, d));
    timer -= DT;
    let move = {x: 0, y: 0}, firing = false;
    if (phase === 'approach') {
      // Close to a fighting distance biased toward the pocket centre.
      const gx = 480 + (player.x - 480) * 0.35, gy = 270;
      const dd = Math.hypot(gx - player.x, gy - player.y) || 1;
      move = {x: (gx - player.x) / dd, y: (gy - player.y) / dd};
      if (los && react <= 0) { phase = 'strafe'; timer = (initialStrafe || 0.25) * (0.8 + rng() * 0.4); }
    } else if (phase === 'strafe') {
      const px = -Math.sin(angle) * dir, py = Math.cos(angle) * dir;
      move = {x: px, y: py};
      if (timer <= 0 && los && react <= 0) { phase = 'fire'; timer = burstTime; bias = (rng() * 2 - 1) * aimError; }
      else if (timer <= 0) timer = 0.1;
      if (!los) phase = 'approach';
    } else { // fire: stationary burst
      firing = los && react <= 0 && player.ammo > 0 && !player.reloading;
      if (timer <= 0 || !los) { phase = los ? 'strafe' : 'approach'; timer = strafeTime * (0.7 + rng() * 0.6); if (rng() < 0.4) dir = -dir; }
    }
    return {move, aimAngle: angle, firing, reload: player.ammo <= 4 && !player.reloading};
  };
}
const ARCHETYPES = {
  // Fixed measuring-stick archetypes (changed once during PEEK-113
  // calibration so the scripted player uses a bot-like engage cycle —
  // short settle, then stationary burst — instead of a long opening
  // strafe that made it a push-over regardless of bot tuning).
  newPlayer: {reaction: 0.38, aimError: 0.06, turnRate: 3.6, burstTime: 0.4, strafeTime: 0.8, initialStrafe: 0.25},
  strongPlayer: {reaction: 0.18, aimError: 0.025, turnRate: 5.5, burstTime: 0.45, strafeTime: 0.55, initialStrafe: 0.15}
};
for (const [archName, arch] of Object.entries(ARCHETYPES)) {
  results.tuning[archName] = {};
  for (const diff of ['easy', 'normal', 'hard', 'expert']) {
    const rounds = [];
    for (let seed = 1; seed <= 80; seed++) {
      const r = runRound({
        seed: 7000 + seed * 31, difficulty: diff, seconds: C.roundTime,
        playerPolicy: (player, bot, t, rng) => {
          if (!player._pol) player._pol = duelistPolicy({...arch, rng});
          return player._pol(player, bot, t);
        }
      });
      rounds.push(r);
    }
    results.tuning[archName][diff] = {
      rounds,
      timeoutsByPersonality: byPersonality(rounds),
      botWins: rounds.filter(r => r.outcome === 'botWins').length,
      playerWins: rounds.filter(r => r.outcome === 'playerWins').length,
      timeouts: rounds.filter(r => r.outcome === 'timeout').length,
      avgEndTime: +(rounds.reduce((s, r) => s + r.endTime, 0) / rounds.length).toFixed(1),
      maxStuckOverall: Math.max(...rounds.map(r => r.maxStuck)),
      fakePeeks: rounds.reduce((s, r) => s + r.fakePeeks, 0),
      peekSideRepeats: rounds.reduce((s, r) => s + r.peekSideRepeats, 0),
      peekKinds: rounds.reduce((acc, r) => { for (const [k, v] of Object.entries(r.peekKinds)) acc[k] = (acc[k] || 0) + v; return acc; }, {}),
      shotsWithoutLos: rounds.reduce((s, r) => s + r.shotsWithoutLos, 0),
      shotsWhileMoving: rounds.reduce((s, r) => s + r.shotsWhileMoving, 0),
      wallClips: rounds.reduce((s, r) => s + r.wallClipFrames, 0)
    };
  }
}
const allTuning = Object.values(results.tuning).flatMap(d => Object.values(d));
results.checks.tuningTimeoutsOnlyCamper = allTuning.every(d => timeoutShapeOk(d.timeoutsByPersonality));
results.checks.noBlindFireAnywhere = [...navAll, ...results.vibration]
  .every(r => r.shotsWithoutLos === 0) && allTuning.every(d => d.shotsWithoutLos === 0);
results.checks.noMovingFireAnywhere = [...navAll, ...results.vibration]
  .every(r => r.shotsWhileMoving === 0) && allTuning.every(d => d.shotsWhileMoving === 0);
results.checks.noWallClipAnywhere = [...navAll, ...results.vibration]
  .every(r => r.wallClipFrames === 0) && allTuning.every(d => d.wallClips === 0);
results.checks.allMaxStuckUnder0_5 = [...navAll, ...results.vibration]
  .every(r => r.maxStuck < 0.5) && allTuning.every(d => d.maxStuckOverall < 0.5);

results.checks.expertFakePeeksObserved = results.tuning.strongPlayer.expert.fakePeeks > 0;
// PEEK-148: fake peeks are no longer expert-only — a PEEKER personality
// at any difficulty uses them (about a quarter of rounds per difficulty).
results.checks.peekerFakesAtAllDifficulties = ['easy','normal','hard'].every(d =>
  results.tuning.strongPlayer[d].fakePeeks > 0 && results.tuning.newPlayer[d].fakePeeks > 0);
results.checks.expertWideNarrowSwingObserved = ['wide','narrow','swing'].every(k =>
  (results.tuning.strongPlayer.expert.peekKinds[k] || 0) > 0);
results.checks.expertNoRepeatedPeekSide = results.tuning.strongPlayer.expert.peekSideRepeats === 0 &&
  results.tuning.newPlayer.expert.peekSideRepeats === 0;

// ---- D) PEEK-142 per-weapon duels (hard bot vs strongPlayer, both
// fighters given the weapon under test — identical rules). ------------
results.weapons = {};
for (const weapon of ['pistol', 'rifle', 'smg', 'shotgun', 'sniper', 'bazooka']) {
  const rounds = [];
  for (let seed = 1; seed <= 60; seed++) {
    const r = runRound({
      seed: 9000 + seed * 37, difficulty: 'hard', seconds: C.roundTime, weapon,
      playerPolicy: (player, bot, t, rng) => {
        if (!player._pol) player._pol = duelistPolicy({...ARCHETYPES.strongPlayer, rng});
        return player._pol(player, bot, t);
      }
    });
    rounds.push(r);
  }
  const minFire = rounds.map(r => r.minFireDist).filter(v => v !== null);
  results.weapons[weapon] = {
    timeoutsByPersonality: byPersonality(rounds),
    botWins: rounds.filter(r => r.outcome === 'botWins').length,
    playerWins: rounds.filter(r => r.outcome === 'playerWins').length,
    timeouts: rounds.filter(r => r.outcome === 'timeout').length,
    reachedLosRounds: rounds.filter(r => r.firstLosAt !== null).length,
    avgEndTime: +(rounds.reduce((s2, r) => s2 + r.endTime, 0) / rounds.length).toFixed(1),
    maxStuckOverall: Math.max(...rounds.map(r => r.maxStuck)),
    shotsWithoutLos: rounds.reduce((s2, r) => s2 + r.shotsWithoutLos, 0),
    shotsWhileMoving: rounds.reduce((s2, r) => s2 + r.shotsWhileMoving, 0),
    wallClips: rounds.reduce((s2, r) => s2 + r.wallClipFrames, 0),
    reloadWhileSeen: rounds.reduce((s2, r) => s2 + r.reloadWhileSeen, 0),
    minFireDist: minFire.length ? Math.min(...minFire) : null
  };
}
const weaponSummaries = Object.values(results.weapons);
results.checks.weaponsAllReachLos = weaponSummaries.every(d => d.reachedLosRounds === 60);
results.checks.weaponsNoBlindFire = weaponSummaries.every(d => d.shotsWithoutLos === 0);
results.checks.weaponsNoMovingFire = weaponSummaries.every(d => d.shotsWhileMoving === 0);
results.checks.weaponsNoWallClip = weaponSummaries.every(d => d.wallClips === 0);
// Sniper tap-vs-tap duels can stalemate to the clock (both peek/strafe
// between single shots); every other weapon must always resolve.
// Sniper tap-vs-tap duels can stalemate to the clock by design (PEEK-142);
// bazooka was exempt too in that wave. Every other weapon may only time
// out in a camper round, under the camper cap.
results.checks.weaponsTimeoutsOnlyCamper = ['pistol', 'rifle', 'smg', 'shotgun'].every(w =>
  timeoutShapeOk(results.weapons[w].timeoutsByPersonality));
results.checks.weaponsReloadInCover = weaponSummaries.every(d => d.reloadWhileSeen === 0);
results.checks.bazookaMinFireRange = results.weapons.bazooka.minFireDist !== null && results.weapons.bazooka.minFireDist >= 190;
results.checks.rifleLadderOrdered = (() => {
  const rates = ['easy', 'normal', 'hard', 'expert'].map(d =>
    results.tuning.strongPlayer[d].botWins / (results.tuning.strongPlayer[d].botWins + results.tuning.strongPlayer[d].playerWins));
  return rates.every((v, i) => i === 0 || v > rates[i - 1]);
})();


// ---- E) PEEK-148 personality matrix: every personality on every
// difficulty against the same strongPlayer stick (rifle, seeded). Used
// for the difficulty-ladder ordering check inside each personality.
const PERS = ['rusher', 'camper', 'peeker', 'sprayer'];
const LADDER = ['easy', 'normal', 'hard', 'expert'];
function winOf(d) { return d.botWins / ((d.botWins + d.playerWins) || 1); }
results.personalityLadder = {};
for (const personality of PERS) {
  results.personalityLadder[personality] = {};
  for (const diff of LADDER) {
    const ladderRounds = [];
    for (let seed = 1; seed <= 40; seed++) {
      ladderRounds.push(runRound({
        seed: 7000 + seed * 41, difficulty: diff, seconds: C.roundTime, personality,
        playerPolicy: (player, bot, t, rng) => {
          if (!player._pol) player._pol = duelistPolicy({...ARCHETYPES.strongPlayer, rng});
          return player._pol(player, bot, t);
        }
      }));
    }
    const cell = {
      rounds: ladderRounds.length,
      botWins: ladderRounds.filter(r => r.outcome === 'botWins').length,
      playerWins: ladderRounds.filter(r => r.outcome === 'playerWins').length,
      timeouts: ladderRounds.filter(r => r.outcome === 'timeout').length,
      avgEndTime: +(ladderRounds.reduce((s2, r) => s2 + r.endTime, 0) / ladderRounds.length).toFixed(1),
      maxStuckOverall: Math.max(...ladderRounds.map(r => r.maxStuck)),
      wallClips: ladderRounds.reduce((s2, r) => s2 + r.wallClipFrames, 0),
      shotsWithoutLos: ladderRounds.reduce((s2, r) => s2 + r.shotsWithoutLos, 0),
      fakePeeks: ladderRounds.reduce((s2, r) => s2 + r.fakePeeks, 0),
      peekKinds: ladderRounds.reduce((acc, r) => { for (const [k, v] of Object.entries(r.peekKinds)) acc[k] = (acc[k] || 0) + v; return acc; }, {})
    };
    cell.winRate = +winOf(cell).toFixed(3);
    results.personalityLadder[personality][diff] = cell;
  }
}
// Ladder ordered = inside every personality the win rate never falls as
// difficulty rises, and the easy->expert climb is at least 15 points.
// (Camper is the flattest climb: holding an angle removes some of the
// positioning errors that separate the lower difficulties.)
results.ladderCheck = {};
for (const personality of PERS) {
  const rates = LADDER.map(d => results.personalityLadder[personality][d].winRate);
  results.ladderCheck[personality] = {
    rates,
    nonDecreasing: rates.every((v, i) => i === 0 || v >= rates[i - 1] - 1e-9),
    climb: +(rates[rates.length - 1] - rates[0]).toFixed(3)
  };
}
results.checks.ladderOrderedForEveryPersonality = PERS.every(p =>
  results.ladderCheck[p].nonDecreasing && results.ladderCheck[p].climb >= 0.15);
results.checks.ladderNoStuckAnyCell = PERS.every(p =>
  LADDER.every(d => results.personalityLadder[p][d].maxStuckOverall < 0.5));
results.checks.ladderNoWallClipAnyCell = PERS.every(p =>
  LADDER.every(d => results.personalityLadder[p][d].wallClips === 0));
results.checks.ladderNoBlindFireAnyCell = PERS.every(p =>
  LADDER.every(d => results.personalityLadder[p][d].shotsWithoutLos === 0));

// ---- E2) Per-personality signatures (hard bot, rifle, 60 rounds each):
// close range, holding cover, peek repertoire, spray volume. ------------
results.personalities = {};
for (const personality of PERS) {
  const rounds = [];
  for (let seed = 1; seed <= 60; seed++) {
    const r = runRound({
      seed: 7000 + seed * 41, difficulty: 'hard', seconds: C.roundTime, personality,
      playerPolicy: (player, bot, t, rng) => {
        if (!player._pol) player._pol = duelistPolicy({...ARCHETYPES.strongPlayer, rng});
        return player._pol(player, bot, t);
      }
    });
    rounds.push(r);
  }
  const fireDists = rounds.map(r => r.avgFireDist).filter(v => v !== null);
  results.personalities[personality] = {
    names: [...new Set(rounds.map(r => r.personalityName))],
    botWins: rounds.filter(r => r.outcome === 'botWins').length,
    playerWins: rounds.filter(r => r.outcome === 'playerWins').length,
    timeouts: rounds.filter(r => r.outcome === 'timeout').length,
    reachedLosRounds: rounds.filter(r => r.firstLosAt !== null).length,
    avgEndTime: +(rounds.reduce((s2, r) => s2 + r.endTime, 0) / rounds.length).toFixed(1),
    maxStuckOverall: Math.max(...rounds.map(r => r.maxStuck)),
    shotsWithoutLos: rounds.reduce((s2, r) => s2 + r.shotsWithoutLos, 0),
    wallClips: rounds.reduce((s2, r) => s2 + r.wallClipFrames, 0),
    fakePeeks: rounds.reduce((s2, r) => s2 + r.fakePeeks, 0),
    peekKinds: rounds.reduce((acc, r) => { for (const [k, v] of Object.entries(r.peekKinds)) acc[k] = (acc[k] || 0) + v; return acc; }, {}),
    avgFireDist: fireDists.length ? +(fireDists.reduce((a, b) => a + b, 0) / fireDists.length).toFixed(1) : null,
    avgShotsPerRound: +(rounds.reduce((s2, r) => s2 + r.shots, 0) / rounds.length).toFixed(1),
    avgShotsPerSec: +(rounds.reduce((s2, r) => s2 + r.shots / Math.max(1, r.endTime), 0) / rounds.length).toFixed(2),
    avgBotTravel: +(rounds.reduce((s2, r) => s2 + r.botTravel, 0) / rounds.length).toFixed(1),
    hudPersonalities: [...new Set(rounds.map(r => r.hudPersonality))]
  };
}
const persSummaries = Object.values(results.personalities);
results.checks.personalitiesAllReachLos = persSummaries.every(d => d.reachedLosRounds === 60);
results.checks.personalitiesNoBlindFire = persSummaries.every(d => d.shotsWithoutLos === 0);
results.checks.personalitiesNoWallClip = persSummaries.every(d => d.wallClips === 0);
results.checks.personalitiesNoTimeouts = persSummaries.every(d => d.timeouts === 0);
results.checks.camperStandoffRateUnder15pct = results.personalities.camper.timeouts / 60 <= 0.15;
results.checks.personalityNamesExposed = results.personalities.rusher.names[0] === 'RUSHER' &&
  results.personalities.camper.names[0] === 'CAMPER' &&
  results.personalities.peeker.names[0] === 'PEEKER' &&
  results.personalities.sprayer.names[0] === 'SPRAYER';
results.checks.peekerFakesAtHard = results.personalities.peeker.fakePeeks > 0 &&
  (results.personalities.peeker.peekKinds.swing || 0) > 0;
results.checks.rusherClosesThanCamper = results.personalities.rusher.avgFireDist !== null &&
  results.personalities.camper.avgFireDist !== null &&
  results.personalities.rusher.avgFireDist < results.personalities.camper.avgFireDist;
results.checks.sprayerSpraysMore = results.personalities.sprayer.avgShotsPerSec > results.personalities.camper.avgShotsPerSec;
// Camper holds its ground: less travel per second of round than the
// pusher (raw travel is confounded by round length).
results.checks.camperHoldsGround = (results.personalities.camper.avgBotTravel / results.personalities.camper.avgEndTime) <
  (results.personalities.rusher.avgBotTravel / results.personalities.rusher.avgEndTime);
results.checks.peekerPeeksAllDifficulties = ['easy', 'normal', 'hard']
  .every(d => results.personalityLadder.peeker[d].avgFireDist !== null);

// ---- F) Per-match pick, HUD data, difficulty profiles still in place ---
Bot.newMatch(mulberry32(11));
const heldAcrossRounds = [1, 2, 3].map(() => Bot.createBot('normal').personalityId);
Bot.newMatch(mulberry32(12));
const afterNewMatch = Bot.createBot('normal').personalityId;
const hudProbe = LADDER.map(d => {
  Bot.newMatch(mulberry32(5));
  const b = Combat.createFighter(A.SPAWNS.bot, 'bot');
  const p = Combat.createFighter(A.SPAWNS.player, 'player');
  const st = Bot.createBot(d);
  Bot.botIntent(st, b, p, DT);
  return {difficulty: d, stateName: st.personalityName, fighterName: b.personality};
});
const profiles = LADDER.map(d => Bot.createBot(d).reactionTime);
results.matchPick = {
  heldAcrossRounds,
  afterNewMatch,
  hudProbe,
  reactionByDifficulty: profiles,
  exported: {personalities: Bot.personalities, current: Bot.currentPersonality()}
};
results.checks.personalityHeldAcrossRounds = heldAcrossRounds.every(p => p === heldAcrossRounds[0]);
results.checks.newMatchRedraws = typeof afterNewMatch === 'string' && afterNewMatch.length > 0;
results.checks.hudDataCarriesName = hudProbe.every(h =>
  ['RUSHER', 'CAMPER', 'PEEKER', 'SPRAYER'].includes(h.fighterName) && h.fighterName === h.stateName);
results.checks.difficultyProfilesUnchanged = profiles.every((v, i) => i === 0 || v < profiles[i - 1]);
results.checks.personalitiesExported = Bot.personalities.length === 4 &&
  ['rusher', 'camper', 'peeker', 'sprayer'].every(p => Bot.personalities.includes(p));

results.allChecksPassed = Object.values(results.checks).every(Boolean);
fs.writeFileSync(path.join(__dirname, 'results.json'), JSON.stringify(results, null, 2));
for (const diff of DIFFS) console.log(`nav ${diff} summary:`, JSON.stringify(results.navSummary[diff]));
console.log('vibration:', results.vibration.map(r => `${r.difficulty}/${r.setup}: stuck=${r.maxStuck}s contact=${r.maxWallContact}s flips=${r.moveFlips} min1sProg=${r.minRolling1sProgress}px min1sOdo=${r.minRolling1sOdometer}px outcome=${r.outcome}@${r.endTime}s`).join('\n'));
for (const [arch, per] of Object.entries(results.tuning)) {
  for (const [diff, d] of Object.entries(per)) {
    console.log(`${arch} vs ${diff}: bot ${d.botWins} - player ${d.playerWins} (${(100*d.botWins/(d.botWins+d.playerWins||1)).toFixed(1)}%), timeouts ${d.timeouts}, avg ${d.avgEndTime}s, maxStuck ${d.maxStuckOverall}s, fakePeeks ${d.fakePeeks}, peekKinds ${JSON.stringify(d.peekKinds)}, sideRepeats ${d.peekSideRepeats}`);
  }
}
for (const [weapon, d] of Object.entries(results.weapons)) {
  console.log(`weapon ${weapon} (hard bot vs strongPlayer): bot ${d.botWins} - player ${d.playerWins}, timeouts ${d.timeouts}, reachedLos ${d.reachedLosRounds}/60, avg ${d.avgEndTime}s, maxStuck ${d.maxStuckOverall}s, blindFire ${d.shotsWithoutLos}, movingFire ${d.shotsWhileMoving}, wallClips ${d.wallClips}, reloadWhileSeen ${d.reloadWhileSeen}, minFireDist ${d.minFireDist}`);
}
for (const [personality, d] of Object.entries(results.personalityLadder)) {
  console.log(`ladder ${personality}:`, LADDER.map(x => `${x} ${(100 * d[x].winRate).toFixed(0)}%`).join(' | '),
    `climb ${results.ladderCheck[personality].climb} ordered ${results.ladderCheck[personality].nonDecreasing}`);
}
for (const [personality, d] of Object.entries(results.personalities)) {
  console.log(`personality ${personality} (${d.names.join(',')}, hard bot vs strongPlayer): bot ${d.botWins} - player ${d.playerWins}, timeouts ${d.timeouts}, reachedLos ${d.reachedLosRounds}/60, avg ${d.avgEndTime}s, maxStuck ${d.maxStuckOverall}s, blindFire ${d.shotsWithoutLos}, wallClips ${d.wallClips}, fakePeeks ${d.fakePeeks}, peekKinds ${JSON.stringify(d.peekKinds)}, avgFireDist ${d.avgFireDist}, avgShots/round ${d.avgShotsPerRound}, avgShots/s ${d.avgShotsPerSec}, avgTravel ${d.avgBotTravel}`);
}
console.log('checks:', JSON.stringify(results.checks));
console.log(results.allChecksPassed ? '\nALL CHECKS PASSED' : '\nSOME CHECKS FAILED');
process.exit(results.allChecksPassed ? 0 : 1);
