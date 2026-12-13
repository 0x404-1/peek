(function (P) {
  const c = P.config;
  // main creates a fresh player then bot for every single-opponent round.
  let opponent;
  // PEEK-150 movement constants: velocity approaches the input target
  // with capped acceleration (snappy starts and direction changes) and
  // stronger friction braking to a stop — kills the ice-skating slide
  // while analog partial-speed targets stay intact. The whole velocity
  // vector moves toward the target vector (no per-axis snapping).
  const MOVE_ACCEL = 4200;    // px/s^2 toward a nonzero move target
  const MOVE_FRICTION = 5200; // px/s^2 braking to a stop
  function approachVelocity(f, tx, ty, dt) {
    const dx = tx - f.vx, dy = ty - f.vy;
    const dist = Math.hypot(dx, dy);
    const rate = (tx === 0 && ty === 0) ? MOVE_FRICTION : MOVE_ACCEL;
    const step = rate * dt;
    if (dist <= step) { f.vx = tx; f.vy = ty; return; }
    f.vx += dx / dist * step;
    f.vy += dy / dist * step;
  }
  function onTarget(f) {
    if (!opponent?.alive || !P.arena?.lineOfSight?.(f, opponent)) return false;
    const x = opponent.x - f.x, y = opponent.y - f.y;
    const dx = Math.cos(f.angle), dy = Math.sin(f.angle);
    const along = x * dx + y * dy;
    const across = x * dy - y * dx;
    if (along <= 0 || Math.abs(across) > c.radius) return false;
    // An off-centre aim ray can clip a corner even with clear centre LOS.
    const entry = Math.max(0, along - Math.sqrt(c.radius ** 2 - across ** 2));
    return P.arena.rayHitWall(f, f.angle, entry) > entry;
  }

  function syncCapacity(f) {
    f.autoFire = f.team === 'player' && !!P.input?.autoFire;
    f.capacity = c.capacity(f.weapon, f.autoFire);
    f.ammo = Math.min(f.ammo, f.capacity);
  }

  function equip(f, weapon) {
    if (!Object.hasOwn(c.weapons, weapon) || weapon === f.weapon) return;
    if (f.weapon) f.magazines[f.weapon] = f.ammo;
    const w = c.weapons[weapon];
    f.weapon = weapon;
    f.ammo = f.magazines[weapon] ?? w.mag;
    syncCapacity(f);
    f.burstCount = 0;
    f.reloading = 0;
    f.spread = w.base;
    f.sequence = f.rest = f.motionSpread = 0;
  }

  function createFighter({x, y}, team, weapon = 'rifle') {
    P.arena?.restoreDoors?.();   // PEEK-147: every round starts with fresh doors
    const f = {x, y, team, vx: 0, vy: 0, angle: team === 'bot' ? Math.PI : 0,
      alive: true, hp: c.hp, magazines: {}, cooldown: 0, burstPause: 0};
    equip(f, Object.hasOwn(c.weapons, weapon) ? weapon : 'rifle');
    opponent = team === 'bot' ? f : undefined;
    return f;
  }

  function emit(events, type, {x, y, team, weapon}, source = weapon) {
    events.push({type, x, y, team, weapon: source ?? 'rifle'});
  }

  function updateFighter(f, intent, dt, bullets, events) {
    if (!f.alive) return;
    const {move = {x: 0, y: 0}, aimAngle = f.angle, reload} = intent || {};
    if (intent?.weapon) equip(f, intent.weapon);
    const w = c.weapons[f.weapon];
    const speed = f.team === 'player' ? c.playerSpeed : c.botSpeed;
    f.angle = aimAngle;
    approachVelocity(f, speed * move.x, speed * move.y, dt);
    f.x += f.vx * dt;
    f.y += f.vy * dt;
    P.arena?.collideCircle?.(f, c.radius);

    syncCapacity(f);
    const firing = f.autoFire ? onTarget(f) : intent?.firing;
    f.burstPause = Math.max(0, f.burstPause - dt);
    if (f.burstPause < 1e-9) f.burstPause = 0;
    const moving = f.vx !== 0 || f.vy !== 0;
    // Preserve fractional frame time between consecutive shots.
    f.cooldown = f.cooldown > 0 ? f.cooldown - dt : 0;
    if (f.reloading > 0) {
      f.reloading -= dt;
      if (f.reloading <= 1e-9) {
        f.reloading = 0;
        f.ammo = f.capacity;
      }
    }
    if (!f.reloading && (reload || !f.ammo) && f.ammo < f.capacity) {
      f.reloading = w.reloadTime;
      emit(events, 'reload', f);
    }
    if (!firing || f.reloading || f.burstPause) {
      f.burstCount = 0;
      f.rest += dt;
      f.motionSpread = Math.max(0, f.motionSpread - dt * (moving ? .35 : .6));
      f.spread = Math.max(w.base, f.spread - dt * (moving ? .35 : .6));
      if (f.rest >= .16) f.sequence = 0;
      return;
    }
    if (!moving && f.motionSpread > 0) {
      const recovery = Math.min(f.motionSpread, dt * .6);
      f.spread = Math.max(w.base, f.spread - recovery);
      f.motionSpread -= recovery;
    }
    if (f.cooldown > 1e-9) return;
    f.rest = 0;
    const offset = w.pattern[f.sequence++ % w.pattern.length];
    for (let i = 0; i < w.pellets; i++) {
      // Reserve 80% of the shotgun cone for the fan, the rest for recoil.
      const bias = w.pellets === 1 ? offset :
        .2 * offset + .8 * (2 * i / (w.pellets - 1) - 1);
      bullets.push({x: f.x, y: f.y, team: f.team, weapon: f.weapon,
        angle: aimAngle + bias * f.spread});
    }
    f.ammo--;
    f.cooldown += w.fireInterval;
    if (f.weapon === 'rifle' && ++f.burstCount === c.rifleBurst.limit) {
      f.burstCount = 0;
      f.burstPause = c.rifleBurst.pause;
    }
    if (moving) f.motionSpread = Math.min(w.cap - w.base, f.motionSpread + .02);
    f.spread = Math.min(w.cap, f.spread + w.kick + (moving ? .02 : 0));
    emit(events, 'shot', f);
  }

  function hit(f, damage, weapon, events) {
    f.hp = Math.max(0, f.hp - damage);
    emit(events, 'hit', f, weapon);
    if (!f.hp) {
      f.alive = false;
      emit(events, 'death', f, weapon);
    }
  }

  function explode(b, fighters, w, events) {
    emit(events, 'rocketBoom', b);
    for (const f of fighters) {
      const d = Math.hypot(f.x - b.x, f.y - b.y);
      if (!f.alive || d >= w.splashRadius) continue;
      const scale = Math.min(1, (w.splashRadius - d) / (w.splashRadius - w.lethalRadius));
      hit(f, Math.ceil(w.damage * scale), b.weapon, events);
    }
  }

  function updateBullets(bullets, fighters, dt, events) {
    let kept = 0;
    for (const b of bullets) {
      const weapon = b.weapon ?? 'rifle';
      const w = c.weapons[weapon];
      const step = (w.speed ?? c.bulletSpeed) * dt;
      const dx = Math.cos(b.angle), dy = Math.sin(b.angle);
      // PEEK-147 materials: rayWall reports WHICH wall (+ material) and the
      // exit distance, so wood/doors can be penetrated and doors damaged.
      const wh = P.arena?.rayWall?.(b, b.angle, step) ?? null;
      let distance = wh ? wh.d : (P.arena?.rayHitWall?.(b, b.angle, step) ?? Infinity);
      let victim;
      // First circle entry along the segment, including grazing hits between frames.
      for (const f of fighters) {
        if (!f.alive || f.team === b.team) continue;
        const x = f.x - b.x, y = f.y - b.y;
        const along = x * dx + y * dy;
        const half = Math.sqrt(c.radius ** 2 - (x * dy - y * dx) ** 2);
        if (Number.isNaN(half) || along + half < 0) continue;
        const entry = Math.max(0, along - half);
        if (entry < distance) {
          distance = entry;
          victim = f;
        }
      }
      if (w.splashRadius) {
        const edgeX = dx > 0 ? c.W - b.x : -b.x;
        const edgeY = dy > 0 ? c.H - b.y : -b.y;
        distance = Math.min(distance, dx ? edgeX / dx : Infinity, dy ? edgeY / dy : Infinity);
      }
      b.x += dx * Math.min(step, distance);
      b.y += dy * Math.min(step, distance);
      if (distance > step) {
        if (b.x >= 0 && b.x <= c.W && b.y >= 0 && b.y <= c.H) bullets[kept++] = b;
        continue;
      }
      if (!victim) emit(events, 'wall', b);
      // PEEK-147 material data: concrete/metal stop the bullet; wooden
      // crates/doors are penetrable — the bullet carries on dealing HALF
      // damage (wallbang); doors also take the bullet's damage and break
      // open once their hp runs out (arena removes them from WALLS).
      const onWall = !victim && wh && Math.abs(distance - wh.d) < 1e-9;
      if (w.splashRadius) {
        if (onWall) P.arena?.damageWall?.(wh.wall, w.damage);  // rockets chip doors
        explode(b, fighters, w, events);
      } else if (victim) {
        hit(victim, b.pierced ? Math.ceil(w.damage / 2) : w.damage, weapon, events);
      } else if (onWall && (wh.wall.material === 'wood' || wh.wall.material === 'door')) {
        if (wh.wall.material === 'door') P.arena?.damageWall?.(wh.wall, w.damage);
        b.pierced = true;                      // wallbang: half damage from here on
        const carry = (wh.exit - wh.d) + 2;    // hop just past the slab
        b.x += dx * carry;
        b.y += dy * carry;
        bullets[kept++] = b;                   // keep flying
      }
    }
    bullets.length = kept;
  }

  P.combat = {createFighter, updateFighter, updateBullets, MOVE_ACCEL, MOVE_FRICTION};
})(window.PEEK);
