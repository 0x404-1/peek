# PEEK-103 evidence — Dai bot AI

Deliverable: `js/bot.js` (`PEEK.bot.createBot` / `PEEK.bot.botIntent`, frozen contract).
Commit hash: reported with the PEEK-103 completion message (a commit cannot contain its own hash).

## Run the simulation

```
node docs/evidence/PEEK-103/simulate.js
```

Seeded (mulberry32); loads the real `js/bot.js` against a synthetic arena
implementing the frozen `PEEK.arena` contract plus a minimal fighter/bullet
update mirroring the frozen combat rules (team speeds, spread recovery,
0.13s fire interval). Full machine-readable output: `results.json`.

## Behaviour implemented

- **Patrol**: waypoint loop from `arena.WAYPOINTS` (inset-corner fallback if absent).
- **Peek**: every ~2.5–5s the bot picks the nearest wall corner from static
  map geometry only (never the player), moves to a hidden spot tucked at
  that face, pauses, strafes out past the corner, then ducks back in.
  No line-of-sight to a target is needed or used to choose the spot.
- **Engage**: only entered on current `lineOfSight`. Strafe perpendicular
  to the aim line, then stop dead and fire a short burst (0.34–0.5s by
  difficulty), repeat. Firing intents always have `move = {0,0}`, so the
  bot gets the same recoil benefit/hurt as the player via the normal Intent.
- **Retreat/reload**: at hp ≤ 34 or ammo ≤ 6 (with a live/remembered threat)
  it retreats toward its spawn, away from the threat, reloading. Low-HP
  retreat re-arms only after further damage, so the bot cannot loop
  retreat↔peek and stall a round; ammo retreats end reloaded.
- **Memory**: last seen position kept 2s → hunt there (no firing without
  current LOS), then back to patrol.
- **Reaction / aim**: easy 0.55s / 0.09 rad, normal 0.38s / 0.055 rad,
  hard 0.25s / 0.03 rad. Aim error is a sampled bias scaled 1.0 → 0.35
  over 0.8s of standing still. Aim turning is rate-limited
  (3.2 / 4.2 / 5.5 rad/s) — no instant 180s.
- **Anti-stuck**: direction probes against walls and arena bounds, plus a
  displacement watchdog that backs the bot off along a wall normal +
  tangent (probe-checked so map corners don't trap it) after 0.45s of
  trying to move and barely displacing. A failed peek approach is abandoned.

## Results (results.json, final run)

- All checks passed (`allChecksPassed: true`):
  no firing without line of sight, no firing while moving, max stuck
  time < 2s (measured maximum 0.0s across all runs), turn rate ≤ 4.2 rad/s
  on normal, first firing intent ≥ reaction delay.
- Passive-player patrol run (seed 101): patrol → peek (approach/pause/
  out/in all visited) → engage → round won at 5.43s, 0 blocked seconds.
- 8 seeded normal-difficulty duels vs a scripted player that strafes,
  fires stationary bursts with instant aim (~0.012 rad error, no reaction
  delay — stronger than a typical human): **4 player wins, 4 bot wins,
  0 timeouts**, all rounds ending in 5.1–15.0s. The bot is beatable on
  normal and finishes rounds instead of stalling.
- Reaction/turn probe (target directly behind the bot): facing within
  0.35 rad at 0.55s, max turn 4.2 rad/s, first firing intent at 0.42s
  (≥ 0.38s reaction delay).

## Notes / limits

- Simulation only — no browser playtest was possible in this worktree
  (page shell `index.html`/`main.js` belong to PEEK-101/104 and were not
  present on this branch). The bot is written defensively against the
  frozen contracts (missing arena/config fields fall back safely) so it
  should drop into the integrated build unchanged.
- Difficulty numbers are exactly the packet values; burst/strafe timings
  and turn rates are the tuning knobs if playtest feels off.
