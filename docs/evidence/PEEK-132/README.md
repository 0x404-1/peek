# PEEK-132 — smarter Expert (not just faster)

## Brief

Expert playtest: B won 5-1. Make Expert intelligent, not just fast:
pre-aim likely corners from last-seen info only, wide/narrow peek variation,
fake peek then swing, bait retreat, hunt last-seen position, never repeat the
same peek side/timing pattern twice in a row. No wallhack (LOS + memory +
arena knowledge only), no stuck regression. Target vs strong scripted
player: Expert wins 65–75% of rounds. Owns only `js/bot.js` + evidence;
Easy/Normal/Hard unchanged.

## What changed (all expert-gated in `js/bot.js`)

- **Pre-aim from last-seen:** on sight the bot records last-seen position
  and bearing (memory only). At peek start it pre-aims the wall corner
  nearest last-seen and faces it during approach/pause instead of the
  generic face angle — the player likely reappears there, and the choice
  uses no information beyond the last visual contact.
- **Wide/narrow peeks:** expert scales the exposed spot past the corner —
  wide (1.25×, 20%), narrow (0.55× shoulder-only, 35%), normal otherwise.
  Same navPointFree/segClear validation as every peek.
- **Fake peek → swing:** a fake peek (35%, brief 0.03–0.15s exposure) now
  arms `pendingSwing`: the next peek is forced wide (1.3×) on a different
  side with a short pause — bait the decoy shot, punish immediately.
- **Bait retreat:** expert retreat exits as soon as reloaded and safe/near
  home (≥0.7s), keeps last-seen memory, and re-engages via hunt instead
  of forgetting the threat — pursuers chase a bot that turns back.
- **Hunt last-seen:** hunt arrival radius tightened (18px) and on arrival
  with no contact the expert scans ±0.3rad around last-seen instead of
  staring at one point (3.0s memory from PEEK-131 unchanged).
- **No repeated pattern:** peek side key (corner + swing direction) is
  never repeated when any alternative validated spot exists (fallback
  counted in `peekRepeatFallbacks`); pause and hold durations use
  alternating short/long buckets so timing never repeats back-to-back
  either.
- **Params:** reaction 0.01, aimError 0.004, turnRate 7.5, burst 0.34
  (shorter bursts reset spread sooner — measured better than 0.4).

Easy/Normal/Hard: params and behaviour untouched — every new branch is
`difficulty === 'expert'` gated with rng draws short-circuited for other
difficulties, and their sim results below match PEEK-121/131 exactly.

Information discipline: pre-aim/hunt/bait decisions use only `lastSeen`
(set exclusively on LOS frames), the memory timer, and static arena
geometry (wall corners). No current player position is ever read without
LOS; firing remains LOS-only and stationary.

## Evidence — `node docs/evidence/PEEK-132/simulate.js`

Final run in `sim-output.txt` (nav 20×4, vibration 3×4, tuning 80×4×2):

- **Expert vs strongPlayer: 55/80 = 68.8% bot round wins** (target 65–75%).
  The intelligence features alone measured 55–59% vs the camping strong
  archetype (wide/swing exposure is genuinely risky against a pre-aimed
  camper — ablations in the working notes); the param tightening above
  (esp. burst 0.34) restored the band without removing any feature.
- Expert peek mix vs strong: wide 37, narrow 60, swing 50, normal 81;
  fake peeks 64; **side repeats 0** across all 80 rounds (both archetypes).
- Easy/Normal/Hard vs strongPlayer unchanged: 15.0% / 37.5% / 55.0%.
- Navigation all difficulties: LOS 20/20 (Expert peek reached 19/20 — one
  round found LOS before any peek), maxStuck 0s, wallClips 0,
  shotsWithoutLos 0, shotsWhileMoving 0. Vibration: no stuck/clip/blind
  fire incl. Expert.
- Expert vs newPlayer (reference): 61/80 = 76.3%.

## Tests

- `node --test` — 87/87 pass.
