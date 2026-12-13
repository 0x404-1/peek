# PEEK-116 — CI workflow (`node --test`)

Date: 2026-12-13
Model: **DeepSeek V4.1 Flash Free** (`opencode/deepseek-v4.1-flash-free`)

## Scope

Only these files are added/changed by PEEK-116:

- `.github/workflows/test.yml`
- `docs/evidence/PEEK-116/`

No game source, test file, packet or existing evidence file is modified.

## Workflow

| Item | Value |
|---|---|
| Path | `.github/workflows/test.yml` |
| Events | `push` to `main`; `pull_request` targeting `main` |
| Runner | `ubuntu-latest` |
| Node | 20 (`actions/setup-node@v4`, `node-version: '20'`) |
| Command | `node --test` |
| Permissions | `contents: read` |

Reproduced on the PR for this branch as soon as it is opened; it also runs on
every subsequent push to `main`. The repo previously had no workflows and no
check runs (PEEK-108 finding), so this is the first remote test signal.

## Pre-flight (local, not CI)

Local Node is v24.22.2. `node --test` at the branch base `e528056` passes
**38/38** (see `preflight-node24.txt`); the same three test files are expected
to be discovered under Node 20 by the workflow:

- `docs/evidence/PEEK-101/combat.test.js` (3)
- `docs/evidence/PEEK-102/arena-input.test.js` (27)
- `tests/logic.test.js` (8)

## First CI run

Filled in after the workflow's first run; see `first-run.txt`.
