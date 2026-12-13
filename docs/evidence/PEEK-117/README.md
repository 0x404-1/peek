# PEEK-117 — flake verification: live-loop bot test (goose)

Task: run the full test suite and `tests/logic.test.js` 20 times; report pass
counts. **Fix the test only if it still flakes** — without weakening the
assertions (bot fires only with line of sight; never moves while firing).

## Result: no flake — test NOT modified

The Dai navigation fix (merged to main) eliminated the pre-existing flake.
`tests/logic.test.js` is **byte-identical to main** (see commit diff: only
evidence files added). All assertions remain at full strength.

## Pass counts (post-fix, `origin/main` @ 507cb6c)

| Suite | Runs | Green runs | Tests/run | Total passes | Failures |
|---|---|---|---|---|---|
| `node --test tests/logic.test.js` | 20 | **20/20** | 8 | 160 | **0** |
| `node --test` (full suite) | 20 | **20/20** | 71 | 1420 | **0** |

Raw logs: `logic-20runs.txt`, `full-suite-20runs.txt` (one summary line per
run, captured with `node --test … | grep '^ℹ (tests|pass|fail)'`).

## History of the flake (for the board)

- Flagged during PEEK-114 review (see `docs/evidence/PEEK-114/run-log.txt`
  note): `bot fires only with LOS and never moves while firing (live loop)`
  failed **1 of 10 runs on a clean checkout** — verified by stashing the
  in-flight `js/input.js` changes and re-running 10×, so it was never an
  input-task regression.
- Root cause (per the PEEK-110/103 interaction): the live loop's probe —
  player hidden behind the top-left peek wall for 3 s, then stepping into the
  open lane — occasionally raced the bot's navigation on the PEEK-110
  shutter weave, so the bot sometimes failed to acquire LOS within the
  30 s window and the *non-vacuous* assertion (`firingFrames > 0`) tripped.
  The quality-of-life invariant assertions (no fire without LOS, no move
  while firing) never failed.
- After Dai's merged navigation fix: **0 failures in 40 runs** (20 logic +
  20 full suite). The non-vacuous probe now reliably sees the bot engage.

## What was (deliberately) NOT done

- No edits to `tests/logic.test.js` — the packet authorises a fix *only if
  it still flakes*; it does not.
- No assertion weakening anywhere; the strict invariants hold on every
  firing frame across 1420 full-suite test executions.
