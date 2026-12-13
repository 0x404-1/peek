(function (P) {
  const particles = [];
  const limit = 128;
  // Shot events carry a team and origin. The HUD supplies live fighter
  // references each frame so the flash follows the current facing angle.
  let fighters;
  function track(state) { fighters = state; }

  function add(type, x, y, color, life, angle = 0, speed = 0) {
    if (particles.length >= limit) particles.shift();
    particles.push({type, x, y, color, life, left: life, angle,
      vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed});
  }

  function spawn({type, x, y, team}) {
    const color = team === 'player' ? '#57efce' : '#ff7364';
    if (type === 'shot') {
      const angle = fighters?.[team]?.angle ?? (team === 'player' ? 0 : Math.PI);
      const reach = Math.min(30, P.arena.rayHitWall({x,y}, angle, 30));
      const mx = x + Math.cos(angle) * reach, my = y + Math.sin(angle) * reach;
      add('flash', mx, my, '#fff3ad', .065);
      const length = Math.min(52, P.arena.rayHitWall({x,y}, angle, 82) - reach);
      if (length > 0) add('trace', mx, my, '#ffe695', .075, angle, length);
    } else if (type === 'hit') {
      add('ring', x, y, '#fff', .18);
    } else if (type === 'wall' || type === 'death') {
      const death = type === 'death';
      for (let i = 0; i < (death ? 24 : 6); i++) {
        add('spark', x, y, death ? color : '#ffcd7e', death ? .48 : .16,
          Math.random() * Math.PI * 2, 50 + Math.random() * 150);
      }
    }
  }

  function update(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.left -= dt;
      if (p.left <= 0) particles.splice(i, 1);
      else if (p.type === 'spark') {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
      }
    }
  }

  function draw(ctx) {
    ctx.save();
    for (const p of particles) {
      ctx.globalAlpha = p.left / p.life;
      ctx.strokeStyle = ctx.fillStyle = p.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      if (p.type === 'ring' || p.type === 'flash') {
        const radius = p.type === 'ring' ? 16 + 18 * (1 - ctx.globalAlpha) : 7;
        ctx.arc(p.x, p.y, radius, 0, 2 * Math.PI);
        if (p.type === 'ring') ctx.stroke();
        else ctx.fill();
      } else {
        const scale = p.type === 'trace' ? 1 : -.035;
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x + p.vx * scale, p.y + p.vy * scale);
        ctx.stroke();
      }
    }
    ctx.restore();
  }
  P.effects = {spawn, update, draw, track};
})(window.PEEK);
