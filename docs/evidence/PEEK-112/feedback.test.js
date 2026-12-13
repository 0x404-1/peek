const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

function game() {
  let frame, start, state, time = 0, pending, depth = 0, offset, arcs;
  const ctx = new Proxy({
    save(){depth++;}, restore(){depth--;},
    translate(x,y){if (depth===1) offset = Math.hypot(x,y);},
    arc(x,y,r){arcs.push(r);}
  }, {get:(target,k)=>target[k] || (()=>{})});
  const canvas = {getContext:()=>ctx, addEventListener(){}};
  const window = {addEventListener(name,fn){start=fn;}};
  const sandbox = {window, document:{querySelector:()=>canvas}, requestAnimationFrame(fn){frame=fn;}};
  function load(name) {
    vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../../../js',name+'.js'),'utf8'),sandbox);
  }
  load('config');
  load('combat');
  const P = window.PEEK;
  P.input = {intent:{},endFrame(){this.intent.reload=false;}};
  P.hud = {draw(ctx,s){assert.equal(depth,1); state=s;}};
  // Inject the event at the combat boundary without depending on random aim.
  P.combat.updateBullets = (_,fighters,dt,events)=>{
    if (!pending) return;
    const victim = fighters.find(f=>f.team===pending);
    events.push({type:'hit',team:pending});
    victim.hp = Math.max(0,victim.hp-P.config.damage);
    if (!victim.hp) {
      victim.alive=false;
      events.push({type:'death',team:pending});
    }
    pending=null;
  };
  function tick(count=1) {
    while(count--) {
      offset=0; arcs=[];
      frame(time+=1000/60);
      assert.equal(depth,0);
    }
    return {state,offset,arcs};
  }
  load('main');
  tick();
  start({key:'Enter'});
  tick(181);
  return {tick, input:P.input, hit(team){pending=team; return tick();}};
}

test('both hits stop for two frames, only incoming damage shakes, reload survives',()=>{
  for(const team of ['player','bot']) {
    const g=game();
    const {state,offset,arcs}=g.hit(team);
    assert.ok(arcs.includes(74));
    assert.equal(offset,team==='player'?2.5:0);
    const timer=state.timer;
    state.player.ammo=20;
    g.input.intent.reload=true;
    assert.equal(g.tick(2).state.timer,timer);
    assert.ok(g.tick().state.timer<timer);
    assert.ok(state.player.reloading>0);
    assert.equal(g.tick(6).offset,0);
  }
});

test('fall marker appears before the banner and clears at next spawn',()=>{
  const g=game();
  g.hit('bot'); g.tick(4);
  g.hit('bot'); g.tick(4);
  const fall=g.hit('bot');
  assert.ok(fall.arcs.includes(14));
  assert.equal(fall.state.score.player,1);
  assert.equal(g.tick(32).state.phase,'roundEnd');
  const reset=g.tick(92);
  assert.equal(reset.state.phase,'countdown');
  assert.equal(reset.state.bot.hp,100);
  assert.ok(!reset.arcs.includes(14));
});
