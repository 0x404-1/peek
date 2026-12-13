(function (P) {
  const Audio = window.AudioContext || window.webkitAudioContext;
  let context, master, noise, muted = false;
  const active = [];

  // Notes: [start, length, initial Hz, end Hz, level, optional attack in seconds].
  // Slower noise playback darkens the texture. A rate pair sweeps its brightness.
  // A single oscillator changes pitch in the silent gaps between notes.
  const cues = {
    shot: {wave: 'triangle', peak: .17, noise: .31, notes: [
      [0, .115, 275, 52, 1, .002]
    ]},
    pistol: {wave: 'triangle', peak: .15, noise: .42, notes: [
      [0, .066, 910, 185, 1, .001]
    ]},
    rifle: {wave: 'triangle', peak: .155, noise: .58, notes: [
      [0, .038, 560, 174, 1, .001], [.038, .135, 178, 72, .64, .002]
    ]},
    smg: {wave: 'triangle', peak: .115, noise: .55, notes: [
      [0, .031, 490, 160, 1, .001], [.034, .029, 420, 148, .8, .001],
      [.066, .033, 530, 170, .7, .001]
    ]},
    shotgun: {wave: 'triangle', peak: .122, noise: .67, rate: [.5, .14], notes: [
      [0, .295, 138, 43, 1, .002]
    ]},
    sniper: {wave: 'triangle', peak: .17, noise: .58, rate: [1, .23], notes: [
      [0, .11, 730, 85, 1, .001], [.145, .17, 330, 105, .41],
      [.33, .32, 228, 80, .21, .012]
    ]},
    bazooka: {wave: 'sine', peak: .018, noise: 6.5, rate: [.08, .74], notes: [
      [0, .49, 78, 432, 1, .11]
    ]},
    rocketBoom: {wave: 'triangle', peak: .122, noise: 1.08, rate: [.45, .035], notes: [
      [0, .16, 182, 58, 1, .003], [.16, .24, 98, 42, .74, .012],
      [.40, .54, 73, 32, .48, .025]
    ]},
    emptyClick: {wave: 'sine', peak: .099, noise: .18, notes: [
      [0, .023, 2300, 1340, 1, .001], [.042, .034, 1250, 630, .74, .001]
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

  function addNoise(target, amount, start, end, rate) {
    // Synthesize a reusable texture without consuming the game's random stream.
    if (!noise) {
      noise = context.createBuffer(1, context.sampleRate, context.sampleRate);
      const data = noise.getChannelData(0);
      let seed = 130;
      for (let i = 0; i < data.length; i++) {
        seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
        data[i] = seed / 2147483648 - 1;
      }
    }
    const source = context.createBufferSource();
    source.buffer = noise;
    if (rate && source.playbackRate) {
      source.playbackRate.setValueAtTime(rate[0], start);
      source.playbackRate.exponentialRampToValueAtTime(rate[1], end);
    }
    const gain = context.createGain();
    gain.gain.value = amount;
    source.connect(gain).connect(target);
    source.start(start);
    source.stop(end);
  }

  function play(name) {
    if (!master || muted || !Object.hasOwn(cues, name)) return;
    const {wave, peak, notes, rate, noise: amount = 0} = cues[name];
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
    for (const [offset, duration, from, to, volume, attack = .004] of notes) {
      const start = t + offset;
      end = start + duration;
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
    if (amount && context.createBuffer) addNoise(envelope, amount, t, end, rate);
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
