const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');

test('both match summaries count real impacts, cap damage and reset on rematch',()=>{
  const labels=[], keys={};
  const ctx=new Proxy({fillText(label){labels.push(label);}},{
    get:(target,key)=>target[key] ?? (()=>{})
  });
  const canvas={
    getContext:()=>ctx,
    getBoundingClientRect:()=>({left:0,top:0,width:960,height:540}),
    addEventListener(name,fn){keys[name]=fn;}
  };
  const w={document:{querySelector:()=>canvas},addEventListener(name,fn){keys[name]=fn;}};
  w.window=w;
  vm.createContext(w);
  for(const name of ['config','arena','combat','hud','scenario','main']) {
    const dir=name==='scenario'?__dirname:path.join(__dirname,'../../../js');
    vm.runInContext(fs.readFileSync(path.join(dir,name+'.js'),'utf8'),w);
  }
  const s=w.runDuel(()=>keys.keydown({key:'Enter'}));
  assert.deepEqual([s.score.player,s.score.bot,s.round],[5,1,7]);
  const {player,bot}=s.stats;
  // One miss, six sets of three lethal hits (including the draw).
  assert.deepEqual([player.shots,player.hits,player.damage],[19,18,600]);
  assert.equal(Math.round(player.accuracy),95);
  assert.deepEqual([bot.shots,bot.hits,bot.damage,bot.accuracy],[7,7,234,100]);
  assert.equal(player.bestRound.round,4);
  assert.equal(bot.bestRound.round,2);
  assert.ok(player.bestRound.seconds>0);
  assert.equal(player.bestRound.seconds,bot.bestRound.seconds);
  for(const label of ['95%','100%',600,234,'FASTEST WIN']) assert.ok(labels.includes(label));
  keys.pointerdown({clientX:480,clientY:264,preventDefault(){}});
  const fresh=w.tick();
  assert.equal(fresh.phase,'countdown');
  assert.equal(fresh.round,1);
  for(const t of Object.values(fresh.stats)) {
    assert.deepEqual([t.shots,t.hits,t.accuracy,t.damage,t.bestRound],[0,0,0,0,null]);
  }
});
