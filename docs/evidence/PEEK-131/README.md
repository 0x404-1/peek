# PEEK-131 — Expert difficulty

## Brief

Playtest after PEEK-121: B won Easy 5-0, Normal 5-1, Hard 5-2 (player wins).
Add an **Expert** difficulty above Hard for skilled CS-style players: faster
reaction, tighter aim, smarter peek timing, fake peeks, hunt after last-seen
position, varied strafe. Target vs the strong scripted player: Expert wins
~65–75% of rounds. Easy/Normal/Hard unchanged, LOS-only firing (no
wallhack), no stuck regression.

Ownership: `js/bot.js` + `js/hud.js` title choices + evidence, plus one
necessary wiring line in `js/main.js` (its title-click allowlist rejected
anything outside easy/normal/hard — without it the Expert button would be
dead in the browser). Flagged for review.

## What changed

`js/bot.js` — Easy/Normal/Hard params and behaviour untouched (verified:
their sim results below are byte-identical to PEEK-121). All new behaviour is
gated on `difficulty === 'expert'` and short-circuits rng draws for other
difficulties:

- **Expert params:** reaction 0.02 (Hard 0.04), aimError 0.006 (0.01),
  turnRate 7.0 (6.0), burst 0.4, strafeTime [0.35,0.8], lead 0.1,
  settleFloor 0.25, initialStrafe 0.04, peekEvery [1.7,3.0] (Hard [2.6,4.0]).
- **Fake peeks (35%):** approach hidden spot, pause only 0.05–0.2s, expose
  for 0.03–0.15s, duck back, then re-peek elsewhere on a 0.45× cooldown.
  Draws fire/attention without committing. Sim counted 62 fake peeks in 80
  strong-player rounds, 0 on other difficulties.
- **Hunt after last-seen:** memory 3.0s (others 2.0s) — expert keeps pushing
  the last-seen position longer before giving up to patrol.
- **Smarter peek timing:** when the memory trail expires, expert sets
  peekCooldown ≤0.3s (check a corner immediately) instead of waiting out
  peekEvery.
- **Varied strafe:** 30% of strafes are short 0.12–0.3s shimmy steps, and
  direction flips 60% of the time (others 45%) — breaks the metronome rhythm.

`js/hud.js` — title now shows 4 difficulty buttons (EASY/NORMAL/HARD/EXPERT,
186px wide, centred span, expert in dark red with red underline, NORMAL stays
the mint default). Screenshot: `title.png`.

`js/main.js` — title allowlist gains `'expert'` (one word; see ownership note).

Invariants preserved: fires only with current LOS while stationary, graph
navigation/slide guard/stuck watchdog untouched.

## Evidence — `node docs/evidence/PEEK-131/simulate.js`

PEEK-121 harness extended to Expert (nav 20 seeds × 4 difficulties,
vibration 3 placements × 4, tuning 80 seeds × 4 × 2 archetypes). Final run in
`sim-output.txt`:

- **Expert vs strongPlayer: 52/80 = 65.0% bot round wins** (target 65–75%).
  Two small param nudges were tried and reverted on measurement (burst 0.45 →
  62.5%; reaction 0.015/aim 0.005 → 63.8% — seed noise is ±~4 wins at n=80).
- Easy/Normal/Hard vs strongPlayer unchanged from PEEK-121: 15.0% / 37.5% /
  55.0% — confirms those difficulties are untouched.
- Expert vs newPlayer (reference): 63/80 = 78.8%.
- Navigation all difficulties incl. Expert: LOS + peek 20/20, maxStuck 0s,
  wallClips 0, shotsWithoutLos 0, shotsWhileMoving 0, timeouts 0.
  (One expert hider round took 49.5s to first LOS; peek still reached.)
- Vibration incl. Expert: no stuck >0.5s, no clips, no blind fire.
- Fake-peek checks: observed on Expert, zero on Easy/Normal/Hard.

## Tests

- `node --test` — 83/83 pass.
