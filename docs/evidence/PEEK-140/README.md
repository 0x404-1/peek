# PEEK-140 combat profiles

Run `node --test docs/evidence/PEEK-140/weapons.test.js` for focused coverage and
`node --test` for the suite. Based on main including PEEK-139 (0a04a67).
PEEK-101 evidence now expects 12 and 13 rifle rounds at 1.15 and 1.20 seconds.

| Intent weapon | Seconds between shots | Damage | Magazine | Reload seconds |
|---|---:|---:|---:|---:|
| pistol | 0.18 | 34 | 12 | 1.1 |
| rifle | 0.10 | 34 | 30 | 1.4 |
| smg | 0.07 | 20 | 32 | 1.5 |
| shotgun | 0.8 | 6 × 12 | 6 | 2 |
| sniper | 1.2 | 100 | 5 | 2.3 |
| bazooka | 1 | 100 | 2 | 3.2 |

Read live values from PEEK.config.weapons[f.weapon]. The frozen top-level
fireInterval remains 0.13 for the original board contract. Omitted weapon keeps
the current selection, initially rifle. Switching preserves magazines and cooldown
and cancels reload. Both teams share profiles. Spread is the half-angle in radians.
The pattern repeats and resets after 160 ms off trigger.

Rockets use the existing bullet renderer at 240 logical units/s. Impact emits
rocketBoom and applies radial damage to both teams, lethal through 48 units
and falling to zero at 112. Cover stops flight but does not shield splash.
Impact events keep the projectile weapon even after switching.

Only combat and configuration implement these profiles. Selection UI, per-weapon
sound routing and stats handling for pellet hits and self-damage remain outside
this change.
