const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

function setup() {
  const listeners = {}, events = [], voices = [], buses = [];
  const clock = {now:0};
  const param = () => ({
    calls:[],
    setValueAtTime(v,t){this.calls.push([v,t]);},
    linearRampToValueAtTime(v,t){this.calls.push([v,t]);},
    exponentialRampToValueAtTime(v,t){this.calls.push([v,t]);}
  });
  class AudioContext {
    state='running';
    destination={};
    get currentTime(){return clock.now;}
    createOscillator(){
      const voice = {frequency:param(),connect(node){this.gain=node.gain;return node;},
        start(t){this.startTime=t;}, stop(t){this.endTime=t;}};
      voices.push(voice);
      return voice;
    }
    createGain(){
      const destination=this.destination;
      return {gain:param(),connect(node){if (node===destination) buses.push(this.gain);return node;}};
    }
  }
  const window={AudioContext,addEventListener(name,fn){listeners[name]=fn;}};
  for(const file of ['config','combat','audio']){
    if(file==='audio') window.PEEK.effects={spawn(event){events.push(event);}};
    vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../../../js',file+'.js'),'utf8'),{window});
  }
  return {...window.PEEK,clock,voices,events,buses,unlock:listeners.pointerdown};
}

test('all seven cues have distinct pitch schedules and return to zero',()=>{
  const {audio,clock,voices,unlock}=setup();
  unlock();
  for(const name of ['shot','hit','death','reload','countdown','round','click']){
    audio.play(name);
    clock.now++;
  }
  assert.equal(voices.length,7);
  assert.equal(new Set(voices.map(v=>v.frequency.calls.map(([hz])=>hz).join())).size,7);
  for(const v of voices) {
    assert.deepEqual(v.gain.calls[0],[0,v.startTime]);
    assert.deepEqual(v.gain.calls.at(-1),[0,v.endTime]);
  }
});

test('manual and automatic reload each sound once, preserving all effects events',()=>{
  const {combat,clock,voices,events,effects,unlock}=setup();
  unlock();
  const player=combat.createFighter({x:0,y:0},'player');
  function tick(reload) {
    clock.now+=.05;
    const output=[];
    combat.updateFighter(player,{reload},.05,[],output);
    output.forEach(e=>effects.spawn(e));
  }
  tick(true);
  assert.equal(voices.length,0);
  player.ammo=12;
  for(let i=0;i<32;i++) tick(true);
  assert.equal(voices.length,1);
  player.ammo=0;
  tick(false);
  tick(false);
  effects.spawn({type:'hit'});
  assert.equal(voices.length,2);
  assert.deepEqual(events.map(e=>e.type),['reload','reload','hit']);
});

test('mute works before unlock, silences existing envelopes and blocks new ones',()=>{
  const {audio,voices,buses,unlock,clock}=setup();
  audio.toggleMute();
  unlock();
  audio.play('round');
  assert.equal(voices.length,0);
  audio.toggleMute();
  audio.play('round');
  clock.now=.1;
  audio.toggleMute();
  audio.play('reload');
  assert.equal(voices.length,2);
  assert.equal(buses[0].calls.at(-1)[0],0);
  clock.now=.2;
  audio.toggleMute();
  assert.equal(buses.length,2);
  assert.equal(voices.length,3);
});

test('simultaneous duplicates combine and rapid retriggers stay bounded',()=>{
  const {audio,voices,unlock,clock}=setup();
  unlock();
  for(let i=0;i<100;i++) audio.play('shot');
  assert.equal(voices.length,1);
  for(let i=0;i<50;i++){
    clock.now+=.013;
    for(const name of ['shot','hit','death','reload','round']) audio.play(name);
    const active=voices.filter(v=>v.endTime>clock.now);
    const total=active.reduce((sum,v)=>sum+Math.max(...v.gain.calls.map(([value])=>value)),0);
    assert.ok(total<=.850001);
  }
});
