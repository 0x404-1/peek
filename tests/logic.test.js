// PEEK-111 — integration logic tests (node --test tests/logic.test.js).
//
// Loads the REAL js/config.js, js/arena.js, js/combat.js and js/bot.js in
// index.html script order against a window.PEEK shim (same loader style as
// the PEEK-101 evidence tests). No stubs: arena collision/LOS/raycasts,
// combat recoil/bullets and the bot's Intent production are all exercised
// as shipped. Assertions are bound/invariant based where the shipped code
// uses Math.random (bullet spread), exact where the contract is exact.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

global.window = global;
require('../js/config');
require('../js/arena');
require('../js/combat');
require('../js/bot');

const {config: C, arena: A, combat: Combat, bot: Bot} = global.PEEK;
const DT = 1 / 60;
const EPS = 1e-9;

assert.ok(C && A && Combat && Bot, 'config/arena/combat/bot all loaded');

const stationary = (aimAngle = 0) => ({move: {x: 0, y: 0}, aimAngle, firing: false, reload: false});

// Fire exactly one shot from a fighter whose cooldown we clear by hand, so
// spread increments are observed per shot rather than per frame tick.
function oneShot(f, intent, bullets, events) {
  f.cooldown = 0;
  const before = bullets.length;
  Combat.updateFighter(f, intent, DT, bullets, events);
  assert.equal(bullets.length, before + 1, 'expected exactly one bullet spawned');
  return bullets[bullets.length - 1];
}

test('frozen config values match the board contract', () => {
  assert.deepEqual(
    {W: C.W, H: C.H, playerSpeed: C.playerSpeed, botSpeed: C.botSpeed, radius: C.radius,
     hp: C.hp, damage: C.damage, mag: C.mag, reloadTime: C.reloadTime,
     fireInterval: C.fireInterval, bulletSpeed: C.bulletSpeed, roundTime: C.roundTime,
     winRounds: C.winRounds},
    {W: 960, H: 540, playerSpeed: 210, botSpeed: 200, radius: 16, hp: 100, damage: 34,
     mag: 30, reloadTime: 1.4, fireInterval: 0.13, bulletSpeed: 720, roundTime: 45, winRounds: 5});
});

test('recoil: base spread, stationary spray, moving spray, cap', () => {
  const bullets = [], events = [];
  const f = Combat.createFighter({x: 480, y: 270}, 'player');
  assert.equal(f.spread, 0.01, 'base spread on a fresh fighter');

  // First stationary shot: bullet within the base cone, spread +0.035.
  let b = oneShot(f, {move: {x: 0, y: 0}, aimAngle: 0, firing: true}, bullets, events);
  assert.ok(Math.abs(b.angle) <= 0.01 + EPS, `first bullet angle ${b.angle} outside base cone`);
  assert.ok(Math.abs(f.spread - 0.045) < 1e-9, `spread after 1 shot ${f.spread}`);

  // Each further stationary shot: +0.035, bullet inside the pre-shot cone.
  for (const expected of [0.08, 0.115]) {
    const pre = f.spread;
    b = oneShot(f, {move: {x: 0, y: 0}, aimAngle: 0, firing: true}, bullets, events);
    assert.ok(Math.abs(b.angle) <= pre + EPS, `bullet ${b.angle} outside cone ±${pre}`);
    assert.ok(Math.abs(f.spread - expected) < 1e-9, `spread ${f.spread} != ${expected}`);
  }

  // Moving while firing: +0.035 shot +0.02 movement = +0.055 per shot.
  const mp = Combat.createFighter({x: 480, y: 270}, 'player');
  oneShot(mp, {move: {x: 1, y: 0}, aimAngle: 0, firing: true}, bullets, events);
  assert.ok(Math.abs(mp.spread - 0.065) < 1e-9, `moving spread ${mp.spread}`);
  oneShot(mp, {move: {x: 1, y: 0}, aimAngle: 0, firing: true}, bullets, events);
  assert.ok(Math.abs(mp.spread - 0.12) < 1e-9, `moving spread ${mp.spread}`);

  // Spray is capped at 0.22 rad no matter how long the burst.
  mp.spread = 0.21;
  oneShot(mp, {move: {x: 1, y: 0}, aimAngle: 0, firing: true}, bullets, events);
  assert.equal(mp.spread, 0.22, 'spread capped at 0.22');
  oneShot(mp, {move: {x: 1, y: 0}, aimAngle: 0, firing: true}, bullets, events);
  assert.equal(mp.spread, 0.22, 'spread stays capped');
});

test('recoil recovery: 0.35/s moving, 0.6/s standing still, floor at base', () => {
  const bullets = [], events = [];
  const f = Combat.createFighter({x: 480, y: 270}, 'player');

  f.spread = 0.2;
  Combat.updateFighter(f, {move: {x: 1, y: 0}, aimAngle: 0, firing: false}, 0.1, bullets, events);
  assert.ok(Math.abs(f.spread - (0.2 - 0.035)) < 1e-9, `moving recovery ${f.spread}`);

  f.spread = 0.2;
  Combat.updateFighter(f, stationary(), 0.1, bullets, events);
  assert.ok(Math.abs(f.spread - (0.2 - 0.06)) < 1e-9, `standing recovery ${f.spread}`);

  // Standing still recovers strictly faster than moving.
  const still = Combat.createFighter({x: 480, y: 270}, 'player');
  const moving = Combat.createFighter({x: 480, y: 270}, 'player');
  still.spread = moving.spread = 0.2;
  Combat.updateFighter(still, stationary(), 0.5, bullets, events);
  Combat.updateFighter(moving, {move: {x: 1, y: 0}, aimAngle: 0, firing: false}, 0.5, bullets, events);
  assert.ok(still.spread < moving.spread, 'still recovery faster than moving recovery');

  // Recovery never goes below the 0.01 base.
  f.spread = 0.05;
  for (let i = 0; i < 40; i++) Combat.updateFighter(f, stationary(), DT, bullets, events);
  assert.equal(f.spread, 0.01, 'spread floors at base 0.01');
});

test('bullets stop at walls and cannot hit a target behind them', () => {
  // Wall #5 of the real arena is {x:230, y:110, w:60, h:60}; shoot east
  // along y=140 from x=150 with a target standing behind the wall.
  const wall = A.WALLS.find(w => w.x === 230 && w.y === 110);
  assert.ok(wall, 'expected arena wall fixture present');
  assert.equal(A.rayHitWall({x: 150, y: 140}, 0, 1000), wall.x - 150);
  assert.equal(A.lineOfSight({x: 150, y: 140}, {x: 350, y: 140}), false);

  const target = Combat.createFighter({x: 350, y: 140}, 'bot');
  const bullets = [{x: 150, y: 140, angle: 0, team: 'player'}];
  const events = [];
  for (let i = 0; i < 30 && bullets.length; i++) {
    Combat.updateBullets(bullets, [target], 0.05, events); // 36 units/step
    if (bullets.length) {
      assert.ok(bullets[0].x <= wall.x + EPS,
        `bullet penetrated wall: x=${bullets[0].x} > ${wall.x}`);
    }
  }
  assert.equal(bullets.length, 0, 'bullet consumed by the wall');
  assert.equal(target.hp, C.hp, 'target behind wall takes no damage');
  assert.equal(target.alive, true);
  const wallEvents = events.filter(e => e.type === 'wall');
  assert.equal(wallEvents.length, 1, 'exactly one wall impact event');
  assert.ok(Math.abs(wallEvents[0].x - wall.x) < 1e-6, 'impact clamped at wall face');
  assert.ok(Math.abs(wallEvents[0].y - 140) < 1e-6);

  // Control: the same shot with a clear lane does travel and hit for
  // exactly config.damage (proves the stop above is the wall, not the gun).
  const openTarget = Combat.createFighter({x: 350, y: 140}, 'bot');
  const openBullets = [{x: 150, y: 140, angle: 0, team: 'player'}];
  const openEvents = [];
  // Temporarily shoot along the open lane instead (y=270 has no walls).
  openTarget.x = 350; openTarget.y = 270;
  openBullets[0].y = 270;
  for (let i = 0; i < 30 && openBullets.length; i++) {
    Combat.updateBullets(openBullets, [openTarget], 0.05, openEvents);
  }
  assert.equal(openBullets.length, 0);
  assert.equal(openTarget.hp, C.hp - C.damage, 'clear-lane hit deals config damage');
  assert.deepEqual(openEvents.map(e => e.type), ['hit']);
});

test('bot never fires without line of sight (static occluded setup)', () => {
  // Bot above the top-centre crate {430,150,100,70}, player below it:
  // fighters are held static here (only botIntent is driven), so LOS
  // stays false for the whole probe.
  const bot = Combat.createFighter({x: 480, y: 120}, 'bot');
  const player = Combat.createFighter({x: 480, y: 260}, 'player');
  assert.equal(A.lineOfSight(bot, player), false, 'fixture must be occluded');

  const state = Bot.createBot('normal');
  let firingFrames = 0;
  for (let i = 0; i < 240; i++) { // 4 simulated seconds
    const intent = Bot.botIntent(state, bot, player, DT);
    assert.equal(intent.firing, false, `bot fired without LOS at frame ${i}`);
    if (intent.firing) firingFrames++;
    assert.equal(state.seen, false);
    assert.notEqual(state.mode, 'engage', 'bot must not engage an unseen player');
  }
  assert.equal(firingFrames, 0);
});

test('bot fires only with LOS and never moves while firing (live loop)', () => {
  // Full combat loop on the real arena: occluded start behind the centre
  // crate, then the player steps into the open lane where the bot must
  // eventually engage — every firing frame is checked against live LOS.
  const bot = Combat.createFighter(A.SPAWNS.bot, 'bot');
  const player = Combat.createFighter(A.SPAWNS.player, 'player');
  const state = Bot.createBot('normal');
  const bullets = [], events = [];
  let occludedFrames = 0, firingFrames = 0, firstFireAt = -1;

  for (let i = 0; i < 60 * 30; i++) {
    const t = i * DT;
    // Phase 1 (0–3s): player hidden just west of the top-left peek wall.
    // Phase 2 (3s+): player in the open lane at its spawn.
    if (t < 3) { player.x = 100; player.y = 65; }
    else { player.x = A.SPAWNS.player.x; player.y = A.SPAWNS.player.y; }
    player.vx = 0; player.vy = 0;

    const los = A.lineOfSight(bot, player);
    if (!los) occludedFrames++;
    const intent = Bot.botIntent(state, bot, player, DT);

    assert.ok(Math.hypot(intent.move.x, intent.move.y) <= 1 + 1e-9,
      'bot move normalized or zero');
    if (intent.firing) {
      firingFrames++;
      if (firstFireAt < 0) firstFireAt = t;
      assert.ok(los, `bot fired without LOS at t=${t.toFixed(2)}`);
      assert.equal(intent.move.x, 0, 'bot move.x nonzero while firing');
      assert.equal(intent.move.y, 0, 'bot move.y nonzero while firing');
    }

    Combat.updateFighter(bot, intent, DT, bullets, events);
    Combat.updateFighter(player, stationary(), DT, bullets, events);
    Combat.updateBullets(bullets, [bot, player], DT, events);
    if (!player.alive || !bot.alive) break;
  }

  assert.ok(occludedFrames > 60, `probe must actually cover occlusion (${occludedFrames} frames)`);
  assert.ok(firingFrames > 0, 'bot fires when it legitimately has LOS (non-vacuous)');
  assert.ok(firstFireAt >= 3, 'no firing during the occluded phase');
});

// A scripted round: real bot Intent + combat on the real arena at a fixed
// step, ending on a death or on the round timer — mirroring main.js rules
// (roundTime cap, dt capped at 0.05).
function runScriptedRound({playerPolicy, maxSeconds = C.roundTime, onFrame} = {}) {
  const botState = Bot.createBot('normal');
  const bot = Combat.createFighter(A.SPAWNS.bot, 'bot');
  const player = Combat.createFighter(A.SPAWNS.player, 'player');
  const bullets = [], events = [];
  let result = 'timeout';
  let elapsed = 0;

  for (let i = 0; i * DT < maxSeconds; i++) {
    elapsed = (i + 1) * DT;
    if (onFrame) onFrame({bot, player, t: i * DT});
    const intent = Bot.botIntent(botState, bot, player, DT);
    if (intent.firing) {
      assert.ok(A.lineOfSight(bot, player), 'bot fired without LOS during round');
      assert.equal(intent.move.x, 0, 'bot moved while firing during round');
      assert.equal(intent.move.y, 0, 'bot moved while firing during round');
    }
    Combat.updateFighter(bot, intent, DT, bullets, events);
    Combat.updateFighter(player, playerPolicy(player, bot, i * DT), DT, bullets, events);
    Combat.updateBullets(bullets, [bot, player], DT, events);
    if (!player.alive) { result = 'botWins'; break; }
    if (!bot.alive) { result = 'playerWins'; break; }
  }
  return {result, elapsed, bot, player, events};
}

test('scripted round ends by death (open lane duel)', () => {
  // Player holds the lane and fires aimed stationary bursts; the bot
  // closes in along its patrol. One of them must die well within the timer.
  const policy = (player, bot, t) => {
    const cycle = t % 1.1;
    const aim = Math.atan2(bot.y - player.y, bot.x - player.x);
    const los = A.lineOfSight(player, bot);
    const firing = los && cycle > 0.65 && player.ammo > 0 && !player.reloading;
    const s = firing ? 0 : 1;
    return {
      move: {x: -Math.sin(aim) * s, y: Math.cos(aim) * s},
      aimAngle: aim, firing,
      reload: player.ammo <= 4 && !player.reloading
    };
  };

  const r = runScriptedRound({playerPolicy: policy});
  assert.ok(r.result === 'botWins' || r.result === 'playerWins',
    `round must end by death, got ${r.result} after ${r.elapsed.toFixed(1)}s`);
  assert.ok(r.elapsed < C.roundTime, 'death arrives inside the round timer');
  const dead = r.result === 'botWins' ? r.player : r.bot;
  const alive = r.result === 'botWins' ? r.bot : r.player;
  assert.equal(dead.alive, false);
  assert.equal(dead.hp, 0);
  assert.equal(alive.alive, true);
  assert.ok(r.events.some(e => e.type === 'death'), 'death event emitted');
  assert.ok(r.events.filter(e => e.type === 'hit').length >= 3,
    'lethal damage arrived over multiple hits (34 dmg x3 kills)');
});

test('scripted round ends by timeout when the bot never sees the player', () => {
  // Evasive scripted player: mirrored across the top-centre crate centre
  // (480,185) from the bot every frame, so the segment bot->player always
  // passes through that crate and LOS stays false. The bot patrols, peeks
  // and hunts (memory) but can never legitimately fire; the round must
  // therefore run to the timer with both fighters alive.
  const mirror = ({bot, player}) => {
    player.x = Math.min(C.W - C.radius, Math.max(C.radius, 960 - bot.x));
    player.y = Math.min(C.H - C.radius, Math.max(C.radius, 370 - bot.y));
    A.collideCircle(player, C.radius);
  };
  const idle = stationary();

  const r = runScriptedRound({
    playerPolicy: () => idle,
    onFrame: mirror
  });

  assert.equal(r.result, 'timeout', `expected timeout, got ${r.result}`);
  assert.ok(r.elapsed >= C.roundTime - DT, `round ran the full timer (${r.elapsed}s)`);
  assert.equal(r.bot.alive, true);
  assert.equal(r.player.alive, true);
  assert.equal(r.bot.hp, C.hp, 'bot took no damage from an unseen player');
  assert.equal(r.player.hp, C.hp, 'bot dealt no damage without LOS');
  assert.equal(r.events.filter(e => e.type === 'hit').length, 0);
});
