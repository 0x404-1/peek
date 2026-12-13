(function (P) {
  const c = P.config;
  const white = '#eff8ff', mint = '#57efce', red = '#ff7364';
  const dim = '#abc0d5', ink = '#081421';
  // PEEK-131: Expert added above Hard (4 buttons, same total span centred).
  const choices = ['easy', 'normal', 'hard', 'expert'].map((level, i) => ({
    level, x: 81 + 204 * i, y: 302, w: 186, h: 68
  }));

  // PEEK-133: arena map choice, a second row under the difficulty buttons.
  // Clicking a map switches PEEK.arena immediately and returns undefined
  // (main.js only starts a match for difficulty levels), so both rows can
  // coexist with zero main.js changes. Selection persists for the session.
  const maps = P.arena && typeof P.arena.maps === 'function' ? P.arena.maps() : [];
  let map = P.arena && typeof P.arena.mapName === 'function' ? P.arena.mapName() : maps[0];
  const mapChoices = maps.map((name, i) => ({
    name, x: 288 + 198 * i, y: 384, w: 186, h: 48
  }));

  // PEEK-141: title-screen weapon choice. Feel lines are presentation copy;
  // every live stat stays in PEEK.config.weapons (PEEK-140) — the HUD never
  // owns combat numbers. Selection persists for the session; the bot mirrors
  // the player's weapon each match (main.js spawns both with this choice).
  const WEAPONS = [
    {name: 'pistol', feel: 'Steady, mild kick'},
    {name: 'rifle', feel: 'All-round auto, trustworthy'},
    {name: 'smg', feel: 'Fast spray, light hits'},
    {name: 'shotgun', feel: 'Six-pellet blast up close'},
    {name: 'sniper', feel: 'One shot, one kill'},
    {name: 'bazooka', feel: 'Two rockets, big splash'}
  ];
  let weapon = 'rifle';
  const weaponChoices = WEAPONS.map((w, i) => ({
    name: w.name, feel: w.feel, x: 16 + 156 * i, y: 453, w: 148, h: 52
  }));
  function setWeapon(name) {
    if (WEAPONS.some(w => w.name === name)) weapon = name;
    return weapon;
  }
  function weaponChoice() { return weapon; }
  function weaponList() { return WEAPONS.map(w => w.name); }

  const titleToggle = {x: 680, y: 24, w: 256, h: 58};
  const pauseToggle = {x: 322, y: 402, w: 316, h: 54};

  function toggleAt(b, x, y) {
    if (x < b.x || x >= b.x + b.w || y < b.y || y >= b.y + b.h) return false;
    P.input?.toggleAutoFire?.();
    return true;
  }

  function drawToggle(ctx, b) {
    const on = P.input?.autoFire;
    box(ctx, b.x, b.y, b.w, b.h, '#22374b');
    text(ctx, 'AUTO-FIRE', b.x + 18, b.y + b.h / 2, 21, white, 'left');
    box(ctx, b.x + b.w - 88, b.y + 8, 80, b.h - 16, on ? mint : '#101e30');
    text(ctx, on ? 'ON' : 'OFF', b.x + b.w - 48, b.y + b.h / 2, 21, on ? ink : dim);
  }

  function titleChoice(x, y) {
    if (toggleAt(titleToggle, x, y)) {
      P.audio?.play?.('click');
      return;
    }
    const wb = weaponChoices.find(b => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h);
    if (wb) {                               // a weapon pick is not a match start
      weapon = wb.name;
      P.audio.play('click');
      return undefined;
    }
    const mb = mapChoices.find(b => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h);
    if (mb) {
      map = mb.name;
      if (typeof P.arena?.setMap === 'function') P.arena.setMap(map);
      P.audio.play('click');
      return undefined;                       // a map switch is not a match start
    }
    const choice = choices.find(b => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h);
    if (choice) P.audio.play('click');
    return choice?.level;
  }

  function text(ctx, label, x, y, size, color = white, align = 'center', outline = false) {
    ctx.font = 'bold ' + size + 'px Arial, sans-serif';
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    if (outline) {
      ctx.strokeStyle = ink;
      ctx.lineWidth = 4;
      ctx.lineJoin = 'round';
      ctx.strokeText(label, x, y);
    }
    ctx.fillText(label, x, y);
  }

  function box(ctx, x, y, w, h, color) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  }

  function title(ctx, muted) {
    box(ctx, 0, 0, c.W, c.H, '#06101e');
    drawToggle(ctx, titleToggle);
    text(ctx, 'Stop. Aim. Fire.', 480, 78, 16, mint);
    ctx.save();
    ctx.translate(480, 166);
    ctx.transform(1, 0, -.15, 1, 0, 0);
    for (const side of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        box(ctx, side * (219 + 19*i) - 6, -43, 12, 86, ['#57efce','#287570','#184350'][i]);
      }
    }
    text(ctx, 'PEEK', 0, 8, 136);
    ctx.restore();
    text(ctx, 'CHOOSE DIFFICULTY', 480, 267, 18, dim);
    for (const b of choices) {
      const normal = b.level === 'normal';
      const expert = b.level === 'expert';
      box(ctx, b.x, b.y, b.w, b.h, normal ? mint : expert ? '#3d1f28' : '#22374b');
      box(ctx, b.x, b.y + b.h - 4, b.w, 4, normal ? '#28a999' : expert ? red : '#44617a');
      text(ctx, b.level.toUpperCase(), b.x + b.w/2, b.y + 34, 24, normal ? ink : white);
    }
    // PEEK-133: arena map row — selected map is lit, click to switch.
    for (const b of mapChoices) {
      const sel = b.name === map;
      box(ctx, b.x, b.y, b.w, b.h, sel ? '#22374b' : '#0d1c2c');
      box(ctx, b.x, b.y + b.h - 4, b.w, 4, sel ? mint : '#44617a');
      text(ctx, b.name.toUpperCase(), b.x + b.w/2, b.y + 19, 19, sel ? white : dim);
      if (sel) text(ctx, 'ACTIVE', b.x + b.w/2, b.y + 37, 11, mint);
    }
    // PEEK-141: weapon row — keyboard 1-6 or tap; selected is lit.
    text(ctx, 'CHOOSE WEAPON · KEYS 1-6 OR TAP', 480, 443, 13, dim);
    for (const wb of weaponChoices) {
      const sel = wb.name === weapon;
      const key = weaponList().indexOf(wb.name) + 1;
      box(ctx, wb.x, wb.y, wb.w, wb.h, sel ? mint : '#0d1c2c');
      box(ctx, wb.x, wb.y + wb.h - 4, wb.w, 4, sel ? '#28a999' : '#44617a');
      box(ctx, wb.x + 5, wb.y + 5, 16, 14, sel ? '#28a999' : '#22374b');
      text(ctx, String(key), wb.x + 13, wb.y + 12, 10, sel ? ink : white);
      text(ctx, wb.name.toUpperCase(), wb.x + wb.w / 2, wb.y + 24, 17, sel ? ink : white);
      text(ctx, wb.feel, wb.x + wb.w / 2, wb.y + 40, 10, sel ? '#083b31' : dim);
    }
    // PEEK-124 phone-readability contract: the WASD controls line stays >= 20px.
    text(ctx, 'Bot mirrors your weapon · Wood takes half damage · Doors break open · First to ' + c.winRounds,
      480, 517, 15, dim);
    text(ctx, 'WASD · Mouse or right stick aim+fire · R reload · P pause · M ' + (muted ? 'unmute' : 'mute'),
      480, 533, 20, dim);
  }

  function status(ctx, s) {
    const nearTop = (s.phase === 'play' || s.bothDown) && Math.min(s.player.y, s.bot.y) < 76;
    ctx.save();
    box(ctx, 0, 0, c.W, 58, nearTop ? '#06101e66' : '#06101ee6');
    for (const team of ['player', 'bot']) {
      const left = team === 'player';
      const x = left ? 22 : 690, color = left ? mint : red;
      const hp = s[team].hp;
      text(ctx, left ? 'YOU' : 'BOT', x, 20, 17, color, 'left', nearTop);
      text(ctx, hp + ' HP', x + 248, 20, 17, white, 'right', nearTop);
      box(ctx, x, 36, 248, 9, '#26374a');
      const width = 248 * hp / c.hp;
      box(ctx, left ? x : x + 248 - width, 36, width, 9, color);
      for (let i = 0; i < c.winRounds; i++) {
        box(ctx, left ? 295 + i*17 : 653 - i*17, 24, 12, 12, i < s.score[team] ? color : '#31465a');
      }
      text(ctx, s.score[team], left ? 400 : 560, 31, 30, color, 'center', nearTop);
    }
    if (s.phase !== 'roundEnd' && s.phase !== 'matchEnd' && s.player.alive && s.bot.alive) {
      const t = Math.ceil(s.timer);
      text(ctx, Math.floor(t/60) + ':' + String(t%60).padStart(2,'0'), 480, 31, 28, t <= 10 ? red : white, 'center', nearTop);
    }
    ctx.restore();
    ammo(ctx, s);
    text(ctx, s.difficulty.toUpperCase(), 18, 516, 20, white, 'left');
    text(ctx, s.muted ? 'MUTED' : 'SOUND ON', 942, 516, 20, white, 'right');
  }

  // Each 168px slot has 36px clearance on either side for a fighter,
  // facing indicator and camera shake. Two fighters can block at most two slots.
  function blocksAmmo(f, center) {
    return f.y >= 458 && Math.abs(f.x - center) < 120;
  }

  function ammo(ctx, s) {
    const p = s.player;
    // PEEK-141: live magazine and reload stats come from the weapon profile
    // (PEEK-140); fighters without a weapon keep the legacy board values.
    const w = c.weapons[p.weapon] || c;
    const mag = p.weapon ? c.capacity(p.weapon, P.input?.autoFire) : w.mag;
    const rockets = p.weapon === 'bazooka';
    let x = 480;
    if (blocksAmmo(p, x) || blocksAmmo(s.bot, x)) {
      x = blocksAmmo(p, 240) || blocksAmmo(s.bot, 240) ? 720 : 240;
    }
    box(ctx, x - 84, 494, 168, 38, '#06101e99');
    text(ctx, rockets ? 'BAZOOKA' : p.weapon ? p.weapon.toUpperCase() : 'AMMO',
      x - 76, 506, 11, mint, 'left');
    if (p.burstPause && p.weapon === 'rifle' && !p.reloading) {
      text(ctx, 'BURST PAUSE', x + 76, 506, 14, '#ffe497', 'right');
      box(ctx, x - 76, 522, 152 * (1 - p.burstPause / c.rifleBurst.pause), 5, '#ffe497');
    } else if (p.reloading) {
      text(ctx, 'RELOADING', x + 76, 506, 11, '#abc0d5', 'right');
      box(ctx, x - 76, 522, 152 * (1 - p.reloading / w.reloadTime), 5, mint);
    } else {
      text(ctx, Math.min(p.ammo, mag) + ' / ' + mag + (rockets ? ' rockets' : ''),
        x + 76, 506, 12, p.ammo <= Math.min(5, mag) ? red : white, 'right');
      const pitch = Math.min(4, 152 / mag);
      for (let i = 0; i < mag; i++) {
        box(ctx, x + 76 - (mag - i) * pitch + (pitch - 2), 517, 2, 13,
          i < p.ammo ? mint : '#526980');
      }
    }
  }

  /* PEEK-136: fixed visible twin sticks. Both bases are always drawn on
   * touch devices (move bottom-left, aim/fire bottom-right). An active
   * stick draws its base at its (possibly floating) origin with the knob
   * following the thumb, clamped to the ring; an idle stick rests at its
   * home with a dimmed ring and a centred knob. PEEK-152: the aim stick
   * also draws its fire ring (sticks.aim.fireRadius) so the aim-vs-fire
   * boundary is visible; the ring tints hot while firing. */
  function sticks(ctx) {
    const homes = P.input.stickHomes ||
      { move: { x: 136, y: 458 }, aim: { x: 824, y: 458 } };
    for (const key of ['move', 'aim']) {
      const stick = P.input.sticks && P.input.sticks[key];
      if (!stick) continue;                  // tolerant of partial HUD stubs
      const home = homes[key];
      const ox = stick.active ? stick.ox : home.x;
      const oy = stick.active ? stick.oy : home.y;
      const live = stick.active && stick.mag > stick.deadzone;
      const k = Math.min(1, stick.radius / (stick.mag || 1));
      ctx.beginPath();
      ctx.arc(ox, oy, stick.radius, 0, 2*Math.PI);
      ctx.strokeStyle = live ? '#ffffff99' : '#ffffff2e';
      ctx.lineWidth = 2;
      ctx.stroke();
      /* PEEK-152: fire ring on the aim stick — the visible boundary
       * between the aim zone (fine turning, no shots) and the outer
       * firing ring. Tints hot while the stick is actually firing. */
      if (stick.fireRadius > 0) {
        const hot = stick.active && stick.mag > stick.fireRadius;
        ctx.beginPath();
        ctx.arc(ox, oy, stick.fireRadius, 0, 2*Math.PI);
        ctx.strokeStyle = hot ? '#ff8a70cc' : '#ffffff42';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      const kx = ox + (stick.active ? stick.dx * k : 0);
      const ky = oy + (stick.active ? stick.dy * k : 0);
      ctx.beginPath();
      ctx.arc(kx, ky, 18, 0, 2*Math.PI);
      ctx.fillStyle = live ? '#ffffff88' : '#ffffff1f';
      ctx.fill();
    }
    if (touchDebug) touchDebugOverlay(ctx);
  }

  /* PEEK-137: temporary touch-mapping debug overlay — HIDDEN by default.
   * Enable with ?debug=touch in the URL or PEEK.hud.setTouchDebug(true).
   * Shows the raw touch point, stick origin/vector and the live Intent
   * (move/aim/fire) so phone geometry (element-box vs drawn content) can
   * be verified on device. Ships hidden; explicit opt-in only. */
  let touchDebug = false;
  try {
    if (typeof location !== 'undefined' &&
        /[?&]debug=touch\b/.test(location.search || '')) touchDebug = true;
  } catch (err) { /* no location (Node tests) — stays off */ }
  function setTouchDebug(v) { touchDebug = !!v; }

  function touchDebugOverlay(ctx) {
    const it = P.input.intent || { move: { x: 0, y: 0 }, aimAngle: 0, firing: false };
    const st = P.input.sticks || {};
    ctx.save();
    ctx.font = '11px monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#050b13cc';
    ctx.fillRect(8, 130, 244, 88);
    ctx.strokeStyle = '#7ee78766';
    ctx.lineWidth = 1;
    ctx.strokeRect(8, 130, 244, 88);
    ctx.fillStyle = '#7ee787';
    for (let i = 0; i < 2; i++) {
      const key = i === 0 ? 'move' : 'aim';
      const s = st[key];
      if (!s || !s.active) {
        ctx.fillText((i ? 'R' : 'L') + ' t(-) o(-) v(-)', 16, 150 + i * 20);
        continue;
      }
      const tx = Math.round(s.ox + s.dx), ty = Math.round(s.oy + s.dy);
      ctx.fillText((i ? 'R' : 'L') + ' t' + tx + ',' + ty +
        ' o' + Math.round(s.ox) + ',' + Math.round(s.oy) +
        ' v' + Math.round(s.dx) + ',' + Math.round(s.dy) +
        ' |' + s.mag.toFixed(0) + '|', 16, 150 + i * 20);
      ctx.strokeStyle = '#7ee787';
      ctx.beginPath();                      // crosshair at the raw touch point
      ctx.moveTo(tx - 9, ty); ctx.lineTo(tx + 9, ty);
      ctx.moveTo(tx, ty - 9); ctx.lineTo(tx, ty + 9);
      ctx.stroke();
    }
    const mm = it.move || { x: 0, y: 0 };
    ctx.fillText('mv(' + mm.x.toFixed(2) + ',' + mm.y.toFixed(2) + ')|' +
      Math.hypot(mm.x, mm.y).toFixed(2) + '| aim(' +
      (it.aimAngle * 180 / Math.PI).toFixed(1) + ') ' +
      (it.firing ? 'FIRE' : '---'), 16, 190);
    ctx.restore();
  }

  // pointerMode returns to none/mouse between touches. Keep the controls
  // available for the next thumb press, including on hybrid devices.
  // PEEK-136: prefer the input module's touchCapable (single source of
  // truth for "always draw the twin sticks / buttons on this device").
  let touchUI = (typeof P.input?.touchCapable === 'boolean')
    ? P.input.touchCapable
    : (window.matchMedia?.('(pointer: coarse)').matches ??
       (window.navigator?.maxTouchPoints > 0));
  function pointer(e) {
    if (e.pointerType === 'mouse' || e.pointerType === 'touch') {
      touchUI = e.pointerType === 'touch';
    }
  }
  window.addEventListener?.('pointerdown', pointer);
  window.addEventListener?.('pointermove', pointer);
  window.addEventListener?.('touchstart', () => { touchUI = true; }, {passive: true});
  window.addEventListener?.('keydown', () => { touchUI = false; });

  function buttonIcon(ctx, id, paused, muted) {
    if (id === 'pause') {
      if (paused) {
        ctx.beginPath();
        ctx.moveTo(-6, -9);
        ctx.lineTo(9, 0);
        ctx.lineTo(-6, 9);
        ctx.fill();
      } else {
        ctx.fillRect(-7, -8, 5, 16);
        ctx.fillRect(2, -8, 5, 16);
      }
    } else if (id === 'mute') {
      ctx.beginPath();
      ctx.moveTo(-11, -4);
      ctx.lineTo(-7, -4);
      ctx.lineTo(0, -9);
      ctx.lineTo(0, 9);
      ctx.lineTo(-7, 4);
      ctx.lineTo(-11, 4);
      ctx.fill();
      ctx.beginPath();
      if (muted) {
        ctx.moveTo(4, -4);
        ctx.lineTo(11, 4);
        ctx.moveTo(4, 4);
        ctx.lineTo(11, -4);
      } else {
        ctx.arc(-2, 0, 10, -.8, .8);
      }
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(0, 0, 8, 0, 1.8 * Math.PI);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(1, -4);
      ctx.lineTo(9, -2);
      ctx.lineTo(9, -10);
      ctx.fill();
    }
  }

  function buttons(ctx, s) {
    const paused = s.phase === 'paused';
    for (const b of P.input.buttons) {
      const pressed = b.pressed || b.justPressed;
      const label = b.id === 'pause' ? (paused ? 'RESUME' : 'PAUSE') :
        b.id === 'mute' ? (s.muted ? 'UNMUTE' : 'MUTE') : 'RELOAD';
      ctx.save();
      box(ctx, b.x, b.y, b.w, b.h, pressed ? mint : '#091927df');
      ctx.strokeStyle = pressed ? white : '#7796ab';
      ctx.lineWidth = 2;
      ctx.strokeRect(b.x+1, b.y+1, b.w-2, b.h-2);
      ctx.translate(b.x+b.w/2, b.y+b.h/2 + (pressed ? 1 : 0));
      text(ctx, label, 0, 12, 12, pressed ? ink : white);
      ctx.translate(0, -8);
      ctx.strokeStyle = ctx.fillStyle = pressed ? ink : mint;
      ctx.lineWidth = 2.5;
      buttonIcon(ctx, b.id, paused, s.muted);
      ctx.restore();
    }
  }

  // Drawing and hit testing share the same logical rectangles.
  const menuWidth = 316;
  const menus = {
    paused: [
      {action: 'resume', label: 'RESUME', y: 186},
      {action: 'restart', label: 'RESTART MATCH', y: 258},
      {action: 'title', label: 'QUIT TO TITLE', y: 330}
    ],
    matchEnd: [
      {action: 'restart', label: 'REMATCH', y: 234},
      {action: 'title', label: 'TITLE', y: 306}
    ]
  };
  const menuLeft = (c.W - menuWidth) / 2, menuHeight = 60;

  function menuChoice(phase, x, y) {
    if (phase === 'paused' && toggleAt(pauseToggle, x, y)) return 'toggleAutoFire';
    if (x < menuLeft || x >= menuLeft + menuWidth) return;
    return menus[phase]?.find(b => y >= b.y && y < b.y + menuHeight)?.action;
  }

  function matchStats(ctx, stats) {
    const columns = [300, 388, 481, 583, 716];
    ['SHOTS', 'HITS', 'ACCURACY', 'DAMAGE', 'FASTEST WIN'].forEach((label, i) => {
      text(ctx, label, columns[i], 148, 16, dim);
    });
    for (const team of ['player', 'bot']) {
      const player = team === 'player';
      const y = player ? 176 : 204;
      const {shots, hits, accuracy, damage, bestRound} = stats[team];
      const best = bestRound ? 'R' + bestRound.round + ' · ' + bestRound.seconds.toFixed(1) + 's' : '—';
      text(ctx, player ? 'YOU' : 'BOT', 186, y, 19, player ? mint : red, 'left');
      [shots, hits, Math.round(accuracy) + '%', damage, best].forEach((value, i) => {
        text(ctx, value, columns[i], y, 20);
      });
    }
  }

  function menu(ctx, s, touch) {
    const paused = s.phase === 'paused';
    const won = s.score.player > s.score.bot;
    const accent = paused || won ? mint : red;
    box(ctx, 0, 58, c.W, c.H - 58, '#050b1399');
    const width = paused ? 396 : 648;
    const left = (c.W - width) / 2;
    box(ctx, left, 86, width, paused ? 420 : 350, '#0a1929fa');
    box(ctx, left, 86, width, 4, accent);
    if (paused) {
      drawToggle(ctx, pauseToggle);
      text(ctx, 'PAUSED', 480, 139, 40);
    } else {
      const score = s.score.player + ' – ' + s.score.bot;
      text(ctx, (won ? 'MATCH WON' : 'MATCH LOST') + '   ' + score, 480, 114, 30, accent);
      if (s.stats) matchStats(ctx, s.stats);
    }
    menus[s.phase].forEach(({label, y}, i) => {
      box(ctx, menuLeft, y, menuWidth, menuHeight, i ? '#22374b' : mint);
      box(ctx, menuLeft, y + menuHeight - 4, menuWidth, 4, i ? '#44617a' : '#28a999');
      text(ctx, label, 480, y + menuHeight/2, 21, i ? white : ink);
    });
    const difficulty = s.difficulty.toUpperCase();
    const hint = paused && !touch ? 'P or Esc to resume' : difficulty + '  /  FIRST TO ' + c.winRounds;
    text(ctx, hint, 480, paused ? 480 : 408, 20, dim);
    if (paused && touch) buttons(ctx, s);
  }

  // Both sides continuously supply an aim angle, including between shots.
  function scope(ctx, f, color) {
    if (f.weapon !== 'sniper' || !f.alive || f.reloading || !P.arena?.rayHitWall) return;
    const dx = Math.cos(f.angle), dy = Math.sin(f.angle);
    const edgeX = dx ? (dx > 0 ? c.W - f.x : -f.x) / dx : Infinity;
    const edgeY = dy ? (dy > 0 ? c.H - f.y : -f.y) / dy : Infinity;
    const edge = Math.min(edgeX, edgeY);
    const end = Math.min(edge, P.arena.rayHitWall(f, f.angle, edge));
    const muzzle = 33;
    if (end <= muzzle) return;
    ctx.save();
    ctx.lineCap = 'butt';
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(f.x + dx * muzzle, f.y + dy * muzzle);
    ctx.lineTo(f.x + dx * end, f.y + dy * end);
    ctx.stroke();
    ctx.restore();
  }

  function draw(ctx, s) {
    P.effects?.track?.(s);
    if (s.phase === 'title') return title(ctx, s.muted);
    if (s.phase === 'countdown') box(ctx, 0, 0, c.W, c.H, '#050b1380');
    if (s.phase === 'play' && s.player.alive && s.bot.alive) {
      scope(ctx, s.player, mint);
      scope(ctx, s.bot, red);
    }
    status(ctx, s);
    const touch = touchUI && P.input?.buttons?.length;
    if (s.phase === 'play' || s.phase === 'countdown') sticks(ctx);
    if (touch && (s.phase === 'play' || s.phase === 'countdown')) buttons(ctx, s);
    if (s.phase === 'play') return;
    if (s.phase === 'countdown') {
      text(ctx, Math.ceil(s.countdown), 480, 275, 78, mint);
      return;
    }
    if (menus[s.phase]) return menu(ctx, s, touch);
    const diff = s.player.hp - s.bot.hp;
    const label = s.bothDown ? 'BOTH DOWN' : !diff ? 'DRAW' : diff > 0 ? 'ROUND WON' : 'ROUND LOST';
    box(ctx, 0, 58, 960, 421, '#050b1355');
    // Three non-overlapping bands including marker clearance. Two falls
    // can obstruct at most two, so neither marker needs to move.
    const center = s.bothDown ? [270, 130, 410].find(y =>
      Math.abs(s.player.y - y) >= 70 && Math.abs(s.bot.y - y) >= 70) : 270;
    const half = s.bothDown ? 52 : 71;
    box(ctx, 0, center - half, 960, 2 * half, '#071321ef');
    text(ctx, label, 480, center - 20, 46, !diff ? white : diff > 0 ? mint : red);
    text(ctx, 'Next round in ' + Math.ceil(s.countdown), 480, center + 33, 21, dim);
  }
  P.hud = {draw, titleChoice, menuChoice, setTouchDebug, setWeapon, weaponChoice, weaponList};
})(window.PEEK);
