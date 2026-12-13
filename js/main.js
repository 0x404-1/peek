(function (P) {
  const canvas = document.querySelector('canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d', {alpha: false});
  const {config: c, combat, arena, hud, audio, effects, input, bot} = P;
  canvas.width = c.W;
  canvas.height = c.H;
  input?.init?.(canvas);
  const spawns = arena?.SPAWNS || {player: {x: 100, y: 270}, bot: {x: 860, y: 270}};
  const s = {phase: 'title', difficulty: 'normal', muted: false, weapon: 'rifle'};
  const bullets = [];
  let brain, resumePhase, previous;
  const stopDuration = .034, shakeDuration = .115, aimLength = 74;
  let hitStop, shake, reveal, reloadQueued;

  function teamStats() {
    return {
      shots: 0, hits: 0, damage: 0, bestRound: null,
      get accuracy() { return this.shots ? 100 * this.hits / this.shots : 0; }
    };
  }

  function resetMatch() {
    s.score = {player: 0, bot: 0};
    s.stats = {player: teamStats(), bot: teamStats()};
    s.round = 0;
  }

  function resetRound() {
    // PEEK-141: fair duel — the bot mirrors the player's weapon this wave.
    s.player = combat.createFighter(spawns.player, 'player', s.weapon);
    s.bot = combat.createFighter(spawns.bot, 'bot', s.weapon);
    s.timer = c.roundTime;
    s.bothDown = false;
    s.countdown = 3;
    bullets.length = 0;
    hitStop = shake = reveal = 0;
    reloadQueued = false;
  }
  resetMatch();
  resetRound();

  function countdown() {
    s.round++;
    resetRound();
    brain = bot?.createBot?.(s.difficulty);
    s.phase = 'countdown';
    audio?.play?.('countdown');
  }

  function startMatch(choice) {
    s.difficulty = choice;
    // PEEK-141: carry the title weapon selection into the match.
    if (hud?.weaponChoice) s.weapon = hud.weaponChoice() || s.weapon;
    resetMatch();
    countdown();
  }

  function returnToTitle() {
    resetMatch();
    resetRound();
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
      if (['easy', 'normal', 'hard', 'expert'].includes(choice)) startMatch(choice);
    } else if (!reveal) {
      pendingAction = hud?.menuChoice?.(s.phase, x, y);
      if (pendingAction) e.preventDefault();
    }
  });
  window.addEventListener('keydown', e => {
    if (e.repeat || pendingAction) return;
    // PEEK-141: keys 1-6 pick the weapon on the title screen.
    if (s.phase === 'title' && e.key >= '1' && e.key <= '6') {
      const names = typeof hud?.weaponList === 'function' ? hud.weaponList() : [];
      if (names[+e.key - 1]) {
        hud.setWeapon?.(names[+e.key - 1]);
        audio?.play?.('click');
      }
      return;
    }
    if (e.key !== 'Enter') return;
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
    const playerHP = s.player.hp, botHP = s.bot.hp;
    combat.updateBullets(bullets, [s.player, s.bot], dt, events);
    // Count HP actually lost, including a partial final hit.
    s.stats.player.damage += botHP - s.bot.hp;
    s.stats.bot.damage += playerHP - s.player.hp;
    for (const event of events) {
      if (event.type === 'shot') s.stats[event.team].shots++;
      if (event.type === 'hit') {
        // Shot events identify the shooter, hit events identify the victim.
        s.stats[event.team === 'player' ? 'bot' : 'player'].hits++;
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
    // Resolve only after all impacts in this update, even at match point.
    s.bothDown = !s.player.alive && !s.bot.alive;
    if (!s.bothDown && s.player.hp !== s.bot.hp) {
      const winner = s.player.hp > s.bot.hp ? 'player' : 'bot';
      s.score[winner]++;
      const stats = s.stats[winner];
      const seconds = c.roundTime - s.timer;
      if (!stats.bestRound || seconds < stats.bestRound.seconds) {
        stats.bestRound = {round: s.round, seconds};
      }
    }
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

  const mint = '#57efce', coral = '#ff7364', outline = '#06101a';

  function rect(g, color, x, y, w, h) {
    g.fillStyle = color;
    g.fillRect(x, y, w, h);
  }

  function line(g, color, width, x, y, u, v) {
    g.strokeStyle = color;
    g.lineWidth = width;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(u, v);
    g.stroke();
  }

  function floor(g) {
    // A private sequence keeps wear patterns stable without consuming game RNG.
    let seed = 126;
    function noise() {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    }
    const light = g.createRadialGradient(480, 270, 50, 480, 270, 555);
    light.addColorStop(0, '#263945');
    light.addColorStop(1, '#0e1b28');
    rect(g, light, 0, 0, c.W, c.H);
    for (let y = 0; y < c.H; y += 90) {
      for (let x = 0; x < c.W; x += 96) {
        rect(g, noise() < .5 ? '#050f1912' : '#99c4dd08', x, y, 96, 90);
        rect(g, '#08121d77', x, y, 96, 1);
        rect(g, '#08121d77', x, y, 1, 90);
        rect(g, '#b3cfe512', x, y+1, 96, 1);
        for (const dx of [5, 89]) for (const dy of [5, 83]) {
          rect(g, '#070f1859', x+dx, y+dy, 2, 2);
        }
      }
    }
    // Recessed drains and painted traffic lanes along the loading apron.
    for (const x of [181, 769]) {
      rect(g, '#0e1c27', x, 0, 10, c.H);
      for (let y = 0; y < c.H; y += 6) rect(g, '#344855', x, y, 10, 2);
    }
    for (const y of [94, 444]) {
      rect(g, '#c6ac6459', 0, y, c.W, 2);
      for (let x = 8; x < c.W; x += 32) rect(g, '#c6ac6440', x, y+5, 16, 2);
    }
    for (const {x,y,w,h} of arena?.WALLS || []) {
      if (w < 50) continue;
      for (const dx of [-1,1]) for (const dy of [-1,1]) {
        const a = dx < 0 ? x-7 : x+w+7, b = dy < 0 ? y-7 : y+h+7;
        rect(g, '#cab37480', a, b, -dx*13, -dy*2);
        rect(g, '#cab37480', a, b, -dx*2, -dy*13);
      }
    }
    g.textAlign = 'center';
    g.font = '900 31px monospace';
    g.fillStyle = '#b5c9d238';
    g.fillText('BAY  07', 480, 281);
    for (const dir of [-1,1]) {
      for (let i = 0; i < 3; i++) {
        const x = 480 + dir * (207+i*17);
        for (const dy of [-1,1]) line(g, '#b3cddd36', 4, x, 270+dy*10, x-dir*9, 270);
      }
    }
    for (let i = 0; i < 17000; i++) {
      rect(g, i%2 ? '#e4f2ff0c' : '#02091427', noise()*c.W, noise()*c.H, 1+noise()*2, 1);
    }
    for (let i = 0; i < 180; i++) {
      const x = noise()*c.W, y = noise()*c.H;
      line(g, '#a5bfce10', 1, x, y, x+noise()*24, y-noise()*10);
    }
  }

  function spawnPad(g, point, color, label) {
    g.save();
    g.translate(point.x, point.y);
    const glow = g.createRadialGradient(0, 0, 10, 0, 0, 85);
    glow.addColorStop(0, color+'35');
    glow.addColorStop(1, color+'00');
    rect(g, glow, -85, -85, 170, 170);
    g.strokeStyle = color+'66';
    g.lineWidth = 2;
    for (let i = 0; i < 4; i++) {
      g.beginPath();
      g.arc(0, 0, 51, i*Math.PI/2+.15, (i+1)*Math.PI/2-.15);
      g.stroke();
    }
    g.fillStyle = color+'99';
    g.font = 'bold 12px monospace';
    g.fillText(label, 0, 39);
    g.restore();
  }

  function cover(g, {x,y,w,h}, number) {
    g.save();
    g.translate(x,y);
    const crate = w >= 50, large = w >= 100;
    const lid = h - 9;
    // The front lip and the raised top stay inside the collision box.
    g.shadowColor = '#020811bb';
    g.shadowBlur = 8;
    g.shadowOffsetX = 3;
    g.shadowOffsetY = 6;
    rect(g, outline, 0, 0, w, h);
    g.shadowColor = 'transparent';
    rect(g, large ? '#543f32' : '#253743', 1, lid, w-2, 8);
    const top = g.createLinearGradient(0, 0, w*.4, lid);
    top.addColorStop(0, large ? '#b78b59' : '#708796');
    top.addColorStop(1, large ? '#805839' : '#425968');
    rect(g, top, 1, 1, w-2, lid-1);
    rect(g, '#daeafa88', 1, 1, w-2, 2);
    rect(g, '#ffffff30', 1, 3, 2, lid-3);
    rect(g, '#07121f90', 1, lid-2, w-2, 2);
    if (crate) {
      rect(g, '#08172550', 6, 6, w-12, lid-12);
      for (let u=10; u<w-8; u+=8) rect(g, '#07152244', u, 7, 2, lid-14);
      for (const v of [8, lid-8]) {
        const end = lid-v;
        line(g, '#101d2899', 6, 8, v+1, w-8, end+1);
        line(g, large ? '#ba8c58' : '#758d9c', 4, 8, v, w-8, end);
      }
      for (const u of [3,w-11]) {
        rect(g, '#263442', u, 3, 8, 6);
        rect(g, '#182631', u, lid-8, 8, 14);
        rect(g, '#93a9b6', u+2, lid-6, 4, 3);
      }
      if (large) {
        rect(g, '#302e2c', w/2-19, lid/2-9, 38, 18);
        g.fillStyle = '#ffdc9c';
        g.font = 'bold 13px monospace';
        g.fillText('C-'+number, w/2, lid/2+5);
      }
    } else {
      rect(g, '#192f40', 5, 6, w-10, lid-12);
      for (let v=10; v<lid-8; v+=6) rect(g, '#435867', 6, v, w-12, 2);
      for (const v of [6,lid-14]) {
        rect(g, '#192531', 3, v, w-6, 8);
        for (let u=5; u<w-7; u+=9) line(g, '#e4b564', 4, u, v+7, u+4, v+1);
      }
    }
    g.restore();
  }

  function buildArena() {
    const layer = document.createElement?.('canvas');
    if (!layer) return; // Headless logic tests have no DOM canvas factory.
    layer.width = c.W;
    layer.height = c.H;
    const g = layer.getContext('2d', {alpha: false});
    floor(g);
    spawnPad(g, spawns.player, mint, 'A');
    spawnPad(g, spawns.bot, coral, 'B');
    let number = 0;
    for (const wall of arena?.WALLS || []) cover(g, wall, wall.w >= 100 ? ++number : 0);
    return layer;
  }
  const scenery = buildArena();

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
    // Bright shoulder plates and visor keep team and facing readable at phone scale.
    rect(ctx, outline, 9, -5, 24, 10);
    rect(ctx, '#a9b9c8', 18, -2, 12, 4);
    rect(ctx, color, 10, -3, 12, 6);
    rect(ctx, '#fff1c0', 28, -3, 3, 6);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(0, 0, c.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = outline;
    ctx.stroke();
    rect(ctx, '#102534', -13, -7, 6, 14);
    for (const side of [-1,1]) {
      line(ctx, outline, 7, 4, side*11, 16, side*4);
      line(ctx, color, 4, 4, side*11, 15, side*5);
      line(ctx, '#ffffff99', 2, -5, side*12, 2, side*12);
    }
    ctx.fillStyle = '#0d2230';
    ctx.beginPath();
    ctx.arc(-1, 0, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-4, -7);
    ctx.lineTo(8, 0);
    ctx.lineTo(-4, 7);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.restore();
  }

  function draw() {
    ctx.save();
    if (shake > 0 && s.phase !== 'paused') {
      // Only a translated backdrop can expose the canvas edges.
      rect(ctx, outline, 0, 0, c.W, c.H);
      // Deterministic offsets leave the combat and bot random streams alone.
      const strength = 2.5 * shake / shakeDuration;
      const t = shakeDuration - shake;
      ctx.translate(strength * Math.cos(167*t), strength * .65 * Math.sin(119*t));
    }
    if (scenery) ctx.drawImage(scenery, 0, 0);
    fighter(s.player, mint);
    fighter(s.bot, coral);
    ctx.fillStyle = '#ffe497';
    for (const b of bullets) ctx.fillRect(b.x - 2, b.y - 2, 4, 4);
    effects?.draw?.(ctx);
    ctx.restore();
    ctx.save();
    // Let the marker and burst show before the opaque end banner covers them.
    // Only the presentation changes. Scoring and round transitions use s.
    const showFall = !s.bothDown && reveal > 0 && (s.phase === 'roundEnd' || s.phase === 'matchEnd');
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
