const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

function load(script, window) {
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../../../js',script),'utf8'), {window});
  return window.PEEK;
}

test('gesture unlock, all six synth envelopes, mute and resume', () => {
  let starts = 0, stops = 0, resumes = 0;
  const listeners = {};
  const param = {setValueAtTime(){}, exponentialRampToValueAtTime(){}, linearRampToValueAtTime(){}};
  class AudioContext {
    currentTime = 1;
    async resume() { resumes++; this.state = 'running'; }
    createGain() { return {gain: {...param}, connect(){}}; }
    createOscillator() {
      return {frequency: param, connect(node){return node;},
        start(t){assert.equal(t,1); starts++;}, stop(t){assert.ok(t>1); stops++;}};
    }
  }
  const {audio} = load('audio.js',{PEEK:{},AudioContext,
    addEventListener(name,fn){listeners[name]=fn;}});
  audio.play('shot');
  assert.equal(starts,0);
  listeners.pointerdown();
  listeners.keydown();
  assert.equal(resumes,1);
  for (const name of ['shot','hit','death','round','click','countdown']) audio.play(name);
  assert.equal(starts,6);
  assert.equal(stops,6);
  assert.equal(audio.toggleMute(),true);
  audio.play('shot');
  assert.equal(starts,6);
  assert.equal(audio.toggleMute(),false);
  assert.equal(starts,7);
});

test('flash, tracer, ring, sparks and burst expire and stay capped', () => {
  const {effects} = load('effects.js',{PEEK:{arena:{rayHitWall:()=>Infinity}}});
  let count = 0;
  const ctx = {save(){},restore(){},beginPath(){count++;},arc(){},moveTo(){},lineTo(){},stroke(){},fill(){}};
  function render() { count=0; effects.draw(ctx); return count; }
  const spawn = type => effects.spawn({type,x:12,y:24,team:'bot'});
  ['shot','wall','hit','death'].forEach(spawn);
  assert.equal(render(),2+6+1+24);
  for(let i=0;i<100;i++) spawn('death');
  assert.equal(render(),128);
  effects.update(.5);
  assert.equal(render(),0);
});
