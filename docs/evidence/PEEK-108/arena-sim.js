'use strict';
// PEEK-108 probe: real arena + real combat + real bot, scripted human-ish player.
// Run from the repo root: node docs/evidence/PEEK-108/arena-sim.js
global.window = global;
require('../../../js/config');
require('../../../js/arena');
require('../../../js/combat');
require('../../../js/bot');
const {config: C, arena: A, combat: Combat, bot: Bot} = global.PEEK;

function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

function run(seed, difficulty) {
  const rnd = mulberry32(seed);
  const oldRandom = Math.random;
  Math.random = rnd; // seeds combat bullet spread too
  const DT = 1 / 60;
  const state = Bot.createBot(difficulty, {rng: rnd});
  const bot = Combat.createFighter(A.SPAWNS.bot, 'bot');
  const player = Combat.createFighter(A.SPAWNS.player, 'player');
  const bullets = [], events = [];
  let losStart = -1, strafeSign = rnd() < 0.5 ? 1 : -1, nextFlip = 0;
  let maxStuck = 0, stuck = 0, badLos = 0, badMoving = 0;
  let result = 'timeout', t = 0;
  for (let i = 0; i * DT < C.roundTime; i++) {
    t = i * DT;
    const los = A.lineOfSight(player, bot);
    const aim = Math.atan2(bot.y - player.y, bot.x - player.x);
    const cycle = t % 1.3;
    if (los && losStart < 0) losStart = t;
    if (!los) losStart = -1;
    const ready = los && losStart >= 0 && t - losStart > 0.3;
    const firing = ready && cycle > 0.5 && player.ammo > 0 && !player.reloading;
    if (t > nextFlip) { strafeSign = -strafeSign; nextFlip = t + 1.1; }
    const strafe = {x: -Math.sin(aim) * strafeSign, y: Math.cos(aim) * strafeSign};
    const wantMove = firing ? {x: 0, y: 0} : strafe;
    const pIntent = {
      move: wantMove, aimAngle: aim + (rnd() * 2 - 1) * 0.02,
      firing, reload: player.ammo <= 4 && !player.reloading
    };

    const bIntent = Bot.botIntent(state, bot, player, DT);
    if (bIntent.firing) {
      if (!A.lineOfSight(bot, player)) badLos++;
      if (bIntent.move.x !== 0 || bIntent.move.y !== 0) badMoving++;
    }

    const beforeX = bot.x, beforeY = bot.y;
    Combat.updateFighter(bot, bIntent, DT, bullets, events);
    Combat.updateFighter(player, pIntent, DT, bullets, events);
    Combat.updateBullets(bullets, [bot, player], DT, events);

    const moved = Math.hypot(bot.x - beforeX, bot.y - beforeY);
    const wanted = Math.hypot(bIntent.move.x, bIntent.move.y);
    if (wanted > 0.3 && moved < (C.botSpeed * DT) * 0.25) { stuck += DT; maxStuck = Math.max(maxStuck, stuck); }
    else stuck = 0;

    if (!player.alive) { result = 'botWins'; break; }
    if (!bot.alive) { result = 'playerWins'; break; }
  }
  Math.random = oldRandom;
  return {seed, difficulty, result, t: +t.toFixed(1), botHp: bot.hp, playerHp: player.hp,
          maxStuck: +maxStuck.toFixed(2), badLos, badMoving, hits: events.filter(e => e.type === 'hit').length};
}

const out = {normal: [], easy: [], hard: []};
for (let seed = 1; seed <= 20; seed++) out.normal.push(run(seed, 'normal'));
for (let seed = 101; seed <= 110; seed++) out.easy.push(run(seed, 'easy'));
for (let seed = 201; seed <= 210; seed++) out.hard.push(run(seed, 'hard'));

for (const [diff, runs] of Object.entries(out)) {
  const wins = runs.filter(r => r.result === 'playerWins').length;
  const botWins = runs.filter(r => r.result === 'botWins').length;
  const timeouts = runs.filter(r => r.result === 'timeout').length;
  console.log(`${diff}: playerWins=${wins} botWins=${botWins} timeouts=${timeouts} ` +
    `maxStuck=${Math.max(...runs.map(r => r.maxStuck))}s ` +
    `badLos=${runs.reduce((n, r) => n + r.badLos, 0)} badMoving=${runs.reduce((n, r) => n + r.badMoving, 0)} ` +
    `duration=${Math.min(...runs.map(r => r.t))}..${Math.max(...runs.map(r => r.t))}s`);
  console.log('  ' + runs.map(r => `${r.result[0]}${r.result === 'playerWins' ? 'P' : r.result === 'botWins' ? 'B' : 'T'}@${r.t}s`).join(' '));
}
console.log(JSON.stringify(out));
