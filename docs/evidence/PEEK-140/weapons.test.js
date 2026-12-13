const test = require('node:test');
const assert = require('node:assert/strict');
global.window = global;
require('../../../js/config');
require('../../../js/arena');
require('../../../js/combat');
const {createFighter, updateFighter, updateBullets} = PEEK.combat;
const fighter = (x = 100, team = 'player') => createFighter({x, y: 140}, team);
const fire = {firing: true, aimAngle: 0};

for (const [weapon, interval, damage, mag, pellets = 1] of [
  ['pistol', .18, 34, 12], ['rifle', .10, 34, 30], ['smg', .07, 20, 32],
  ['shotgun', .8, 12, 6, 6], ['sniper', 1.2, 100, 5], ['bazooka', 1, 100, 2]
]) {
  test(weapon + ' cadence, capacity, reload and impact', () => {
    const f = fighter(), bullets = [], events = [];
    f.x = 180; f.y = 45;
    const tick = (dt, intent = fire) => updateFighter(f, intent, dt, bullets, events);
    tick(0, {...fire, weapon});
    assert.equal(f.ammo, mag - 1);
    assert.equal(bullets.length, pellets);
    const target = fighter(260, "bot");
    target.y = f.y;
    for (let i = 0; i < 8; i++) updateBullets(bullets, [f, target], .05, events);
    assert.equal(target.hp, 100 - damage * pellets);
    assert.equal(target.alive, damage !== 100);
    assert.equal(f.hp, weapon === 'bazooka' ? 25 : 100);
    for (let i = 1; i < mag; i++) {
      const gap = weapon === "rifle" && i % 10 === 0 ? .6 : interval;
      for (let j = 1; j < Math.round(gap * 100); j++) tick(.01);
      assert.equal(f.ammo, mag - i);
      tick(.01);
      assert.equal(f.ammo, mag - i - 1);
    }
    tick(.01);
    assert.equal(f.reloading, PEEK.config.weapons[weapon].reloadTime);
    assert.ok(f.reloading > 0);
    if (weapon === 'bazooka') assert.ok(f.reloading >= 3);
    while (f.reloading > .05) tick(.05, {});
    tick(.05, {});
    assert.equal(f.ammo, mag);
    assert.equal(events.filter(e => e.type === 'shot').length, mag);
    assert.equal(events.filter(e => e.type === 'reload').length, 1);
    assert.ok(events.every(e => e.weapon === weapon));
  });

  test(weapon + ' repeatable player and bot spray, cone and tap reset', () => {
    function burst(team) {
      const f = fighter(100, team), bullets = [];
      updateFighter(f, {weapon}, 0, [], []);
      for (let i = 0; i < Math.min(9, mag); i++) {
        f.cooldown = 0;
        const cone = f.spread;
        updateFighter(f, fire, .01, bullets, []);
        assert.ok(bullets.slice(-pellets).every(b => Math.abs(b.angle) <= cone));
      }
      const angles = bullets.map(b => b.angle);
      assert.ok(new Set(angles).size > 1);
      for (let i = 0; i < 4; i++) updateFighter(f, {}, .05, [], []);
      assert.equal(f.sequence, 0);
      return angles;
    }
    assert.deepEqual(burst('player'), burst('bot'));
  });
}

test('rocket travels visibly then kills both nearby fighters at wall', () => {
  const f = fighter(190), other = fighter(205, 'bot'), events = [], bullets = [];
  other.y += 25;
  updateFighter(f, {...fire, weapon: 'bazooka'}, 0, bullets, events);
  updateFighter(f, {weapon: 'rifle'}, 0, [], []);
  updateBullets(bullets, [f, other], .05, events);
  assert.equal(bullets[0].x, 209.5);
  assert.equal(f.hp, 100);
  for (let i = 0; i < 3; i++) updateBullets(bullets, [f, other], .05, events);
  assert.equal(bullets.length, 0);
  assert.equal(events.filter(e => e.type === 'rocketBoom').length, 1);
  assert.equal(events.filter(e => e.type === 'death').length, 2);
  assert.ok(events.every(e => e.weapon === 'bazooka'));
});

test('default rifle, movement penalty, stopping, tap and magazine persistence', () => {
  const f = fighter(), bullets = [];
  const tick = intent => updateFighter(f, intent, .05, bullets, []);
  assert.equal(f.weapon, 'rifle');
  tick({...fire, move: {x: 1, y: 0}});
  const moving = f.spread;
  tick(fire);
  assert.ok(f.spread < moving);
  tick(fire);
  assert.notEqual(bullets[1].angle, 0);
  for (let i = 0; i < 4; i++) tick({});
  tick(fire);
  assert.equal(bullets[2].angle, 0);
  tick({weapon: 'pistol'});
  tick({weapon: 'rifle'});
  assert.equal(f.ammo, 27);
});
