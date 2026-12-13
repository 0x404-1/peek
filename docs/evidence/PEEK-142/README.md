# PEEK-142 — bot weapon handling (PEEK-140 profiles)

## Brief

Base includes PEEK-140 (six combat profiles: pistol/rifle/smg/shotgun/
sniper/bazooka in `js/config.js`, applied by `js/combat.js` via
`fighter.weapon`). The bot must use whatever weapon it is given under
identical rules: tap/burst discipline for pistol/rifle/sniper, close the
distance with SMG/shotgun before firing, keep distance and lead with
bazooka, never fire bazooka point-blank into a wall, reload in cover.
No wallhack, no stuck regression. Owns only `js/bot.js` + evidence.

## What changed (`js/bot.js` only)

- **Weapon profile from the fighter:** each frame the bot reads
  `bot.weapon` (validated against `config.weapons`, default rifle) and
  the real magazine size — the legacy scalar `config.mag=30` no longer
  drives ammo logic (a 6-shell shotgun previously read as "always low").
  Low-ammo threshold scales with the magazine (rifle unchanged at 6).
- **Tap/burst discipline** (`startBurst`): sniper one 0.06s tap per
  burst window, shotgun/bazooka one blast/rocket (0.12s — their
  cooldowns exceed any burst anyway), pistol bursts ×0.55, SMG ×0.85.
  Rifle rhythm is byte-identical to before.
- **Range discipline** (engage strafe): SMG/shotgun move radially toward
  the player (LOS-checked step, slide-guarded) until inside their
  preferred range (210/135) and may not open a burst beyond fire range
  (330/210). Sniper/bazooka back off when crowded below ~85% of their
  preferred range (360/340). Radial steps fall back to the existing
  perpendicular strafe whenever they'd break LOS.
- **Bazooka safety:** never fires inside 195px, and never when a wall
  lies within 100px beyond the target along the aim line (splash would
  return on the bot). Aim lead uses the rocket's real speed (240 vs 720)
  with lead factor 0.45; gate rechecked every firing frame.
- **Reload in cover:** the bot's reload *intent* only fires with no LOS
  on the player (retreat reads ammo against the real magazine). Low
  ammo still routes through retreat-to-cover first (thresholds scaled
  per weapon), so reloads normally complete unseen. (Combat auto-reloads
  a truly empty gun regardless — the bot avoids reaching empty in sight
  by retreating at the scaled threshold.)

Everything is gated on the fighter's actual weapon; LOS-only firing,
stationary bursts, graph navigation and the stuck watchdog are
untouched.

## Evidence — `node docs/evidence/PEEK-142/simulate.js`

PEEK-132 harness plus section D: per-weapon duels (hard bot vs
strongPlayer archetype, **both** fighters given the weapon under test,
60 seeds each). Final run in `sim-output.txt`, all checks pass:

| weapon | bot–player | timeouts | LOS | blind | clips | reloadSeen | minFireDist |
|---|---|---|---|---|---|---|---|
| pistol | 28–32 | 0 | 60/60 | 0 | 0 | 0 | 44 |
| rifle | 46–14 | 0 | 60/60 | 0 | 0 | 0 | 44 |
| smg | 33–27 | 0 | 60/60 | 0 | 0 | 0 | 44 |
| shotgun | 47–13 | 0 | 60/60 | 0 | 0 | 0 | 19.7 |
| sniper | 25–31 | 4 | 60/60 | 0 | 0 | 0 | 84.6 |
| bazooka | 59–1 | 0 | 60/60 | 0 | 0 | 0 | **195.8** |

- Bazooka minimum firing distance 195.8px ≥ the 195px gate across all
  60 rounds; no wall clips or moving-fire anywhere, maxStuck 0s.
- Sniper tap-duels are swingy: 4/60 rounds reach the 60s clock with both
  alive (every round still reaches LOS and both fighters resolve by HP
  in-game). Raising sniper lead (0.2–0.45) was measured and reverted —
  it overshoots the stop-start strafer (PEEK-121 finding).
- **Rifle ladder still ordered** vs strongPlayer (80 seeds): Easy 30.0%
  < Normal 47.5% < Hard 61.3% < Expert 72.5% bot round wins. (Rates
  shifted up from PEEK-121 because PEEK-140 changed rifle handling and
  reload-in-cover now applies with all weapons; ordering preserved.)
- Navigation/vibration sections pass on all difficulties as before.

## Tests

- `node --test` — 157/157 pass.
