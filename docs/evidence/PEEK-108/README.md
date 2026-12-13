# PEEK-108 — OpenCode verdict, Wave 1

Date: 2026-12-13
Model used: **DeepSeek V4.1 Flash Free** (provider `opencode`, model ID `deepseek-v4.1-flash-free`)
Scope: verdict only — PEEK-101, PEEK-102, PEEK-103, PEEK-109, PEEK-111.
No shipped source or test file was edited; this folder is the only change.

Main tip reviewed: **`e52805656abe17ffca3295138b320950da25cdfb`**
("Merge pull request #6 from 0x404-1/peek-102", PEEK-110 lane shutters).
Review began at `e0f6d6a`; `origin/main` advanced to `e528056` during the review
(PEEK-110, not in the named task list). All task-commit checks were therefore
run in separate detached worktrees, and the integrated probe was re-run at
`e528056`.

Environment: Node `v24.22.2`, npm `11.19.1`, Chrome headless (`--headless=new`).

## Verdicts

| Task | Commit | `node --test` at that commit | CI at commit | Verdict |
|---|---|---|---|---|
| PEEK-101 combat + main | `9ff5184afb30c0084a27723186c15e5ee66eeda0` | 3/3 pass | 0 checks | **PASS** |
| PEEK-102 arena + input | `5f2e42de99dc8b624677d07026201ca9c08c7721` | 24/24 pass | 0 checks | **PASS-WITH-FLAG** |
| PEEK-103 bot AI | `1deb9297ba7040afb1da2defec1b3419106d3908` | 0 node tests; seeded sim all checks pass | 0 checks | **PASS** |
| PEEK-109 frame input/toggles | `112f99d1c17a0ec51457bbd98b6a97f315a0af1e` | 27/27 pass; 11/11 browser checks | 0 checks | **PASS-WITH-FLAG** |
| PEEK-111 integration tests | `3ef8abf7fbfd7964913a681b2ee51ce874519b48` | 35/35 pass (8 own + 27 existing) | 0 checks | **PASS** |

Overall: **PASS-WITH-FLAG — no FAIL.** All five tasks meet their packet
acceptance at their own commits. The flags are integration/process flags, not
code failures:

- `main` has **no CI**: 0 Actions workflows, 0 check runs on every commit
  (`ci-status.txt`). Every merge relied on local `node --test`.
- **PEEK-102's "clear in lane" acceptance was superseded** by PEEK-110
  (lane shutters) after merge, by design. Its own commit still passes 24/24.
- **PEEK-109 has no packet file**; acceptance is inferred from PR #4. Full-page
  verification is still blocked on PEEK-104 (`index.html`, HUD, audio, effects
  are absent from `main`).
- PEEK-103 has **no checked-in `node --test` regression test** at its commit
  (simulation evidence is packet-allowed and reproduces exactly).

## Per-task evidence

### PEEK-101 — PASS

Packet acceptance: page runs on its files plus stubs; tap-fire accurate, moving
spray spreads, stopping recovers; bullets stop at walls; a full match can
complete against a dumb intent.

- `node --test` at `9ff5184`: **3/3 pass** (`test-output-exact-commits.txt`).
  Covers base cone 0.01, +0.035/shot, +0.055 moving, cap 0.22, recovery
  0.35/0.6 per second, reload, wall stop, death event once, 5–0 dummy match,
  pause, first-to-five and restart.
- `docs/evidence/PEEK-101/preview.html` reproduced under headless Chrome
  (960×540) and is visually identical to the committed `play.jpg`: title →
  play, recoil cone, bullets, ammo `26/30`.
- Integrated `main.js` probe with the real arena/combat/bot and stub
  HUD/audio/effects: full 0–5 match, `title → countdown → play → roundEnd`
  repeated, then `matchEnd`, 0 JS errors (`full-loop-probe-result.txt`).
- Non-blocking note: the README in `docs/evidence/PEEK-101/` still describes
  the pre-PEEK-109 pause/mute wiring ("Main clears writable pausePressed/
  mutePressed"). The current `main.js` uses `consumePause()`/`consumeMute()`
  first. Behaviour is verified; the note is stale.

Reproduce:

```
git worktree add --detach /tmp/peek101 9ff5184
cd /tmp/peek101 && node --test
# open docs/evidence/PEEK-101/preview.html in Chrome
```

### PEEK-102 — PASS-WITH-FLAG

Packet acceptance at `5f2e42d`: symmetric arena, walls/crates, two peek
corners, one open lane, opposite spawns, 10–14 waypoints; twin-stick touch +
WASD/mouse; wall/LOS/ray contract; phone screenshot; no wall clipping.

- `node --test` at `5f2e42d`: **24/24 pass**.
- Committed phone-landscape (`844×390`) and desktop (`1280×720`) screenshots
  inspected: both thumbs active (`mode=touch`, move `(0.84,0.54)`, aim −135°,
  fire true) and mouse mode (`aim=-12deg`, fire true).
- Contract surface, 12-wall 180° symmetry, spawns clear, 11 waypoints, LOS
  blocked/clear, ~1700-point collision sweep, rayHitWall, input Intent shape,
  WASD, touch sticks, R/P/Esc/M edges and `endFrame()` all asserted.
- **Flag:** PEEK-110 (`3d09b65`, merged as `e528056`) deliberately replaced
  the open spawn-to-spawn lane with two shutters and rewrote the PEEK-102
  evidence (now 27/27). The literal PEEK-102 packet line "clear in lane" no
  longer holds on `main`; this is an intentional later design change, not a
  PEEK-102 regression. On the new map the bot probe still shows 0 LOS
  violations and 0 moving-while-firing shots.
- The author already flagged the spec gap that touch has no reload control;
  combat auto-reloads on empty magazine, so play is not blocked.

Reproduce:

```
git worktree add --detach /tmp/peek102 5f2e42d
cd /tmp/peek102 && node --test docs/evidence/PEEK-102/arena-input.test.js
# screenshots: docs/evidence/PEEK-102/*.png
```

### PEEK-103 — PASS

Packet acceptance: patrol/peek/engage/retreat, LOS-only targeting, 2s memory,
packet reaction/aim-error values, no wallhack/instant 180, completes rounds
without >2s stuck, beatable on normal, visibly peeks and stops to shoot.

- `node --test` at `1deb929` runs **0 tests** (no test file in that commit).
  The packet allows seeded simulation: `node docs/evidence/PEEK-103/simulate.js`
  rerun at the exact commit matches the committed `results.json` **exactly**
  (`allChecksPassed: true`, 10/10 checks; `test-output-exact-commits.txt`).
- PEEK-108 real-arena probe (real arena + combat + bot, 20 normal seeds):
  **14 player wins / 5 bot wins / 1 round-timer timeout**, durations 6.5–60s,
  max stuck **0.07s**, **0** shots without LOS, **0** shots while moving
  (`arena-sim-result.txt`). Easy: 5/5; hard: 6/4. This confirms the bot is
  beatable on normal and clears the <2s stuck requirement on the new PEEK-110
  map. The single 60s timeout ended 32–32 on HP; `main.js` awards no point on
  equal HP and replays, so it is not a stall.
- Simulation-only evidence: no human/browser playtest existed at the commit.
  The headless full-loop match (0–5 in 55.4s) exercises the same bot against a
  passive player through real `main.js`.

Reproduce:

```
node docs/evidence/PEEK-103/simulate.js
node docs/evidence/PEEK-108/arena-sim.js
```

### PEEK-109 — PASS-WITH-FLAG

Acceptance (from PR #4, no packet file): init input once, update before
gameplay, consume pause/mute edges, end input after render, retain PEEK-101
stub compatibility.

- `node --test` at `112f99d`: **27/27 pass**.
- PEEK-109's own browser harness, rerun headless at the exact commit and on
  `e528056`: **11/11 PASS** — Enter starts play, WASD each moves, mouse aims
  and fires, pause/mute ignore key repeats, Escape resumes, M unmutes once,
  twin-stick moves/aims/fires, release stops, R reloads and `endFrame()` clears
  the edge (`peek109-browser.txt`).
- Full-loop probe at `e528056` confirms the real `main.js` wiring: pause
  consumers exist, input is updated before combat, `endFrame()` runs after
  draw; the PEEK-101 stub preview still runs unchanged.
- **Flag:** no `docs/packets/PEEK-109-*.md` exists, so "acceptance" is the PR
  body only. Full-page verification remains blocked: `main` still has no
  `index.html`, `js/hud.js`, `js/audio.js` or `js/effects.js` (PEEK-104).
  Physical multi-touch and audible output were not verified; the harness uses
  synthetic DOM events.

Reproduce:

```
git worktree add --detach /tmp/peek109 112f99d
cd /tmp/peek109 && node --test
google-chrome --headless=new --disable-gpu --no-sandbox \
  --allow-file-access-from-files --virtual-time-budget=6000 --dump-dom \
  file:///tmp/peek109/docs/evidence/PEEK-109/input.html
```

### PEEK-111 — PASS

Acceptance (PR #5): integration logic tests over the real modules — recoil,
wall stops, bot LOS discipline, move-zero-while-firing, scripted death and
timeout rounds, frozen config.

- `node --test tests/logic.test.js` at `3ef8abf`: **8/8 pass**; repo-wide
  discovery **35/35 pass**; on current `main` **38/38 pass** (PEEK-110 added
  3 arena tests). See `test-output-main.txt` and
  `test-output-exact-commits.txt`.
- Tests load the real `config/arena/combat/bot` (no stubs), drive a fixed
  1/60 step, and check every firing frame against live `lineOfSight`.
- Non-blocking note: the "open lane duel" test name/docs are now historical —
  PEEK-110 blocked spawn-to-spawn LOS — but the test still passes because its
  player policy gates firing on LOS. Also, this suite builds its own round
  harness rather than importing `main.js`; the PEEK-108 full-loop probe covers
  that gap.

Reproduce:

```
node --test tests/logic.test.js
node --test
```

## CI status at exact commits

`ci-status.txt` records: **Actions workflows = 0**, and
`check-runs total_count = 0` for all of
`9ff5184`, `5f2e42d`, `1deb929`, `112f99d`, `3ef8abf`, `e0f6d6a`, `e528056`.
There is no remote CI signal to cite; the green results above are local runs at
the exact SHAs. PRs #1–#5 (and late #6) are all MERGED with no checks.

## Late merge note (PEEK-110, out of named scope)

While this verdict was running, PR #6 merged `3d09b65` ("PEEK-110 lane
shutters") into `main` as `e528056`. It changes `js/arena.js` (12 → 14 walls,
11 → 13 waypoints) and updates `docs/evidence/PEEK-102/*`. Current `main` still
passes **38/38**, and the end-to-end match and bot probes above were re-run
against it. PEEK-110 is **not** given a verdict here (not in the requested
task list), but it is the reason PEEK-102's original "open lane" wording is
flagged.

## Evidence files

| File | Contents |
|---|---|
| `test-output-main.txt` | Full `node --test` at `e528056` (38/38, exit 0) |
| `test-output-exact-commits.txt` | Full `node --test` per task/merge commit |
| `peek103-exact-sim.txt` | Exact-commit simulation equals committed `results.json` (canonical hashes) |
| `peek109-browser.txt` | 11/11 synthetic browser checks at `112f99d` and `e528056` |
| `full-loop-probe.html` | Real `main.js` + real game modules, stub HUD/audio/effects |
| `full-loop-probe-result.txt` | Full 0–5 match, phases, timer, 0 errors, PASS |
| `arena-sim.js` | Seeded real-arena bot probe (20 normal / 10 easy / 10 hard) |
| `arena-sim-result.txt` | Win/loss/timeout, stuck, LOS and moving-shot results |
| `ci-status.txt` | Workflows, check runs, PR list |

Commit hash for this evidence is reported in the completion message (a commit
cannot contain its own hash).
