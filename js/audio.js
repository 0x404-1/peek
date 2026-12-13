(function (P) {
  let context, master, muted = false;
  const Audio = window.AudioContext || window.webkitAudioContext;
  // Start frequency, end frequency, duration, oscillator, peak gain.
  const voices = {
    shot: [190, 38, .085, 'sawtooth', .12],
    hit: [930, 320, .09, 'square', .07],
    death: [260, 32, .48, 'triangle', .28],
    countdown: [640, 640, .13, 'sine', .16],
    round: [330, 990, .43, 'triangle', .22],
    click: [1100, 720, .06, 'sine', .14]
  };

  function unlock() {
    if (!Audio) return;
    if (!context) {
      context = new Audio();
      master = context.createGain();
      master.gain.value = muted ? 0 : 1;
      master.connect(context.destination);
    }
    if (context.state !== 'running') context.resume().catch(() => {});
  }
  for (const name of ['pointerdown', 'keydown', 'touchend']) {
    window.addEventListener(name, unlock, true);
  }

  function play(name) {
    if (!master || muted || !voices[name]) return;
    const [from, to, duration, type, volume] = voices[name];
    const t = context.currentTime;
    const osc = context.createOscillator();
    const gain = context.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(to, t + duration);
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(volume, t + .004);
    gain.gain.exponentialRampToValueAtTime(.0001, t + duration);
    osc.connect(gain).connect(master);
    osc.start(t);
    osc.stop(t + duration);
  }

  function toggleMute() {
    muted = !muted;
    if (master) master.gain.value = muted ? 0 : 1;
    play('click');
    return muted;
  }
  P.audio = {play, toggleMute};
})(window.PEEK);
