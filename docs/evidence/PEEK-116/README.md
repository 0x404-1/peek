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

**Success** — run [49063072922](https://github.com/0x404-1/peek/actions/runs/49063072922),
PR #8, head `80b67b3fcaef404b12745c920748c932b11be121`:

- Event: `pull_request` (base `main`), job `node --test` success in 8s.
- Node **v20.20.2** on `ubuntu-latest`.
- `node --test`: **38 tests, 38 pass, 0 fail**.
- Full metadata, log excerpt and the action-runtime Node 20 deprecation note:
  `first-run.txt`.

The first run's head was the workflow commit; pushing this evidence adds one
more `pull_request` run on the same PR.
