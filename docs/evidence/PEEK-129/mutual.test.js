const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

test('mutual KO at 4–4 keeps both scores, shows both falls and starts clean', () => {
  let frame, key, state, now = 0, firing = false, markers, labels, band, shots;
  const ctx = new Proxy({
    arc(x,y,r) { if (r === 14) markers++; },
    fillText(label) { labels.push(label); },
    fillRect(x,y,w,h) { if (this.fillStyle === '#071321ef') band = [y,y+h]; }
  }, {get:(obj,k)=>obj[k] ?? (()=>{})});
  const canvas = {getContext:()=>ctx, addEventListener(){}};
  const env = {
    document:{querySelector:()=>canvas},
    addEventListener(type,fn){ if (type==='keydown') key=fn; },
    requestAnimationFrame(fn){frame=fn;},
    Math:Object.assign(Object.create(Math),{random:()=>.5})
  };
  env.window=env;
  function load(name) {
    vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../../../js',name+'.js'),'utf8'),env);
  }
  load('config');
  load('combat');
  load('hud');
  const P=env.PEEK;
  // Open lane. Both streams take identical flight time, with extra shots
  // still in flight when the third pair lands. No score or HP injection.
  P.arena={SPAWNS:{player:{x:300,y:270},bot:{x:660,y:270}}};
  P.input={intent:{aimAngle:0},sticks:{}};
  P.bot={botIntent:()=>({aimAngle:Math.PI,firing})};
  const draw=P.hud.draw;
  P.hud.draw=(ctx,s)=>{state=s; draw(ctx,s);};
  const update=P.combat.updateBullets;
  P.combat.updateBullets=(bullets,...args)=>{shots=bullets; update(bullets,...args);};
  load('main');
  function tick() {
    labels=[]; markers=0; band=null;
    frame(now+=50);
  }
  function until(phase) {
    for(let i=0;i<1300 && state.phase!==phase;i++) tick();
    assert.equal(state.phase,phase);
  }
  function score(a,b) {
    assert.deepEqual([state.score.player,state.score.bot],[a,b]);
  }
  tick();
  key({key:'Enter'});
  for(let round=0;round<8;round++) {
    until('play');
    P.input.intent.firing=round%2===0;
    firing=!P.input.intent.firing;
    until('roundEnd');
  }
  score(4,4);
  until('play');
  P.input.intent.firing=firing=true;
  until('roundEnd');
  score(4,4);
  assert.ok(shots.length>0);
  assert.equal(state.player.hp,0);
  assert.equal(state.bot.hp,0);
  assert.equal(markers,2);
  assert.ok(labels.includes('BOTH DOWN'));
  assert.ok(band && (band[1]<254 || band[0]>286));
  P.input.intent.firing=firing=false;
  until('countdown');
  score(4,4);
  assert.equal(state.timer,45); // PEEK-141: roundTime 60 -> 45
  assert.equal(state.countdown,3);
  assert.equal(shots.length,0);
  assert.equal(markers,0);
  assert.equal(state.bothDown,false);
  for(const team of ['player','bot']) {
    assert.deepEqual(state[team],P.combat.createFighter(P.arena.SPAWNS[team],team));
  }
  until('play');
  for(let i=0;i<20;i++) tick();
  assert.equal(state.player.hp+state.bot.hp,200);
  until('roundEnd');
  assert.ok(labels.includes('DRAW'));
  assert.ok(!labels.includes('BOTH DOWN'));
  score(4,4);
  until('play');
  P.input.intent.firing=true;
  until('matchEnd');
  score(5,4);
});
