# PEEK verdict — wave 2 (main 65d5cfa)

Date: 2026-12-13
Model: **DeepSeek V4.1 Flash Free** (`opencode/deepseek-v4.1-flash-free`)
Measured commit: **`65d5cfa4c958f65f4f68c7a371879feab755f4e5`**
("Merge pull request #12 from 0x404-1/peek-112")
Fresh worktree: `/tmp/opencode/peek-wave2-65d5cfa`
Local Node: `v24.22.2`; CI Node: `v20.20.2`
This commit adds only this evidence file; no source, test or packet file is changed.

Commit context: all measurements below are at `65d5cfa` unless stated. The
evidence branch is based on `origin/main` **`93237e1`** ("PEEK-126 Merge
freight bay art (#20)"). `origin/main` moved several times during the review
(`507cb6c` PEEK-106, then #14–#20); those later main pushes were green, and the
only failed run in the repository remains `49066536767` described below.

## Verdicts

| Task | Commit | Local `node --test` | CI on PR | Verdict |
|---|---|---|---|---|
| PEEK-112 hit feedback / facing cues | `0247982` | 42/42 | **FAILURE** 41/42 | **PASS-WITH-FLAG** |
| PEEK-113 bot navigation fix + tuning | `c8f609d`, `26007ff` | 40/40 | success 40/40 ×2 | **PASS** |
| PEEK-114 gamepad | `f96b701` | 54/54 | success 54/54 | **PASS-WITH-FLAG** |
| PEEK-118 touch buttons | `47afbb2` | 69/69 | success 69/69 | **PASS** |

Overall: **PASS-WITH-FLAG, 0 FAIL.**

No packet files exist for PEEK-112/113/114/118; acceptance is inferred from
each PR body + the evidence README at the commit, exactly as PEEK-109 was in
wave 1.

## CI status — main

| Main commit | Meaning | Run | Result |
|---|---|---|---|
| `f9df2c5` | PEEK-116 CI merge | 49063508046 | success 38/38 |
| `e337e84` | PEEK-115 merge | 49063530236 | success 40/40 |
| `dbccbc3` | PEEK-108 merge | 49063590959 | success 40/40 |
| `807c5be` | PEEK-114+118 merge | 49066737261 | success 69/69 |
| `3c91a43` | PEEK-113 merge | 49066761673 | success 69/69 |
| **`65d5cfa`** | **PEEK-112 merge (measured)** | **49066791765** | **success 71/71** |
| `507cb6c` | PEEK-106 merge (after measurement) | 49067534288 | success 71/71 |

Every push to `main` is green. The red PEEK-112 check is only on the PR head,
not on `main`: the merge-triggered run passed.

## CI status — each PR

| PR | Head | Check | Result |
|---|---|---|---|
| #7 PEEK-108 verdict | `1284492` | — | **0 check runs** (opened before the workflow existed) |
| #8 PEEK-116 CI | `e88f059` | `node --test` | success 38/38 (also 49063072922) |
| #9 PEEK-115 shell | `3ce64a6` | — | **0 check runs** (merged 17 s after the workflow landed; no push to the PR head) |
| #10 PEEK-114+118 | `f96b701` | `node --test` | success 54/54 (49063676988) |
| #10 PEEK-114+118 | `47afbb2` | `node --test` | success 69/69 (49066710958) |
| #11 PEEK-113 | `c8f609d` | `node --test` | success 40/40 (49065740934) |
| #11 PEEK-113 | `26007ff` | `node --test` | success 40/40 (49065883248) |
| **#12 PEEK-112** | **`0247982`** | **`node --test`** | **FAILURE 41/42 (49066536767)** |
| #13 PEEK-106 (out of scope) | `d2089f7` | `node --test` | success (49067270303) |

## The one failed run (GitHub notification)

There is exactly **one failed run in the repository history**:

- Run **49066536767** — https://github.com/0x404-1/peek/actions/runs/49066536767
- Workflow `test`, event `pull_request`, branch `peek-112`
- Head **`02479825f55badd137b0c69969a58c5d67e0e240`** (PEEK-112)
- Started 2026-12-13T04:25:40Z, job `node --test` failed after 11 s on Node **v20.20.2**
- `# tests 42  # pass 41  # fail 1`

Failing test:

```
not ok 41 - scripted round ends by death (open lane duel)
  AssertionError: Expected values to be strictly equal: false !== true
  at tests/logic.test.js:265:10
  assert.equal(alive.alive, true);   // the "survivor" was also dead
```

**It is not the old flaky bot-LOS test.** Both LOS tests passed in that run:

- `ok 39 - bot never fires without line of sight (static occluded setup)`
- `ok 40 - bot fires only with LOS and never moves while firing (live loop)`

The failure is a **same-frame mutual kill**: `runScriptedRound()` checks
`!player.alive` before `!bot.alive`, so when both fighters die in the same
`updateBullets` step the result is "botWins" while the bot is also dead, and
the survivor assertion fails. `tests/logic.test.js` never loads `js/main.js`,
which is PEEK-112's only changed file, so PEEK-112 cannot have caused it.

## Repeated `tests/logic.test.js` (Dai navigation fix)

At the measured main **`65d5cfa`**:

- Requested run: **20/20 pass, 0 fail** (one process per run).
- Extended confirmation: **298/300 pass**; the 2 failures are the same
  `scripted round ends by death (open lane duel)` line-265 mutual-KO flake.
  **0 failures of the bot-LOS live-loop test in 320 runs.**

Before PEEK-113 was merged (pre-fix bot):

- `e337e84` (main before PEEK-112/113): **95/100 pass** — 5 LOS live-loop failures.
- `0247982` (PEEK-112 head, pre-113): **145/150 pass** — 5 LOS live-loop failures
  (4/50 + 1/100).
- Aggregate pre-fix LOS flake rate: **10/250 ≈ 4%**.

So the Dai navigation fix removed the old bot-LOS flake (0/320). The mutual-KO
flake is separate, pre-existing, rare (~0.7%), and is what the CI run hit.

## Per-task findings

### PEEK-112 — PASS-WITH-FLAG

Commit `0247982`; only `js/main.js` + `docs/evidence/PEEK-112/`.

- Verified in code: 34 ms hit-stop (`stopDuration=.034`) with dt carry-over,
  player-only shake (`event.team === 'player'` is the victim), dead-fighter
  marker, 74 px aim cone clipped by `rayHitWall`, facing chevron, 450 ms
  `reveal` before the opaque banner, reload queued across a fully-stopped frame.
- `feedback.test.js` (2 tests) drives the real `js/main.js` with stubs and
  asserts both hits stop for two frames, only incoming damage shakes, reload
  survives, marker appears before the banner and clears at spawn.
- Local suite at the commit: **42/42**; screenshot `feedback.jpg` inspected
  (hit-stop, clipped cone, marker, death banner).
- Flags:
  - PR #12 merged with a **red check** (41/42) caused by the unrelated
    scripted-round mutual-KO flake; no re-run was done.
  - **60 fps is not demonstrated**: the author's own browser reports 2.0–2.8 fps
    gameplay / solid fill; synthetic callback p95 is 0.30 ms. Recheck on target
    hardware is explicitly pending.
  - No packet file; acceptance is the PR body.
- Non-blocking: the `open lane duel` test name is stale since PEEK-110 shutters.

### PEEK-113 — PASS

Commits `c8f609d` (fix + tuning) and `26007ff` (all-difficulty sims); only
`js/bot.js` + evidence.

- Graph/Dijkstra pathfinding over waypoints + spawns + inflated wall corners,
  circle-clear edges, lookahead following, slide guard, 0.4 s odometer stuck
  watchdog that repaths to a different waypoint, reachable peek-spot
  validation, nearest-neighbour patrol, LOS-guarded strafing, 2.2 s retreat cap.
- Targeting/firing remains LOS-only: `seen = hasLoS(...)`; the returned
  `firing` requires `seen && reactionTimer <= 0`; bursts force `move = 0`.
- Exact-commit rerun of `docs/evidence/PEEK-113/simulate.js` is **byte-for-byte
  deterministic**: canonical SHA-256 of the rerun equals the committed
  `results.json` (`fc70ed11…`), `allChecksPassed: true`, all 12 checks true.
- Sim summary: 20/20 LOS + 20/20 peek on Easy/Normal/Hard, max stuck 0.0 s,
  0 wall clips, 0 no-LOS shots, 0 moving shots, 9/9 wall-contact runs clean,
  240 tuning rounds with 0 timeouts.
- Local suite **40/40**; CI green on both heads; legacy PEEK-103 seeded sim at
  `65d5cfa` still passes all 10 checks (`beatableOnNormal`, `noInstant180`, …).
- Independent PEEK-108 arena probe at `65d5cfa` (20 normal / 10 easy / 10 hard,
  scripted player): 8/12 player/bot wins normal, 6/4 easy, 3/7 hard; max stuck
  0 s; 0 bad-LOS; 0 moving shots; 0 timeouts. Bot is stronger than pre-fix but
  still beatable, and difficulty ordering is correct in this probe.
- Note: in PEEK-113's own 40-seed tuning table Normal (9/40 bot wins) is a hair
  "easier" than Easy (10/40) for the new-player archetype — within sample noise,
  and the independent probe orders Easy < Normal < Hard correctly.

### PEEK-114 — PASS-WITH-FLAG

Commit `f96b701`; only `js/input.js` + harness/evidence.

- Mapping verified in code and 14 DOM-free tests: LS move with 0.22 analog
  deadzone and WASD blend cap, RS aim + fire past deadzone, RT fire without
  changing aim, X/Square reload edge, Start pause, Back mute; touch wins, pad
  composes with WASD, mouse aim only without a pad; `pointerMode` untouched;
  malformed pads rejected; `Intent` identity stable; no-pad path a no-op.
- Full suite **54/54** at the commit; CI success; headless `?demo=pad`
  reproduced the committed status: `pad=on move=(0.76,-0.29) aim=127deg
  fire=true`.
- Flags:
  - Evidence README says the RT threshold is `PAD_TRIGGER (0.4)`; the code and
    tests use **0.5** (0.7 fires, 0.4 does not). Documentation error only.
  - No physical gamepad was tested; evidence is a synthetic injected pad
    (headless Chrome has no `navigator.getGamepads`). HUD hint is optional and
    not wired.
- The PR body correctly calls out the pre-existing LOS live-loop flake.

### PEEK-118 — PASS

Commit `47afbb2`; only `js/input.js` + harness/evidence.

- `PEEK.input.buttons` is a stable 3-entry array: pause `{14,66,64,48}`, mute
  `{86,66,64,48}`, reload `{882,66,64,48}` — under the HUD bar (y 0–58), all
  48 px tall, non-overlapping.
- Touch routing happens before the stick split: a touch inside a zone never
  becomes a move/aim stick; edges feed the existing `pausePressed` /
  `mutePressed` / reload-TTL machinery; held buttons ignore extra fingers;
  slide-off keeps `pressed`; `justPressed` is cleared by `endFrame()`;
  `releaseAll()`/`reset()` clear; mouse and gamepad paths unchanged.
- 15 tests; full suite **69/69** at the commit; CI success; headless
  `?demo=buttons` reproduced `|| PAUSED [M] MUTED`, `move=(0.00,0.00)` with the
  pause/mute zones highlighted and reload unpressed.
- Notes (not flags): the in-game HUD does not draw the zones yet (`hud.js`
  unchanged; the task was data-only and says the HUD can draw them later), and
  physical multi-touch was not verified — evidence is synthetic touch events.

## Reproduction

```
git worktree add --detach /tmp/w2 65d5cfa
cd /tmp/w2
node --test                                  # 71/71
for i in $(seq 1 20); do node --test tests/logic.test.js; done

# per task commit (detached worktrees)
node --test        # 0247982 42; 26007ff 40; f96b701 54; 47afbb2 69
node docs/evidence/PEEK-113/simulate.js      # exit 0, results.json unchanged
node docs/evidence/PEEK-103/simulate.js      # legacy acceptance still passes
node docs/evidence/PEEK-108/arena-sim.js     # real-arena bot probe

# headless demos (exact commits)
google-chrome --headless=new --disable-gpu --no-sandbox \
  --allow-file-access-from-files --window-size=1280,720 \
  --virtual-time-budget=4000 --dump-dom \
  "file://$PWD/docs/evidence/PEEK-102/harness.html?demo=pad|buttons"
```

## Local run artifacts (not committed)

- `/tmp/opencode/verdict-wave2/test-runs.txt` — 20-run and 300-run counts, per-commit totals
- `/tmp/opencode/verdict-wave2-logic20-65d5cfa.txt` — the requested 20 runs
- `/tmp/opencode/f65-*.txt` — extended 300 runs (failures 114 and 282)
- `/tmp/opencode/peek112-full.log` — full failed CI log
- `/tmp/opencode/verdict-wave2/peek113-sim.txt` — canonical hash equality
- `/tmp/opencode/arena-at65.txt` — independent bot probe on main
