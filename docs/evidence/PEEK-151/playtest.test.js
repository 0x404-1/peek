const test = require('node:test');
const assert = require('node:assert/strict');
global.window = global;
for (const name of ['config','arena','input','combat','hud']) require('../../../js/' + name);
const {config, combat, hud} = PEEK;

test('rocket advances 390 units/s across frames and retains splash radii', () => {
  const w = config.weapons.bazooka;
  assert.deepEqual([w.damage, w.lethalRadius, w.splashRadius], [100, 48, 112]);
  const f = combat.createFighter({x:180, y:45}, 'player', 'bazooka');
  const shots = [];
  combat.updateFighter(f, {aimAngle:0, firing:true}, 0, shots, []);
  for (let i = 1; i <= 12; i++) {
    combat.updateBullets(shots, [f], 1/60, []);
    assert.equal(shots.length, 1);
    assert.equal(shots[0].x, 180 + 390 * i/60);
  }
  assert.ok(w.speed < config.bulletSpeed);
});

test('sniper retains 100 damage on unobstructed impact', () => {
  const f = combat.createFighter({x:180, y:45}, 'player', 'sniper');
  const bot = combat.createFighter({x:260, y:45}, 'bot');
  const shots = [];
  assert.equal(config.weapons.sniper.damage, 100);
  combat.updateFighter(f, {aimAngle:0, firing:true}, 0, shots, []);
  for (let i = 0; i < 2; i++) combat.updateBullets(shots, [f, bot], .05, []);
  assert.equal(bot.hp, 0);
  assert.equal(bot.alive, false);
});

function render(change = {}) {
  const player = combat.createFighter({x:180, y:140}, 'player', 'sniper');
  const bot = combat.createFighter({x:340, y:140}, 'bot', 'sniper');
  Object.assign(player, change);
  const lines = [];
  const ctx = new Proxy({
    moveTo(x,y) { this.start = [x,y]; },
    lineTo(x,y) { this.end = [x,y]; },
    stroke() { if (this.lineWidth === 1.6) lines.push([...this.start, ...this.end]); }
  }, {get: (obj, key) => obj[key] ?? (() => {})});
  hud.draw(ctx, {phase:'play', player, bot, score:{player:0,bot:0}, difficulty:'easy', timer:45});
  return lines;
}

test('opposing lines end on opposite faces of the first Yard wall', () => {
  assert.deepEqual(render(), [[213,140,230,140], [307,140,290,140]]);
});

test('oblique centre line ends exactly at wall, clear line ends at arena boundary', () => {
  const [x,y,endX,endY] = render({angle:Math.atan(.2)})[0];
  assert.ok(Math.abs(y - 140 - .2*(x - 180)) < 1e-8);
  assert.equal(endX, 230);
  assert.equal(endY, 150);
  assert.deepEqual(render({angle:-Math.PI/2})[0], [180,107,180,0]);
});

test('no beam through nearby cover, during reload or with rifle', () => {
  for (const state of [{x:210}, {reloading:1}, {weapon:'rifle'}]) {
    assert.deepEqual(render(state), [[307,140,290,140]]);
  }
});
