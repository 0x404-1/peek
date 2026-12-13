const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const names = ['pistol','rifle','smg','shotgun','sniper','bazooka','rocketBoom','emptyClick'];
function synth() {
  const listeners = {}, voices = [], textures = [];
  const clock = {now:0};
  function param(){
    return {
      events:[],
      setValueAtTime(v,t){this.events.push([v,t]);},
      linearRampToValueAtTime(v,t){this.events.push([v,t]);},
      exponentialRampToValueAtTime(v,t){this.events.push([v,t]);}
    };
  }
  class AudioContext {
    state = 'running';
    sampleRate = 48000;
    get currentTime(){ return clock.now; }
    createBuffer(channels,length){
      const samples = new Float32Array(length);
      return {getChannelData:()=>samples};
    }
    createGain(){ return {gain:param(),connect(node){this.gain.target=node?.gain; return node;}}; }
    source(){
      return {
        connect(node){this.level=node.gain;return node;},
        start(t){this.begin=t;}, stop(t){this.end=t;}
      };
    }
    createOscillator(){
      const voice={...this.source(),frequency:param()};
      voices.push(voice);
      return voice;
    }
    createBufferSource(){
      const texture={...this.source(),playbackRate:param()};
      textures.push(texture);
      return texture;
    }
  }
  const window={PEEK:{},AudioContext,addEventListener(name,fn){listeners[name]=fn;}};
  const MathSafe=Object.assign(Object.create(Math),{random(){throw Error('used gameplay RNG');}});
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../../../js/audio.js'),'utf8'),
    {window,Math:MathSafe});
  return {audio:window.PEEK.audio,clock,voices,textures,unlock:listeners.pointerdown};
}

test('all eight names schedule distinct contours with clean endings and shared noise',()=>{
  const {audio,clock,voices,textures,unlock}=synth();
  unlock();
  const profiles=new Set();
  for (const [i,name] of names.entries()) {
    clock.now=i;
    audio.play(name);
    const voice=voices[i], texture=textures[i];
    assert.equal(voice.begin,i);
    assert.equal(texture.end,voice.end);
    assert.equal(texture.buffer,textures[0].buffer);
    assert.deepEqual(voice.level.events.at(-1),[0,voice.end]);
    assert.ok(voice.end-i<=1);
    profiles.add(voice.frequency.events.map(([hz])=>hz).join(','));
  }
  assert.equal(profiles.size,names.length);
  assert.equal(voices[2].frequency.events.length,6);
  assert.ok(voices[4].end-4>.5);
  assert.ok(voices[6].end-6>.9);
  const rates=i=>textures[i].playbackRate.events.map(([v])=>v);
  assert.ok(rates(5)[0]<rates(5)[1]);
  assert.ok(rates(6)[0]>rates(6)[1]);
});

test('locked, muted and unknown cues are silent, overlapping peak budget includes noise',()=>{
  const {audio,clock,voices,textures,unlock}=synth();
  names.forEach(audio.play);
  unlock();
  audio.toggleMute();
  names.forEach(audio.play);
  assert.equal(voices.length,0);
  assert.equal(textures.length,0);
  audio.toggleMute();
  audio.play('unknown');
  assert.equal(voices.length,1); // unmute click
  for(let i=0;i<100;i++){
    clock.now=i*.015;
    audio.play(names[i%names.length]);
    audio.play('hit');
    audio.play('shot');
    const sum=voices.filter(v=>v.end>clock.now).reduce((total,v)=>{
      const texture=textures.find(t=>t.level.target===v.level);
      const peak=Math.max(...v.level.events.map(([value])=>value));
      return total+peak*(1+(texture?.level.value || 0));
    },0);
    assert.ok(sum<=.850001);
  }
});
