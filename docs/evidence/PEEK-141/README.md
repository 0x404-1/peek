# PEEK-141 — Title weapon choice + weapon HUD + roundTime 45

## What shipped

**Title weapon row** (js/hud.js): six buttons — PISTOL / RIFLE / SMG / SHOTGUN /
SNIPER / BAZOOKA — each with the weapon name, a one-line feel text, and a keycap
1–6. The selected weapon lights mint with an accent underline. Row sits between
the map row and the bottom hints: label at y443, buttons `x = 16 + 156*i`,
y453, 148×52 (difficulty row y302 and PEEK-133-frozen map row y384 untouched).

**Selection**:
- Touch: tapping a weapon button plays 'click' and selects it — `titleChoice`
  hit-tests the weapon row FIRST and returns `undefined`, so a weapon tap can
  never start a match (same gating pattern as the PEEK-133 map taps).
- Keyboard: keys `1`–`6` on the title screen (js/main.js keydown) select and
  also play 'click'.
- The choice persists on the title; `startMatch` pulls `hud.weaponChoice()`
  into `s.weapon` when the match starts.

**Fair duel** (js/main.js resetRound): BOTH fighters are created with
`s.weapon` — the bot mirrors the player's weapon this wave. No combat numbers
were changed: the profiles in `P.config.weapons` (PEEK-140) are untouched.

**In-match HUD** (js/hud.js `ammo()`): one 168×38 translucent panel
(`#06101e99`, PEEK-124 slot constraints kept) showing
- weapon name top-left in mint (`BAZOOKA` for the bazooka, legacy fighters
  with no weapon field fall back to `AMMO`),
- ammo/mag top-right (`19 / 32`; bazooka shows `1 / 2 rockets`; red when
  low), right-aligned pip strip below (pitch `min(4, 152/mag)`),
- while reloading: `RELOADING` plus a progress bar driven by the weapon's
  **profile** `reloadTime` (verified in tests to not use the legacy 1.4s).

**roundTime 60 → 45** (js/config.js one-liner — explicit ticket instruction,
"B's call"; config.js is outside the owned file list, flagged in the PR).
The round timer now starts at 0:45. Three legacy test expectations were
updated deliberately (see run-log.txt): tests/logic.test.js frozen-config
deep-equal, PEEK-101 combat.test.js (timer 45 + frame-drain loop 1260→960
frames so it still lands on roundEnd), PEEK-129 mutual.test.js timer 45.

js/input.js is owned this ticket but needed **no changes**.

## Evidence files

| File | What it shows |
|---|---|
| `weapons-ui.test.js` | 12 node:test assertions — 12/12 green |
| `weapon-demo.html` | Real-module phone QA demo (`?shot=title\|match&bake=ammo\|reload`) |
| `title-844x390.png` | Title: weapon row with SMG lit + keycap 3, map row intact, hints |
| `hud-ammo-844x390.png` | In-match: SMG · 19 / 32 + drained pips, timer 0:44 |
| `hud-reload-844x390.png` | In-match: SMG · RELOADING + profile progress bar, timer 0:43 |
| `browser-console.txt` | `[trace]` console captures of the three demo runs |
| `run-log.txt` | Full suite 169/169 + PEEK-141 12/12 + roundTime-change notes |

## Acceptance mapping

- *Every weapon selectable and playable start to match end* — weaponList() is
  exactly `Object.keys(P.config.weapons)` (test-asserted); selection API +
  spawn path covered; demo plays a match with SMG (fire + reload poses).
- *Name + one-line feel text, keys 1-6 and tap* — drawn per button, tested for
  all six names/feel lines, keycap digits, and both input paths.
- *HUD shows weapon name, ammo/mag, reload state at phone size* — single
  panel, profile-driven counts/pips/bar; screenshots at 844×390.
- *Bazooka shows rockets left* — `BAZOOKA` + `1 / 2 rockets` (test + HUD path).
- *Bot gets same weapon as player this wave* — both fighters spawned with
  `s.weapon`; parity test (same weapon, ammo, spread).
- *Do not change combat numbers* — `P.config.weapons` untouched; only
  `roundTime` changed, on explicit ticket instruction.
- *Tests green* — 169/169 full suite.

## Repro

```
node --test                                              # 169 pass
node --test docs/evidence/PEEK-141/weapons-ui.test.js    # 12 pass
google-chrome --headless=new --no-sandbox --window-size=844,390 \
  --run-all-compositor-stages-before-draw --virtual-time-budget=9000 \
  --enable-logging=stderr --v=0 --screenshot=out.png \
  "file://$PWD/docs/evidence/PEEK-141/weapon-demo.html?shot=title"
# ?shot=match&bake=ammo / ?shot=match&bake=reload for the HUD poses
```
