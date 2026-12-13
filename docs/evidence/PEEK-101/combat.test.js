const test = require('node:test');
const assert = require('node:assert/strict');
global.window = global;
require('../../../js/config');
require('../../../js/combat');
const {createFighter,updateFighter,updateBullets} = PEEK.combat;
const player = () => createFighter({x:0,y:0}, 'player');

test('tap cone, moving spray cap, recovery, reload and arena collision', () => {
  const f = player(), shots = [], events = [];
  PEEK.arena = {collideCircle(p,r){p.x = Math.min(p.x,r)}};
  const tick = intent => updateFighter(f,intent,0.05,shots,events);
  tick({firing:true});
  assert.ok(Math.abs(shots[0].angle)<=0.01);
  assert.ok(Math.abs(f.spread-0.045)<1e-9);
  const move = {x:1,y:0};
  for(let i=0;i<3;i++) tick({move,firing:true});
  assert.equal(f.x,16);
  assert.ok(Math.abs(f.spread-0.1)<1e-9);
  for(let i=0;i<15;i++) tick({move,firing:true});
  assert.equal(f.spread,0.22);
  assert.equal(shots.length,10);
  tick({move,firing:true});
  assert.equal(shots.length,10);
  tick({move});
  assert.ok(Math.abs(f.spread - .185) < 1e-9);
  tick({reload:true});
  assert.equal(f.reloading,1.4);
  for(let i=0;i<28;i++) tick({});
  assert.equal(f.spread,0.01);
  assert.equal(f.ammo,30);
  assert.equal(f.reloading,0);
});

test('wall occludes target, swept grazing hit, death once', () => {
  const target = createFighter({x:18,y:15},'bot');
  const events = [];
  function shot(){
    const bullets = [{x:0,y:0,angle:0,team:'player'}];
    updateBullets(bullets,[target],0.05,events);
    assert.equal(bullets.length,0);
  }
  PEEK.arena = {rayHitWall:()=>10};
  shot();
  assert.equal(target.hp,100);
  assert.equal(events[0].x,10);
  PEEK.arena = {};
  shot(); shot(); shot();
  assert.equal(target.alive,false);
  assert.deepEqual(events.map(e=>e.type),['wall','hit','hit','hit','death']);
});

test('dummy match, pause, capped frame, first to five and restart', () => {
  let frame, key, state, now=0;
  const ctx = new Proxy({}, {get:()=>()=>{}});
  global.document = {querySelector:()=>({getContext:()=>ctx,addEventListener(){}})};
  global.addEventListener = (_,fn)=>key=fn;
  global.requestAnimationFrame = fn=>frame=fn;
  PEEK.hud = {draw(_,s){state=s}};
  PEEK.input = {intent:{firing:true}};
  PEEK.arena = {SPAWNS:{player:{x:100,y:270},bot:{x:160,y:270}}};
  require('../../../js/main');
  frame(now);
  assert.equal(state.phase,'title');
  const enter = ()=>key({key:'Enter'});
  enter();
  frame(now+=5000);
  assert.equal(state.countdown,2.95);
  PEEK.input.pausePressed=true;
  frame(now+=50);
  assert.equal(state.phase,'paused');
  PEEK.input.pausePressed=true;
  for(let i=0;i<800;i++) frame(now+=50);
  assert.equal(state.phase,'matchEnd');
  assert.deepEqual(state.score,{player:5,bot:0});
  enter(); enter();
  assert.equal(state.timer,45); // PEEK-141: roundTime 60 -> 45
  assert.equal(state.score.player,0);
  assert.equal(state.bot.hp,100);
  PEEK.input.intent={};
  for(let i=0;i<960;i++) frame(now+=50); // 3s countdown + 45s round -> roundEnd (PEEK-141)
  assert.equal(state.phase,'roundEnd');
  assert.equal(state.score.player,0);
});
