(function (P) {
  const c = P.config;
  const base = 0.01;

  function createFighter({x, y}, team) {
    return {x, y, team, vx: 0, vy: 0, angle: team === 'bot' ? Math.PI : 0,
      alive: true, hp: c.hp, ammo: c.mag, reloading: 0, cooldown: 0, spread: base};
  }

  function emit(events, type, {x, y, team}) {
    events.push({type, x, y, team});
  }

  function updateFighter(f, intent, dt, bullets, events) {
    if (!f.alive) return;
    const {move = {x: 0, y: 0}, aimAngle = f.angle, firing, reload} = intent || {};
    const speed = f.team === 'player' ? c.playerSpeed : c.botSpeed;
    f.angle = aimAngle;
    f.vx = speed * move.x;
    f.vy = speed * move.y;
    f.x += f.vx * dt;
    f.y += f.vy * dt;
    P.arena?.collideCircle?.(f, c.radius);

    const moving = f.vx !== 0 || f.vy !== 0;
    // Preserve fractional frame time between consecutive shots.
    f.cooldown = f.cooldown > 0 ? f.cooldown - dt : 0;
    if (f.reloading > 0) {
      f.reloading -= dt;
      if (f.reloading <= 1e-9) {
        f.reloading = 0;
        f.ammo = c.mag;
      }
    }
    if (!f.reloading && (reload || !f.ammo) && f.ammo < c.mag) {
      f.reloading = c.reloadTime;
      emit(events, 'reload', f);
    }
    if (!firing || f.reloading) {
      f.spread = Math.max(base, f.spread - dt * (moving ? 0.35 : 0.6));
      return;
    }
    if (f.cooldown > 1e-9) return;
    const angle = aimAngle + (2 * Math.random() - 1) * f.spread;
    bullets.push({x: f.x, y: f.y, team: f.team, angle});
    f.ammo--;
    f.cooldown += c.fireInterval;
    f.spread = Math.min(0.22, f.spread + 0.035 + (moving ? 0.02 : 0));
    emit(events, 'shot', f);
  }

  function updateBullets(bullets, fighters, dt, events) {
    const step = c.bulletSpeed * dt;
    let kept = 0;
    for (const b of bullets) {
      const dx = Math.cos(b.angle), dy = Math.sin(b.angle);
      let distance = P.arena?.rayHitWall?.(b, b.angle, step) ?? Infinity;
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
      b.x += dx * Math.min(step, distance);
      b.y += dy * Math.min(step, distance);
      if (distance > step) {
        if (b.x >= 0 && b.x <= c.W && b.y >= 0 && b.y <= c.H) bullets[kept++] = b;
      } else if (!victim) {
        emit(events, 'wall', b);
      } else {
        victim.hp = Math.max(0, victim.hp - c.damage);
        emit(events, 'hit', victim);
        if (!victim.hp) {
          victim.alive = false;
          emit(events, 'death', victim);
        }
      }
    }
    bullets.length = kept;
  }

  P.combat = {createFighter, updateFighter, updateBullets};
})(window.PEEK);
