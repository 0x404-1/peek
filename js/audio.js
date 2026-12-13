(function (P) {
  const Audio = window.AudioContext || window.webkitAudioContext;
  let context, master, noise, muted = false;
  const active = [];

  // Each note is [start, length, initial Hz, end Hz, relative level].
  // A single oscillator changes pitch in the silent gaps between notes.
  const cues = {
    shot: {wave: 'triangle', peak: .17, noise: .31, notes: [
      [0, .115, 275, 52, 1]
    ]},
    hit: {wave: 'sine', peak: .125, notes: [
      [0, .036, 1720, 1240, 1], [.037, .054, 1040, 880, .64]
    ]},
    death: {wave: 'triangle', peak: .145, notes: [
      [0, .14, 294, 147, 1], [.14, .34, 147, 49, .75]
    ]},
    reload: {wave: 'triangle', peak: .155, noise: .23, notes: [
      [0, .065, 820, 260, .86], [.145, .042, 540, 340, .55],
      [.204, .09, 1100, 430, 1]
    ]},
    countdown: {wave: 'sine', peak: .09, notes: [
      [0, .155, 660, 660, 1]
    ]},
    round: {wave: 'sine', peak: .095, notes: [
      [0, .12, 392, 392, 1], [.12, .12, 494, 494, .95], [.24, .28, 587, 587, .9]
    ]},
    click: {wave: 'sine', peak: .095, notes: [
      [0, .048, 1150, 740, 1]
    ]}
  };

  function openBus() {
    master = context.createGain();
    master.connect(context.destination);
  }

  function unlock() {
    if (!Audio) return;
    if (!context) {
      context = new Audio();
      if (!muted) openBus();
    }
    if (context.state !== 'running') context.resume().catch(() => {});
  }
  for (const name of ['pointerdown', 'keydown', 'touchend']) {
    window.addEventListener(name, unlock, true);
  }

  function addNoise(target, amount, start, end) {
    // Synthesize a reusable texture without consuming the game's random stream.
    if (!noise) {
      noise = context.createBuffer(1, Math.ceil(context.sampleRate * .3), context.sampleRate);
      const data = noise.getChannelData(0);
      let seed = 130;
      for (let i = 0; i < data.length; i++) {
        seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
        data[i] = seed / 2147483648 - 1;
      }
    }
    const source = context.createBufferSource();
    source.buffer = noise;
    const gain = context.createGain();
    gain.gain.value = amount;
    source.connect(gain).connect(target);
    source.start(start);
    source.stop(end);
  }

  function play(name) {
    if (!master || muted || !Object.hasOwn(cues, name)) return;
    const {wave, peak, notes, noise: amount = 0} = cues[name];
    const t = context.currentTime;
    // Reserve the worst-case sum, including noise. Combine simultaneous
    // duplicates (e.g. mutual KOs) and keep the summed peak below full scale.
    let room = .85;
    for (let i = active.length - 1; i >= 0; i--) {
      const voice = active[i];
      if (voice.end <= t) active.splice(i, 1);
      else {
        if (voice.name === name && t - voice.start < .012) return;
        room -= voice.peak;
      }
    }
    if (room < .01) return;
    const level = Math.min(peak, room / (1 + amount));
    const osc = context.createOscillator();
    const envelope = context.createGain();
    osc.type = wave;
    osc.connect(envelope).connect(master);
    let end;
    for (const [offset, duration, from, to, volume] of notes) {
      const start = t + offset;
      end = start + duration;
      const attack = name === 'shot' ? .002 : .004;
      osc.frequency.setValueAtTime(from, start);
      osc.frequency.exponentialRampToValueAtTime(to, start + duration * .74);
      envelope.gain.setValueAtTime(0, start);
      envelope.gain.linearRampToValueAtTime(level * volume, start + attack);
      envelope.gain.exponentialRampToValueAtTime(.0001, end - .002);
      envelope.gain.linearRampToValueAtTime(0, end);
    }
    active.push({name, start: t, end, peak: level * (1 + amount)});
    osc.start(t);
    osc.stop(end);
    if (amount && context.createBuffer) addNoise(envelope, amount, t, end);
  }

  function toggleMute() {
    muted = !muted;
    if (!context) return muted;
    if (muted) {
      // Retire this bus so unmuting cannot bring back pending notes.
      const now = context.currentTime;
      master.gain.setValueAtTime(1, now);
      master.gain.linearRampToValueAtTime(0, now + .005);
      master = null;
      active.length = 0;
    } else {
      openBus();
      play('click');
    }
    return muted;
  }

  // main forwards every combat event to effects, but only shot/hit/death
  // directly to audio. Listen here for actual manual and automatic reloads.
  if (P.effects?.spawn) {
    const spawn = P.effects.spawn;
    P.effects.spawn = function (event) {
      const result = spawn.call(this, event);
      if (event.type === 'reload') play('reload');
      return result;
    };
  }
  P.audio = {play, toggleMute};
})(window.PEEK);
