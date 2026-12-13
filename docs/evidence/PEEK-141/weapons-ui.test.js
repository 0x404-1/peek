/* PEEK-141 evidence: title weapon choice + in-match weapon HUD (goose).
 *
 * Run from repo root:  node --test docs/evidence/PEEK-141/weapons-ui.test.js
 *
 * Covers: six weapons with feel copy, keyboard 1-6 mapping helpers, tap-to
 * -select hit zones (a weapon pick is never a match start), the in-match
 * weapon name + ammo/mag + reload readout per profile (bazooka rockets),
 * legacy fighters without a weapon field, roundTime 45, and the bot
 * mirroring the player's weapon (fair duel). Combat numbers themselves are
 * PEEK-140's and are asserted only as read-only profile values here.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const window = global.window = {};
require('../../../js/config');
window.PEEK.audio = {play() {}};
window.PEEK.input = {sticks: {}};              // PEEK-124-style minimal stub
require('../../../js/hud');
require('../../../js/combat');
const hud = window.PEEK.hud;
const c = window.PEEK.config;
const {createFighter, updateFighter} = window.PEEK.combat;

function fakeCtx() {
  const texts = [], boxes = [];
  return {texts, boxes,
    globalAlpha: 1, fillStyle: '#000', strokeStyle: '#000', lineWidth: 1,
    font: '', textAlign: '', textBaseline: '', lineJoin: '',
    save() {}, restore() {}, translate() {}, transform() {}, rotate() {},
    strokeText() {}, beginPath() {}, arc() {}, closePath() {}, fill() {},
    stroke() {}, moveTo() {}, lineTo() {},
    fillText(label, x, y) { texts.push({label, x, y, font: this.font}); },
    fillRect(x, y, w, h) { boxes.push({x, y, w, h, color: this.fillStyle}); },
    strokeRect() {},
  };
}

function drawState(extra) {
  const ctx = fakeCtx();
  hud.draw(ctx, Object.assign({
    phase: 'play', muted: false, score: {player: 1, bot: 0}, timer: 44.2,
    difficulty: 'normal', countdown: 0, bothDown: false,
    player: {x: 480, y: 270, alive: true, hp: 100, ammo: 12, reloading: 0},
    bot: {x: 760, y: 300, alive: true, hp: 100},
  }, extra));
  return ctx;
}

const find = (ctx, label) => ctx.texts.find(t => t.label === label);
const panel = ctx => ctx.boxes.find(b => b.color === '#06101e99');

/* ---- title: list, selection helpers, hit zones -------------------------- */

test('six weapons with one-line feel copy, matching the PEEK-140 profiles', () => {
  const names = hud.weaponList();
  assert.deepEqual(names,
    ['pistol', 'rifle', 'smg', 'shotgun', 'sniper', 'bazooka']);
  assert.deepEqual(names, Object.keys(c.weapons));   // UI order == profile order
  const ctx = fakeCtx();
  hud.draw(ctx, {phase: 'title', muted: false});
  for (const w of names) {
    assert.ok(find(ctx, w.toUpperCase()), w + ' name drawn');
  }
  for (const feel of ['Steady, mild kick', 'All-round auto, trustworthy',
    'Fast spray, light hits', 'Six-pellet blast up close',
    'One shot, one kill', 'Two rockets, big splash']) {
    assert.ok(find(ctx, feel), 'feel line drawn: ' + feel);
  }
  assert.ok(find(ctx, 'CHOOSE WEAPON · KEYS 1-6 OR TAP'), 'row label drawn');
});

test('keyboard 1-6 mapping: setWeapon validates, weaponChoice persists', () => {
  assert.equal(hud.weaponChoice(), 'rifle');          // default
  const names = hud.weaponList();
  for (let i = 0; i < 6; i++) {
    assert.equal(hud.setWeapon(names[i]), names[i], 'key ' + (i + 1) + ' selects');
    assert.equal(hud.weaponChoice(), names[i]);
  }
  assert.equal(hud.setWeapon('laser'), 'bazooka',    // unknown stays
    'unknown weapon ignored');
  assert.equal(hud.setWeapon(undefined), 'bazooka');
});

test('tap on the weapon row selects and never starts a match', () => {
  hud.setWeapon('rifle');
  assert.equal(hud.titleChoice(90, 480), undefined,  // pistol button
    'weapon tap returns undefined (no match start)');
  assert.equal(hud.weaponChoice(), 'pistol');
  assert.equal(hud.titleChoice(870, 480), undefined, // bazooka button
    'weapon tap returns undefined');
  assert.equal(hud.weaponChoice(), 'bazooka');
  hud.setWeapon('rifle');
});

test('difficulty zones still start matches (map and weapon rows do not collide)', () => {
  // PEEK-131 four-button row: x = 81 + 204*i, w = 186.
  assert.equal(hud.titleChoice(174, 336), 'easy');
  assert.equal(hud.titleChoice(378, 336), 'normal');
  assert.equal(hud.titleChoice(582, 336), 'hard');
  assert.equal(hud.titleChoice(786, 336), 'expert');
  assert.equal(hud.titleChoice(100, 100), undefined, 'outside every zone');
  hud.setWeapon('rifle');                            // selections above persist
});

test('selected weapon is lit and carries a 1-6 keycap on the title', () => {
  hud.setWeapon('smg');
  const ctx = fakeCtx();
  hud.draw(ctx, {phase: 'title', muted: false});
  assert.ok(ctx.boxes.some(b => b.color === '#57efce' && b.x === 328 &&
    b.y === 453 && b.w === 148 && b.h === 52), 'selected smg button lit');
  assert.ok(find(ctx, '3'), 'keycap digit 3 drawn');
  hud.setWeapon('rifle');
});

/* ---- in-match HUD: weapon name, ammo/mag, reload, rockets --------------- */

test('HUD shows weapon name and ammo per profile (smg 17 / 32, 32 pips)', () => {
  const ctx = drawState({player: {x: 480, y: 270, alive: true, hp: 100,
    weapon: 'smg', ammo: 17, reloading: 0}});
  assert.ok(find(ctx, 'SMG'), 'weapon name drawn');
  assert.ok(find(ctx, '17 / 32'), 'profile magazine shown');
  const p = panel(ctx);
  assert.ok(p && p.w < 276 && p.h < 52, 'panel stays inside PEEK-124 slots');
  const pips = ctx.boxes.filter(b => b.y === 517 && b.h === 13);
  assert.equal(pips.length, c.weapons.smg.mag, 'one pip per profile round');
});

test('bazooka shows rockets left (1 / 2 rockets)', () => {
  const ctx = drawState({player: {x: 480, y: 270, alive: true, hp: 100,
    weapon: 'bazooka', ammo: 1, reloading: 0}});
  assert.ok(find(ctx, 'BAZOOKA'), 'weapon name drawn');
  assert.ok(find(ctx, '1 / 2 rockets'), 'rockets left shown');
});

test('reload bar tracks the weapon profile, not the legacy reloadTime', () => {
  const ctx = drawState({player: {x: 480, y: 270, alive: true, hp: 100,
    weapon: 'bazooka', ammo: 0, reloading: 1.6}});
  assert.ok(find(ctx, 'RELOADING'), 'reload state drawn');
  const bar = ctx.boxes.find(b => b.y === 522 && b.h === 5);
  assert.equal(bar.w, 152 * (1 - 1.6 / c.weapons.bazooka.reloadTime),
    'bar drains over the bazooka 3.2s reload');
  assert.ok(bar.w > 0 && bar.w < 152);
});

test('fighters without a weapon keep the legacy 30-round readout', () => {
  const ctx = drawState({player: {x: 480, y: 270, alive: true, hp: 100,
    ammo: 17, reloading: 0}});                    // PEEK-124 legacy state
  assert.ok(find(ctx, '17 / 30'), 'legacy mag shown');
  assert.ok(find(ctx, 'AMMO'), 'neutral label drawn');
});

test('timer starts at 0:45 (roundTime 60 -> 45)', () => {
  assert.equal(c.roundTime, 45);
  const ctx = drawState({timer: 45});
  assert.ok(find(ctx, '0:45'), 'timer renders 0:45');
});

/* ---- fair duel: the bot mirrors the player's weapon --------------------- */

test('bot spawns with the same weapon and profile as the player', () => {
  const player = createFighter({x: 100, y: 140}, 'player', 'shotgun');
  const bot = createFighter({x: 860, y: 140}, 'bot', 'shotgun');
  assert.equal(bot.weapon, 'shotgun');
  assert.equal(player.weapon, 'shotgun');
  assert.equal(bot.ammo, player.ammo);
  assert.equal(bot.spread, player.spread);
  assert.equal(bot.spread, c.weapons.shotgun.base);
});

test('player weapon switch mid-match leaves the bot untouched (per-wave parity)', () => {
  const player = createFighter({x: 100, y: 140}, 'player', 'smg');
  const bot = createFighter({x: 860, y: 140}, 'bot', 'smg');
  updateFighter(player, {weapon: 'pistol'}, 0.016, [], []);
  assert.equal(player.weapon, 'pistol');
  assert.equal(bot.weapon, 'smg', 'bot keeps the wave weapon');
  updateFighter(bot, {}, 0.016, [], []);            // no weapon in intent
  assert.equal(bot.weapon, 'smg');
});
