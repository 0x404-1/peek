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
  const stopDuration = .034, shakeDuration = .115, aimLength = 74;
  let hitStop, shake, reveal, reloadQueued;

  function resetRound() {
    s.player = combat.createFighter(spawns.player, 'player');
    s.bot = combat.createFighter(spawns.bot, 'bot');
    s.timer = c.roundTime;
    s.countdown = 3;
    bullets.length = 0;
    hitStop = shake = reveal = 0;
    reloadQueued = false;
  }
  resetRound();

  function countdown() {
    resetRound();
    brain = bot?.createBot?.(s.difficulty);
    s.phase = 'countdown';
    audio?.play?.('countdown');
  }

  function startMatch(choice) {
    s.difficulty = choice;
    s.score = {player: 0, bot: 0};
    countdown();
  }

  function returnToTitle() {
    resetRound();
    s.score = {player: 0, bot: 0};
    s.phase = 'title';
  }

  // A pointerdown can be followed by mousedown or touchstart. Consume the
  // whole menu press before polling gameplay input on the next frame.
  let pendingAction;
  function applyMenuAction() {
    const action = pendingAction;
    pendingAction = null;
    input?.reset?.();
    audio?.play?.('click');
    if (action === 'resume') s.phase = resumePhase;
    else if (action === 'restart') startMatch(s.difficulty);
    else if (action === 'title') returnToTitle();
  }

  canvas.addEventListener('pointerdown', e => {
    if (e.button > 0 || pendingAction) return;
    if (s.phase !== 'title' && s.phase !== 'paused' && s.phase !== 'matchEnd') return;
    const rect = canvas.getBoundingClientRect();
    const x = (e.clientX - rect.left) * c.W / rect.width;
    const y = (e.clientY - rect.top) * c.H / rect.height;
    if (s.phase === 'title') {
      const choice = typeof hud?.titleChoice === 'function' ? hud.titleChoice(x, y) : 'normal';
      if (['easy', 'normal', 'hard'].includes(choice)) startMatch(choice);
    } else if (!reveal) {
      pendingAction = hud?.menuChoice?.(s.phase, x, y);
      if (pendingAction) e.preventDefault();
    }
  });
  window.addEventListener('keydown', e => {
    if (e.repeat || e.key !== 'Enter' || pendingAction) return;
    if (s.phase === 'title') startMatch(s.difficulty);
    else if (s.phase === 'matchEnd') returnToTitle();
  });

  function play(dt) {
    const events = [];
    const intent = reloadQueued ? {...input?.intent, reload: true} : input?.intent;
    reloadQueued = false;
    const opponent = bot?.botIntent?.(brain, s.bot, s.player, dt);
    combat.updateFighter(s.player, intent, dt, bullets, events);
    combat.updateFighter(s.bot, opponent, dt, bullets, events);
    combat.updateBullets(bullets, [s.player, s.bot], dt, events);
    for (const event of events) {
      if (event.type === 'hit') {
        hitStop = stopDuration;
        if (event.team === 'player') shake = shakeDuration;
      }
      if (event.type === 'death') reveal = .45;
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
    // Keep input, rendering and camera motion live while game time is stopped.
    shake = Math.max(0, shake - dt);
    if (hitStop > 0) {
      const held = Math.min(dt, hitStop);
      hitStop -= held;
      dt -= held;
      if (dt <= 0) {
        if (s.phase === 'play' && input?.intent?.reload) reloadQueued = true;
        return;
      }
    }
    reveal = Math.max(0, reveal - dt);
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
    ctx.save();
    ctx.translate(f.x, f.y);
    if (!f.alive) {
      // Dead fighters retain their final coordinates until the next spawn.
      ctx.fillStyle = '#09111dcc';
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = color;
      ctx.fillRect(-9, -2, 18, 4);
      ctx.fillRect(-2, -9, 4, 18);
      ctx.restore();
      return;
    }
    ctx.rotate(f.angle);
    if (f === s.player && s.phase === 'play') {
      const reach = Math.min(aimLength, arena?.rayHitWall?.(f, f.angle, aimLength) ?? Infinity);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, reach, -f.spread, f.spread);
      ctx.closePath();
      ctx.fillStyle = '#55ffda60';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#79ffe2ed';
      ctx.stroke();
    }
    ctx.fillStyle = '#08121e';
    ctx.fillRect(8, -6, 25, 12);
    ctx.fillStyle = color;
    ctx.fillRect(8, -3, 23, 6);
    ctx.fillStyle = '#fff5ce';
    ctx.fillRect(27, -4, 4, 8);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(0, 0, c.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#09111d';
    ctx.stroke();
    ctx.fillStyle = '#122333';
    ctx.beginPath();
    ctx.moveTo(-3, -10);
    ctx.lineTo(12, 0);
    ctx.lineTo(-3, 10);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function draw() {
    ctx.fillStyle = '#101c29';
    ctx.fillRect(0, 0, c.W, c.H);
    ctx.save();
    if (shake > 0 && s.phase !== 'paused') {
      // Deterministic offsets leave the combat and bot random streams alone.
      const strength = 2.5 * shake / shakeDuration;
      const t = shakeDuration - shake;
      ctx.translate(strength * Math.cos(167*t), strength * .65 * Math.sin(119*t));
    }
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
    effects?.draw?.(ctx);
    ctx.restore();
    ctx.save();
    // Let the marker and burst show before the opaque end banner covers them.
    // Only the presentation changes. Scoring and round transitions use s.
    const showFall = reveal > 0 && (s.phase === 'roundEnd' || s.phase === 'matchEnd');
    hud?.draw?.(ctx, showFall ? {...s, phase: 'play'} : s);
    ctx.restore();
  }

  function frame(now) {
    const dt = Math.min(0.05, (now - (previous ?? now)) / 1000);
    previous = now;
    if (pendingAction) applyMenuAction();
    input?.update?.(dt, s.player);
    update(dt);
    draw();
    input?.endFrame?.();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})(window.PEEK);
