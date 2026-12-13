(function (P) {
  const canvas = document.querySelector('canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const {config: c, combat, arena, hud, audio, effects, input, bot} = P;
  canvas.width = c.W;
  canvas.height = c.H;
  input?.init?.(canvas);
  const spawns = arena?.SPAWNS || {player: {x: 100, y: 270}, bot: {x: 860, y: 270}};
  const s = {phase: 'title', difficulty: 'normal', muted: false, score: {player: 0, bot: 0}};
  const bullets = [];
  let brain, resumePhase, previous;

  function resetRound() {
    s.player = combat.createFighter(spawns.player, 'player');
    s.bot = combat.createFighter(spawns.bot, 'bot');
    s.timer = c.roundTime;
    s.countdown = 3;
    bullets.length = 0;
  }
  resetRound();

  function countdown() {
    resetRound();
    brain = bot?.createBot?.(s.difficulty);
    s.phase = 'countdown';
    audio?.play?.('countdown');
  }

  function start(choice) {
    if (s.phase === 'matchEnd') {
      s.phase = 'title';
      return;
    }
    if (s.phase !== 'title' || !['easy', 'normal', 'hard'].includes(choice)) return;
    s.difficulty = choice;
    s.score = {player: 0, bot: 0};
    countdown();
  }

  canvas.addEventListener('pointerdown', e => {
    if (s.phase !== 'title' && s.phase !== 'matchEnd') return;
    const rect = canvas.getBoundingClientRect();
    const x = (e.clientX - rect.left) * c.W / rect.width;
    const y = (e.clientY - rect.top) * c.H / rect.height;
    const choice = hud?.titleChoice;
    start(typeof choice === 'function' ? hud.titleChoice(x, y) : choice || 'normal');
  });
  window.addEventListener('keydown', e => {
    if (!e.repeat && e.key === 'Enter') start(s.difficulty);
  });

  function play(dt) {
    const events = [];
    const intent = input?.intent;
    const opponent = bot?.botIntent?.(brain, s.bot, s.player, dt);
    combat.updateFighter(s.player, intent, dt, bullets, events);
    combat.updateFighter(s.bot, opponent, dt, bullets, events);
    combat.updateBullets(bullets, [s.player, s.bot], dt, events);
    for (const event of events) {
      effects?.spawn?.(event);
      if (['shot', 'hit', 'death'].includes(event.type)) audio?.play?.(event.type);
    }
    s.timer = Math.max(0, s.timer - dt);
    if (s.timer > 1e-9 && s.player.alive && s.bot.alive) return;
    if (s.timer < 1e-9) s.timer = 0;
    if (s.player.hp !== s.bot.hp) s.score[s.player.hp > s.bot.hp ? 'player' : 'bot']++;
    s.phase = Math.max(s.score.player, s.score.bot) >= c.winRounds ? 'matchEnd' : 'roundEnd';
    s.countdown = 2;
    audio?.play?.('round');
  }

  // The PEEK-101 preview exposes a plain one-shot flag without the input API.
  function consumeStubPause() {
    const flag = input && Object.getOwnPropertyDescriptor(input, 'pausePressed');
    return flag?.value === true && flag.configurable && delete input.pausePressed;
  }

  function update(dt) {
    if (input?.consumeMute?.()) {
      audio?.toggleMute?.();
      s.muted = !s.muted;
    }
    if (input?.consumePause?.() ?? consumeStubPause()) {
      if (s.phase === 'paused') s.phase = resumePhase;
      else if (['countdown', 'play'].includes(s.phase)) {
        resumePhase = s.phase;
        s.phase = 'paused';
      }
    }
    if (s.phase === 'paused') return;
    effects?.update?.(dt);
    if (s.phase === 'play') play(dt);
    else if (s.phase === 'countdown' || s.phase === 'roundEnd') {
      const tick = Math.ceil(s.countdown);
      s.countdown = Math.max(0, s.countdown - dt);
      if (s.countdown < 1e-9) {
        if (s.phase === 'roundEnd') countdown();
        else {
          s.countdown = 0;
          s.phase = 'play';
        }
      } else if (s.phase === 'countdown' && Math.ceil(s.countdown) < tick) {
        audio?.play?.('countdown');
      }
    }
  }

  function fighter(f, color) {
    if (!f.alive) return;
    ctx.save();
    ctx.translate(f.x, f.y);
    ctx.rotate(f.angle);
    if (f === s.player && s.phase === 'play') {
      const reach = Math.min(210, arena?.rayHitWall?.(f, f.angle, 210) ?? Infinity);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, reach, -f.spread, f.spread);
      ctx.closePath();
      ctx.fillStyle = '#55ffda20';
      ctx.fill();
      ctx.strokeStyle = '#55ffda80';
      ctx.stroke();
    }
    ctx.fillStyle = '#08121e';
    ctx.fillRect(8, -6, 24, 12);
    ctx.fillStyle = color;
    ctx.fillRect(8, -3, 22, 6);
    ctx.beginPath();
    ctx.arc(0, 0, c.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#09111d';
    ctx.stroke();
    ctx.fillStyle = '#122333';
    ctx.fillRect(3, -9, 7, 18);
    ctx.restore();
  }

  function draw() {
    ctx.fillStyle = '#101c29';
    ctx.fillRect(0, 0, c.W, c.H);
    ctx.fillStyle = '#1a2a39';
    for (let x = 0; x < c.W; x += 40) ctx.fillRect(x, 0, 1, c.H);
    for (let y = 0; y < c.H; y += 40) ctx.fillRect(0, y, c.W, 1);
    for (const {x, y, w, h} of arena?.WALLS || []) {
      ctx.fillStyle = '#091420';
      ctx.fillRect(x, y + 6, w, h);
      ctx.fillStyle = '#35495e';
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = '#58718a';
      ctx.fillRect(x, y, w, 3);
    }
    fighter(s.player, '#57efce');
    fighter(s.bot, '#ff7364');
    ctx.fillStyle = '#ffe497';
    for (const b of bullets) ctx.fillRect(b.x - 2, b.y - 2, 4, 4);
    ctx.save();
    effects?.draw?.(ctx);
    ctx.restore();
    ctx.save();
    hud?.draw?.(ctx, s);
    ctx.restore();
  }

  function frame(now) {
    const dt = Math.min(0.05, (now - (previous ?? now)) / 1000);
    previous = now;
    input?.update?.(dt, s.player);
    update(dt);
    draw();
    input?.endFrame?.();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})(window.PEEK);
