/* PEEK-147 evidence — arena declutter + wall materials (wallbang & doors).
 * Loads the REAL js/config.js, js/arena.js, js/combat.js and js/hud.js.
 * No stubs beyond audio/input shims (hud.js reads P.input at load).
 * Layout expectations: yard 14 -> 10 walls, hall 13 -> 11; sight and
 * movement semantics are unchanged (every wall blocks LOS/rays/motion);
 * materials only change bullet behavior. */
/* IMPORTANT: arena.js attaches to globalThis.PEEK while config/combat/hud
 * attach to window.PEEK — unify the two roots so everything lands on ONE PEEK. */
global.window = globalThis;
require('../../../js/config.js');
global.window.PEEK.audio = { play() {} };
global.window.PEEK.input = { sticks: {} };
require('../../../js/arena.js');
require('../../../js/combat.js');
require('../../../js/hud.js');

const { config: C, arena: A, combat: Combat, hud } = global.window.PEEK;
const test = require('node:test');
const assert = require('node:assert');

const EPS = 1e-6;
const R = 16;                                   // fighter radius

function fresh(name) { A.setMap(name); A.restoreDoors(); return A.mapName(); }
function door(mapX, mapY) {                     // find a door by its rect corner
  return A.WALLS.find(w => A.materialOf(w) === 'door' && w.x === mapX && w.y === mapY);
}
function shoot(from, angle, weapon, fighters = []) {
  const bullets = [{ x: from.x, y: from.y, angle, team: 'player', weapon }];
  const events = [];
  for (let i = 0; i < 80 && bullets.length; i++) {
    Combat.updateBullets(bullets, fighters, 0.05, events);
  }
  return events;
}
function distRect(p, w) {
  const dx = Math.max(w.x - p.x, 0, p.x - (w.x + w.w));
  const dy = Math.max(w.y - p.y, 0, p.y - (w.y + w.h));
  return Math.hypot(dx, dy);
}

/* ---------- declutter ---------- */

test('declutter: yard drops 14 -> 10 walls (mid crates + side peeks gone)', () => {
  fresh('yard');
  assert.equal(A.WALLS.length, 10);
  const key = w => `${w.x},${w.y},${w.w},${w.h}`;
  const gone = ['230,370,60,60', '670,110,60,60', '336,60,24,90', '600,390,24,90'];
  for (const g of gone) assert.ok(!A.WALLS.some(w => key(w) === g), `removed ${g}`);
  for (const keep of ['140,0,24,130', '796,410,24,130', '230,110,60,60',
    '430,150,100,70', '430,320,100,70', '350,240,40,60', '570,240,40,60']) {
    assert.ok(A.WALLS.some(w => key(w) === keep), `kept ${keep}`);
  }
});

test('declutter: hall drops 13 -> 11 walls (two mid crates gone)', () => {
  fresh('hall');
  assert.equal(A.WALLS.length, 11);
  const key = w => `${w.x},${w.y},${w.w},${w.h}`;
  for (const g of ['240,300,60,60', '660,180,60,60']) {
    assert.ok(!A.WALLS.some(w => key(w) === g), `removed ${g}`);
  }
  for (const keep of ['410,235,140,70', '430,120,60,70', '470,350,60,70',
    '200,60,24,90', '736,390,24,90', '240,180,60,60']) {
    assert.ok(A.WALLS.some(w => key(w) === keep), `kept ${keep}`);
  }
});

test('materials: concrete/metal/wood/door all in use, mirrored fairly, doors carry hp', () => {
  for (const name of A.maps()) {
    fresh(name);
    const mats = A.WALLS.map(w => A.materialOf(w));
    for (const m of mats) assert.ok(['concrete', 'metal', 'wood', 'door'].includes(m), `typed: ${m}`);
    assert.ok(mats.includes('wood'), `${name} has wooden (wallbang) cover`);
    assert.ok(mats.includes('door'), `${name} has breakable doors`);
    assert.ok(mats.includes('metal'), `${name} has metal spawn covers`);
    for (const w of A.WALLS) {              // 180-degree mirror keeps the material
      const mx = A.W - w.x - w.w, my = A.H - w.y - w.h;
      const twin = A.WALLS.find(v => v.x === mx && v.y === my && v.w === w.w && v.h === w.h);
      assert.ok(twin, `${name}: every wall has its mirror`);
      assert.equal(A.materialOf(twin), A.materialOf(w), `${name}: mirrored material`);
    }
    for (const w of A.WALLS) {
      if (A.materialOf(w) === 'door') {
        assert.equal(w.hp, 100);
        assert.equal(w.maxHp, 100);
      }
    }
  }
});

/* ---------- waypoint validity (both maps) ---------- */

test('bot waypoints valid on both maps: clear, unique, LOS-connected to both spawns', () => {
  for (const name of A.maps()) {
    fresh(name);
    const nodes = [A.SPAWNS.player, A.SPAWNS.bot, ...A.WAYPOINTS];
    for (const p of A.WAYPOINTS) {
      assert.ok(p.x >= R && p.x <= A.W - R && p.y >= R && p.y <= A.H - R, `${name} wp in bounds`);
      for (const w of A.WALLS) assert.ok(distRect(p, w) >= R, `${name} wp ${p.x},${p.y} clear of walls`);
    }
    assert.equal(new Set(A.WAYPOINTS.map(p => `${p.x},${p.y}`)).size, A.WAYPOINTS.length,
      `${name} no duplicate waypoints`);
    // BFS over centre-line LOS: every node must reach both spawns.
    const seen = new Set([0]);
    const queue = [0];
    while (queue.length) {
      const i = queue.pop();
      nodes.forEach((q, j) => {
        if (!seen.has(j) && A.lineOfSight(nodes[i], q)) { seen.add(j); queue.push(j); }
      });
    }
    assert.equal(seen.size, nodes.length, `${name}: waypoint graph LOS-connected spawn-to-spawn`);
  }
});

/* ---------- doors: blocking, breaking, restoring ---------- */

test('yard: doors block the lane; breaking both opens the straight sight', () => {
  fresh('yard');
  assert.equal(A.lineOfSight(A.SPAWNS.player, A.SPAWNS.bot), false, 'spawn LOS blocked by doors');
  assert.equal(A.rayHitWall({ x: 80, y: 270 }, 0, 5000), 270, 'lane ray stops at left door (x=350)');
  assert.equal(A.damageWall(door(350, 240), 100), 'broken');
  assert.equal(A.damageWall(door(570, 240), 100), 'broken');
  assert.equal(A.lineOfSight(A.SPAWNS.player, A.SPAWNS.bot), true, 'doors open the lane (new angle)');
  assert.equal(A.rayHitWall({ x: 80, y: 270 }, 0, 5000), Infinity, 'nothing stops the lane ray now');
});

test('hall: breaking a door opens a fresh vertical cut-through', () => {
  fresh('hall');
  const top = door(430, 120);
  assert.equal(A.lineOfSight({ x: 480, y: 210 }, { x: 480, y: 80 }), false, 'door blocks the cut');
  assert.equal(A.damageWall(top, 100), 'broken');
  assert.equal(A.lineOfSight({ x: 480, y: 210 }, { x: 480, y: 80 }), true, 'new angle after damage');
});

test('doors take bullet damage, break after 100, restoreDoors() resets them', () => {
  fresh('yard');
  const left = door(350, 240), right = door(570, 240);
  shoot({ x: 150, y: 270 }, 0, 'rifle');            // pierces both doors, -34 each
  assert.equal(left.hp, 66, 'rifle round takes 34 hp off the near door');
  assert.equal(right.hp, 66, 'the wallbang bullet chips the far door too');
  shoot({ x: 150, y: 270 }, 0, 'rifle');
  assert.equal(left.hp, 32, 'second round: 32 hp left');
  shoot({ x: 150, y: 270 }, 0, 'rifle');
  assert.equal(A.WALLS.includes(left), false, 'third round breaks the near door');
  assert.equal(A.WALLS.includes(right), false, 'the same bullet breaks the far door');
  A.restoreDoors();
  assert.equal(door(350, 240).hp, 100, 'restoreDoors brings fresh doors');
  assert.equal(A.lineOfSight(A.SPAWNS.player, A.SPAWNS.bot), false, 'lane sealed again');
});

test('a new round starts with fresh doors (createFighter restores)', () => {
  fresh('yard');
  A.damageWall(door(350, 240), 100);
  assert.equal(A.WALLS.some(w => A.materialOf(w) === 'door' && w.x === 350), false);
  Combat.createFighter({ x: 80, y: 270 }, 'player');   // round reset path
  assert.equal(door(350, 240).hp, 100, 'doors restored for the new round');
});

/* ---------- wallbang ---------- */

test('wallbang: bullets pass through wooden crates and deal half damage', () => {
  fresh('yard');
  // Wooden centre crate {430,150,100,70}; shoot south from above it.
  const target = Combat.createFighter({ x: 480, y: 250 }, 'bot');
  const events = shoot({ x: 480, y: 100 }, Math.PI / 2, 'rifle', [target]);
  assert.equal(target.hp, C.hp - Math.ceil(C.weapons.rifle.damage / 2), 'rifle: 34 -> 17 through wood');
  assert.equal(events.filter(e => e.type === 'wall').length, 1, 'one wood impact event');
  assert.ok(events.some(e => e.type === 'hit'), 'target behind the crate was hit');

  const sniper = Combat.createFighter({ x: 480, y: 250 }, 'bot');
  shoot({ x: 480, y: 100 }, Math.PI / 2, 'sniper', [sniper]);
  assert.equal(sniper.hp, C.hp - 50, 'sniper: 100 -> 50 through wood');
});

test('wallbang control: concrete stops clean, clear lane deals full damage, metal too', () => {
  fresh('yard');
  // Concrete crate {230,110,60,60}: same geometry, no damage behind it.
  const behind = Combat.createFighter({ x: 260, y: 250 }, 'bot');
  const events = shoot({ x: 260, y: 80 }, Math.PI / 2, 'rifle', [behind]);
  assert.equal(behind.hp, C.hp, 'concrete stops the bullet');
  assert.equal(events.filter(e => e.type === 'wall').length, 1);

  // Metal spawn cover {60,150,50,50} also stops bullets.
  const behindMetal = Combat.createFighter({ x: 260, y: 175 }, 'bot');
  shoot({ x: 20, y: 175 }, 0, 'rifle', [behindMetal]);
  assert.equal(behindMetal.hp, C.hp, 'metal stops the bullet');

  // Clear lane (over the door? no - the weave pocket): full damage.
  const open = Combat.createFighter({ x: 480, y: 270 }, 'bot');
  shoot({ x: 480, y: 240 }, Math.PI / 2, 'rifle', [open]);
  assert.equal(open.hp, C.hp - C.weapons.rifle.damage, 'no wall between -> full damage');
});

/* ---------- rockets vs doors ---------- */

test('rockets detonate on the door and break it outright (100 dmg chip)', () => {
  fresh('yard');
  const left = door(350, 240);
  const events = shoot({ x: 150, y: 270 }, 0, 'bazooka', []);
  assert.equal(A.WALLS.includes(left), false, 'rocket blast (100) breaks the door');
  assert.ok(events.some(e => e.type === 'rocketBoom'), 'rocket exploded at the slab');
});

/* ---------- rayWall / rayHitWall contract ---------- */

test('rayWall reports d/exit/material and matches the frozen rayHitWall', () => {
  fresh('yard');
  const r = A.rayWall({ x: 80, y: 270 }, 0, 5000);
  assert.equal(r.d, 270, 'entry at the door face (x=350)');
  assert.equal(r.exit, 310, 'exit past the slab (x=390)');
  assert.equal(A.materialOf(r.wall), 'door');
  assert.equal(A.rayHitWall({ x: 80, y: 270 }, 0, 5000), r.d, 'distance identical to rayHitWall');
  assert.equal(A.rayWall({ x: 80, y: 270 }, 0, 100), null, 'maxDist respected');
});

/* ---------- HUD ---------- */

test('hud title teaches the material rules; weapon row still drawn', () => {
  fresh('yard');
  const texts = [];
  const boxes = [];
  const ctx = {
    fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: '', globalAlpha: 1,
    fillText(s) { texts.push(String(s)); },
    strokeText() {}, fillRect(x, y, w) { boxes.push({ x, y, w }); }, strokeRect() {},
    beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, fill() {}, arc() {},
    save() {}, restore() {}, translate() {}, rotate() {},
    transform() {}, setTransform() {},
    measureText(s) { return { width: String(s).length * 8 }; }
  };
  hud.draw(ctx, { phase: 'title', difficulty: 'normal', muted: false });
  assert.ok(texts.some(t => t.includes('Wood takes half damage')), 'wood rule on the title');
  assert.ok(texts.some(t => t.includes('Doors break open')), 'door rule on the title');
  assert.ok(texts.some(t => t.includes('CHOOSE WEAPON')), 'weapon row intact');
});
