# PEEK-127 — re-check of the PEEK-107 visual findings (report only)

Agent: Bug. Mode: Balanced (game difficulty NORMAL — the build has easy/normal/hard,
so "balanced" = normal). Base: `main` @ `54a49db` (PEEK-124 HUD fixes merged).
No code edits. This file, `poses.html` and the PNGs are the only changes.

Purpose: re-shoot the PEEK-107 phases on current `main` and say pass or fail for each
PEEK-107 finding, with the screenshot that shows it.

## Method

- Served the checkout with `python3 -m http.server` on `127.0.0.1:8123` and opened
  `docs/evidence/PEEK-127/poses.html?pose=<name>&size=desktop|phone`.
- `poses.html` runs the real `index.html` in an iframe, stops the animation loop after
  one frame, and poses the live state object that `PEEK.hud.draw` receives. Same
  approach as PEEK-107 and PEEK-124. No game file changes.
- The 9 poses are: title, countdown, play (spread 0.12), playbase (spread 0.01),
  top (player under the top bar), bottom (player on the ammo strip), reload (player and
  bot on the strip, reloading), roundEnd, matchEnd. Each pose at both sizes.
- Sizes, device pixel ratio 1: desktop `1280x720` (canvas fills the window), phone
  landscape `844x390` (canvas 693x390, letterboxed by `css/style.css`).
- Stills: `google-chrome --headless=new --virtual-time-budget=3000 --screenshot`.
- Numbers below come from the PNGs with a small Python/PIL script (deleted, outside
  the repo). Logical canvas coordinates map to desktop pixels by 4/3, and to phone
  pixels by 0.7219 at an x offset of 75.
- The 5 phases are posed, not reached by playing 5 rounds, so live play can differ.

## Verdict per PEEK-107 finding

| # | PEEK-107 finding | Result | Main evidence |
|---|---|---|---|
| 1 | High — whole HUD fades to 42 % when a fighter is near a bar | **Pass** (fixed) | `03`, `06`, `13`, `14`, `15`, `16` |
| 2 | High — bottom ammo panel buries a fighter on that strip | **Pass** (fixed) | `07`, `08` |
| 3 | Medium — touch buttons defined but not drawn | **Pass** (fixed in PEEK-122) | `03-phone`, `07-phone`, `08-phone` |
| 4 | Medium — recoil cone faint and very thin | **Pass** (fixed) | `09`, `10`, `03` |
| 5 | Medium — small fixed text on the phone | **Pass** (fixed) | `11`, `12`, `01-phone` |
| 6 | Low — arena shows through the title backdrop | **Pass** (fixed) | `01-title-desktop` |
| 7 | Low — countdown has no scrim | **Pass** (fixed) | `02-countdown-desktop` |
| 8 | Low — red `0:00` timer stays at round/match end | **Pass** (fixed) | `04`, `05` |
| 9 | Low — score digits sit away from their labels | **Open** (unchanged, cosmetic) | `03` |

## Detail

### 1. HUD fade — Pass

The old code put `ctx.globalAlpha = .42` on the whole HUD. It is now local to the top
bar (`js/hud.js:status()`), and the bar text gets a dark outline instead of fading.

Measured on the same pixel points with and without a fighter at the bar:

| Point | `play` (no fighter near bar) | `top` (player at y 24) |
|---|---|---|
| ammo panel fill, logical (430, 500) | (10, 21, 34) | (10, 21, 34) |
| `NORMAL` text, brightest pixel | 255 | 255 |
| `SOUND ON` text, brightest pixel | 255 | 255 |
| top bar background, logical (250, 8) | (6, 16, 31) | (11, 22, 36) |

The phone shots give the same numbers. So only the bar itself goes semi see-through
when a fighter is under it. The ammo panel and the two bottom labels do not change.

Crops `13` (normal) and `14` (fighter near bar) show it: the bar lets the fighter
through, and `YOU`, `66 HP`, `0:42` stay opaque white on top.

### 2. Ammo panel vs fighter — Pass

The panel now picks one of three slots and moves away from a fighter.

- `07-ammo-cover-player`: player at (480, 505). The panel moves to the left slot
  (centre x 240, span 156–324). The fighter is whole; its dark nose chevron is at
  (18, 35, 51) in the shot, the expected colour, not covered.
- `08-reload-panel-moves`: player at (480, 505) and bot at (240, 505). The left slot is
  taken, so the panel goes right (centre x 720, span 636–804) and shows `RELOADING`
  with its bar. Both fighters are visible.
- Same result at phone size. The panel no longer covers the player or the bot.

### 3. Touch buttons — Pass

`PAUSE`, `MUTE` and `RELOAD` buttons with icons and labels are drawn at the top
corners in `03-play-phone`, `06`, `07` and `08`. The reload button is in the top right,
the other two top left, and they do not touch the score row. Fixed by PEEK-122
(`js/hud.js:161` reads `P.input.buttons`). The fixture reports a coarse pointer, as a
phone would.

### 4. Recoil cone — Pass

The cone is stronger than at PEEK-107: fill `#55ffda60` (was `#55ffda20`), outline
`#79ffe2ed` at 2 px (was `#55ffda80`).

Cone pixels inside the wedge box (logical 426–482 × 248–292, background excluded):

| Pose | Desktop | Phone |
|---|---|---|
| spread 0.12 | 1378 px | 395 px |
| spread 0.01 (base) | 484 px | 152 px |

That is 2.8× more visible area at mid spread than at base spread. Crops `09` and `10`
show the difference: the wide cone is a filled wedge with a clear rim; the base cone is
a thin line. It is still a narrow wedge by design (half-angle 0.12 rad, 74 px reach is
about 17 px tall at the tip), but it no longer reads as a hairline.

### 5. Phone text — Pass

The small fixed labels grew from 15 logical px to 20 logical px in PEEK-124.
At phone scale (693/960 = 0.7219) that is 14.4 CSS px of font, cap height about 10 px
measured in the shot. Before it was about 10.8 CSS px.

- `11-phone-hud-label-zoom` (3×): `NORMAL` is crisp.
- `12-phone-title-help-zoom` (2×): `Stop to shoot straight / First to 5` is crisp.
- `01-title-phone`: the whole title fits, no clipping.

Button labels `PAUSE`, `MUTE`, `RELOAD` are still 12 logical px (8.7 CSS px). They are
small, but each button also has an icon, so the label only supports the icon.

### 6. Title backdrop — Pass

`title()` now fills `#06101e` at full opacity. In `01-title-desktop` the pixel at a wall
location (logical 470, 180) is (6, 16, 30), the plain background colour. No arena
blocks or spawn markers show behind the logo and buttons, at either size.

### 7. Countdown scrim — Pass

`draw()` fills `#050b1380` over the arena before the digit. A wall pixel (logical 250,
140) goes from (53, 73, 94) in `03-play-desktop` to (29, 42, 57) in
`02-countdown-desktop`, about 45 % darker. The `3` stands clear of the arena now.

### 8. Timer at the end of a round and match — Pass

The clock is only drawn while the round runs. Brightest pixel in the clock box
(logical 455–505 × 18–45): 255 in `03-play-desktop`, 31 in `04-roundEnd-desktop` and
31 in `05-matchEnd-desktop`. So there is no red `0:00` next to `ROUND WON` or
`MATCH WON`.

### 9. Score digits next to the clock — Open

Not changed. `04-roundEnd-phone` reads `YOU · HP · pips · 2 · 1 · pips · BOT · HP`
with the clock gone, so the two digits now sit side by side in the middle. Legible,
but the digit is still farthest from its own label. Cosmetic only.

## New observations (not in PEEK-107)

1. **Low — score digit has weak contrast when the bar fades.** In `14` (desktop) and
   `15` (phone) the mint score `2` sits on the mint fighter body under the faded bar.
   The dark outline keeps it readable, but it is the weakest element on the screen.
   The clock (`0:42`, white with outline) stays clear.
2. **Low — a fighter under the bar hides part of the score row.** Expected result of
   the local fade; the player can still see themselves, which was the point of the fix.

## Evidence files

| File | Phase or check | Size |
|---|---|---|
| `01-title-desktop.png`, `01-title-phone.png` | title | both |
| `02-countdown-desktop.png`, `02-countdown-phone.png` | countdown, `3` | both |
| `03-play-desktop.png`, `03-play-phone.png` | play, 2–1, 0:42, 17 / 30, spread 0.12 | both |
| `04-roundEnd-desktop.png`, `04-roundEnd-phone.png` | ROUND WON, 3–1 | both |
| `05-matchEnd-desktop.png`, `05-matchEnd-phone.png` | MATCH WON, 5–2, menu | both |
| `06-hud-fade-top-desktop.png`, `06-hud-fade-top-phone.png` | player at y 24, under the top bar | both |
| `07-ammo-cover-player-desktop.png`, `07-ammo-cover-player-phone.png` | player at (480, 505) | both |
| `08-reload-panel-moves-desktop.png`, `08-reload-panel-moves-phone.png` | player and bot on the strip, reload | both |
| `09-cone-spread012-desktop.png`, `09-cone-spread012-phone.png` | 2× / 3× crop, cone at 0.12 | both |
| `10-cone-spread001-desktop.png` | 2× crop, cone at 0.01 | desktop |
| `11-phone-hud-label-zoom.png` | 3× crop, `NORMAL` | phone |
| `12-phone-title-help-zoom.png` | 2× crop, title help lines | phone |
| `13-topbar-normal-desktop.png`, `14-topbar-fighter-near-desktop.png` | 2× crop, top bar with and without a fighter | desktop |
| `15-topbar-fighter-near-phone-zoom.png`, `16-topbar-normal-phone-zoom.png` | 3× crop, same on phone | phone |
| `poses.html` | fixture used for every shot | — |

To reproduce: serve the checkout, open
`http://127.0.0.1:8123/docs/evidence/PEEK-127/poses.html?pose=play&size=phone`.
Keys 1–9 switch poses when you open it by hand.

## Checks

- `node --test tests/logic.test.js` → 8 pass, 0 fail.
- Headless Chrome with `--enable-logging=stderr`: no console errors or warnings from
  the game scripts in the captures.
- Not checked: real play on a phone, real rounds played to 5, frame rate.

## Verdict

All five findings the request asked about are fixed on `main` @ `54a49db`, and the three
extra PEEK-107 items (title backdrop, countdown scrim, end timer) are fixed too. Only
the cosmetic score-digit position is unchanged. Two new low notes above: score contrast
under the faded bar, and the fighter partly covering the score row in that same pose.
