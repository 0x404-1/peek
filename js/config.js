window.PEEK = window.PEEK || {};
(function (P) {
  // Pattern entries are signed fractions of the current half-cone.
  function profile(fireInterval, damage, mag, reloadTime, base, kick, cap, pattern, extra = {}) {
    return Object.freeze({fireInterval, damage, mag, reloadTime, base, kick, cap,
      pattern: Object.freeze(pattern), pellets: 1, ...extra});
  }

  const weapons = Object.freeze({
    pistol: profile(.18, 34, 12, 1.1, .003, .009, .06, [0, .18, -.3, .55, -.65, .4]),
    rifle: profile(.10, 34, 30, 1.4, .01, .035, .22, [0, .12, .22, .48, .76, .42, -.32, -.8, -.55, -.14]),
    smg: profile(.07, 20, 32, 1.5, .016, .06, .34, [0, -.14, .25, -.62, -.95, .54, 1, -.74, .65, -.4]),
    shotgun: profile(.8, 12, 6, 2, .11, .04, .24, [0, .5, -.6, .3], {pellets: 6}),
    sniper: profile(1.2, 100, 5, 2.3, .002, .03, .12, [0, -.4, .7, -.5]),
    bazooka: profile(1, 100, 2, 3.2, .01, .05, .16, [0, .6],
      {speed: 390, lethalRadius: 48, splashRadius: 112})
  });

  // Retain the board's legacy scalar fields. Live timings come from weapons.
  P.config = Object.freeze({
    weapons,
    rifleBurst: Object.freeze({limit: 10, pause: .6}),
    capacity(weapon, autoFire) {
      const mag = weapons[weapon].mag;
      return autoFire && weapon !== 'bazooka' ? Math.round(mag * 2 / 3) : mag;
    },
    W: 960, H: 540, playerSpeed: 210, botSpeed: 200, radius: 16,
    hp: 100, damage: 34, mag: 30, reloadTime: 1.4, fireInterval: 0.13,
    bulletSpeed: 720, roundTime: 45, winRounds: 5  // PEEK-141: 60 -> 45 (B's call)
  });
})(window.PEEK);
