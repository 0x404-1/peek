const test = require('node:test');
const assert = require('node:assert/strict');
global.window = global;
for (const name of ['config', 'arena', 'input', 'combat', 'hud']) require('../../../js/' + name);
const {input, combat, hud, arena} = PEEK;

function duel(auto, weapon = 'rifle') {
  if (input.autoFire !== auto) input.toggleAutoFire();
  const player = combat.createFighter({x: 180, y: 45}, 'player', weapon);
  const bot = combat.createFighter({x: 260, y: 45}, 'bot', weapon);
  const shots = [];
  function tick(dt = .01, firing = !auto, aimAngle = 0) {
    combat.updateFighter(player, {aimAngle, firing}, dt, shots, []);
  }
  return {player, bot, shots, tick};
}

test('title defaults off, persists through reset, pause switches without resuming', () => {
  assert.equal(input.autoFire, false);
  assert.equal(hud.titleChoice(800, 48), undefined);
  input.reset();
  assert.equal(input.autoFire, true);
  assert.equal(hud.menuChoice('paused', 480, 428), 'toggleAutoFire');
  assert.equal(input.autoFire, false);
});

test('manual requires trigger and can shoot at empty space', () => {
  const {shots, tick} = duel(false);
  tick(.01, false);
  assert.equal(shots.length, 0);
  tick(.01, true, Math.PI);
  assert.equal(shots.length, 1);
});

test('auto requires living target ahead and inside aim ray even with trigger held', () => {
  const {shots, bot, tick} = duel(true);
  tick(.01, true, Math.PI);
  tick(.01, true, .21);
  bot.alive = false;
  tick();
  assert.equal(shots.length, 0);
  bot.alive = true;
  tick(.01, false, .19);
  assert.equal(shots.length, 1);
});

test('wall and corner block auto until exposed', () => {
  const {player, bot, tick, shots} = duel(true);
  player.y = bot.y = 140;
  bot.x = 330;
  assert.equal(arena.lineOfSight(player, bot), false);
  tick(.01, true);
  player.y = bot.y = 108;
  assert.equal(arena.lineOfSight(player, bot), true);
  tick(.01, true, .08);
  assert.equal(shots.length, 0);
  tick();
  assert.equal(shots.length, 1);
});

test('spawn and reload use scaled capacity only for auto player', () => {
  for (const [name, manual, auto] of [['rifle',30,20], ['pistol',12,8], ['smg',32,21],
    ['shotgun',6,4], ['sniper',5,3], ['bazooka',2,2]]) {
    const {player, bot, tick} = duel(true, name);
    assert.equal(player.ammo, auto);
    assert.equal(bot.ammo, manual);
    player.ammo = 0;
    tick();
    assert.ok(player.reloading);
    for (let i = 0; i < 70 && player.reloading; i++) tick(.05, false, Math.PI);
    assert.equal(player.ammo, auto);
  }
});

test('pause preference changes clamp loaded ammo without free refills', () => {
  const {player, tick} = duel(false);
  input.toggleAutoFire();
  tick(.01, false, Math.PI);
  assert.equal(player.ammo, 20);
  input.toggleAutoFire();
  tick(.01, false);
  assert.equal(player.ammo, 20);
  assert.equal(player.capacity, 30);
});

for (const auto of [false, true]) {
  test((auto ? 'auto' : 'manual') + ' ten shots, visible lock for 600 ms, then repeat', () => {
    const {shots, tick, player, bot} = duel(auto);
    for (let i = 0; i <= 90; i++) tick();
    assert.equal(shots.length, 10);
    assert.equal(player.burstPause, .6);
    const labels = [];
    const ctx = new Proxy({fillText: label => labels.push(label)}, {
      get: (obj, key) => obj[key] ?? (() => {})
    });
    hud.draw(ctx, {phase: 'play', player, bot, score: {player:0, bot:0},
      difficulty: 'normal', timer: 45});
    assert.ok(labels.includes('BURST PAUSE'));
    for (let i = 0; i < 59; i++) tick();
    assert.equal(shots.length, 10);
    tick();
    assert.equal(shots.length, 11);
    for (let i = 0; i < 90; i++) tick();
    assert.equal(shots.length, 20);
    assert.equal(player.burstPause, .6);
  });
}

test('release before cap starts a fresh manual burst', () => {
  const {tick, shots} = duel(false);
  for (let i = 0; i <= 80; i++) tick();
  tick(.05, false);
  for (let i = 0; i < 20; i++) tick();
  assert.equal(shots.length, 11);
});
