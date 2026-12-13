# PEEK-107 — visual QA (report only)

Agent: Bug. Mode: Balanced (game difficulty NORMAL — the build has easy/normal/hard,
so "balanced" = normal). Base: `main` @ `507cb6c` (PEEK-106 title/help text merged).
No code edits. This file and the PNGs are the only changes.

Rebase note: after the captures, the branch was rebased onto `main` @ `477391b`
(PEEK-121 bot rebalance, PEEK-122 touch buttons, PEEK-123 pause/rematch menus merged).
The PNGs show the `507cb6c` build. I did not re-capture, so a finding below may already
be out of date on current `main`; the shots are still valid for the build they show.

## Method

- Served the real page with `python3 -m http.server` on `127.0.0.1:8123`, and loaded
  the real `css/style.css` and `js/*.js` into a temporary harness page outside the
  repo (deleted afterwards).
- The harness wrapped `PEEK.hud.draw` to read the live state object, then set phase,
  score, HP, ammo, timer and fighter positions. The 5 phases were posed this way, not
  reached by playing 5 rounds, so a real 20-second round in play may differ.
- Sizes, device pixel ratio 1:
  - desktop `1280x720` — canvas 1280x720, fills the window.
  - phone landscape `844x390` — canvas 693x390, letterboxed by `css/style.css`.
- Still images: `google-chrome --headless=new --virtual-time-budget=2500 --screenshot`.
- Tests: `node --test tests/logic.test.js` → 8/8 pass.

## Verdict

Playable and clear for the frozen scope (one arena, one rifle, bot duel, first to 5).
Two real layout problems remain: the HUD fades while you fight near it, and the bottom
ammo panel can cover your fighter. Both are in `js/hud.js`. Nothing blocks a playtest.

## Files

| File | Phase | Size |
|---|---|---|
| `01-title-desktop.png` | title | desktop |
| `01-title-phone.png` | title | phone |
| `02-countdown-desktop.png` | countdown, `3` | desktop |
| `02-countdown-phone.png` | countdown, `3` | phone |
| `03-play-desktop.png` | play, 2–1, 0:42, 17 / 30, spread 0.12 | desktop |
| `03-play-phone.png` | same | phone |
| `04-roundEnd-desktop.png` | ROUND WON, 3–1 | desktop |
| `04-roundEnd-phone.png` | same | phone |
| `05-matchEnd-desktop.png` | MATCH WON, 5–2 | desktop |
| `05-matchEnd-phone.png` | same | phone |
| `06-hud-overlap-topbar-desktop.png` | play, fighter under top bar | desktop |
| `07-hud-overlap-ammobar-desktop.png` | play, fighter under ammo panel | desktop |
| `08-phone-topleft-hud.png` | play, fighter under top bar | phone |

## Findings

### 1. High — whole HUD fades to 42 % when a fighter is near it (`js/hud.js:107`)

`if (s.phase === 'play' && (nearHud(s.player) || nearHud(s.bot))) ctx.globalAlpha = .42;`
dims the **entire** status layer, not only the part that collides.

`nearHud(f)` is true when `f.y < 76` or when `f.y > 460 && f.x > 320 && f.x < 640`.
So while either fighter is under the top bar, the timer, both scores, both HP
readouts and the pips all go to 42 %. Evidence: `06`, `08`.

Cost: score, timer and HP are the numbers a player checks mid-fight, and they are
weakest exactly when someone is shooting from the top edge. On the phone the faded
15 px labels drop below comfortable reading size. The intent (keep the fighter
visible) is right; a partial dim, a moving bar, or drawing the fighter above the bar
would fix it without losing the HUD.

### 2. High — bottom ammo panel sits on the play area and covers the fighter (`js/hud.js:72`)

Panel box: x 342–618, y 479–531, fill `#06101ee6` (90 % opaque). The arena floor is
usable down to y 540, and `SPAWNS`/`WALLS` leave that strip walkable.

Evidence `07`: the player at (480, 505) is almost fully hidden by the panel, and the
ammo pips are drawn across the body. The player can also lose track of their own
muzzle direction there. Same strip is covered on the phone (canvas y 479–531 of 540).

### 3. Medium — touch buttons are invisible (`js/input.js:73`, `js/hud.js`)

**Fixed since these shots:** PEEK-122 added the draw loop (`js/hud.js:161` reads
`P.input.buttons`), so current `main` shows pause, mute and reload. Kept for the record.

PEEK-118 defines three fixed touch zones — pause (14, 66, 64x48), mute (86, 66, 64x48),
reload (882, 66, 64x48) — and routes them into the same edges as P/M/R. `js/hud.js`
never reads `PEEK.input.buttons`, so nothing is drawn for them. Evidence: `03-play-phone`,
`08` show the top corners empty.

Cost on touch: the player cannot see pause, mute or reload, and a stray tap in the
top-left corner pauses the game with no visual cause. `hud.js` already draws
`PEEK.input.sticks`, so the draw code just needs the same loop for `buttons`.

### 4. Medium — recoil cone is faint and very thin

`js/main.js:fighter()` draws the cone with fill `#55ffda20` (12.5 % mint) and stroke
`#55ffda80`. Reach is 74 logical px, clamped by `rayHitWall`.

Evidence `03`: the cone reads as a hairline wedge with a barely visible fill, and at
base spread (0.01 rad) it is a 2 px sliver. The player mostly sees the gun barrel, not
the cone. It is the only feedback that says "your shots will go wide", so a stronger
fill (about 25–30 %) or a minimum pixel width would help. It is at least the right
colour, and at full spread (0.22) it is clearly visible.

### 5. Medium — small fixed text on the phone

HUD labels use 15 logical px; at 693/960 scale that is about 10.8 CSS px.
Affected: `NORMAL`, `SOUND ON`, and the title's keyboard line (`WASD move / Mouse aim…`,
also 15 px). Evidence `01-title-phone`, `03-play-phone`, `08`.

They are not clipped and still readable if you hold the phone close, but they are at
the limit. The main body text (17–18 px logical) is fine.

### 6. Low — arena shows through the title backdrop

`title()` fills `#06101ede` (about 87 %), so wall blocks and both fighter start markers
ghost through behind the logo and the difficulty buttons. Evidence `01-title-desktop`,
`01-title-phone`. It reads as a deliberate arena peek, but the blocks behind the button
row add noise. A full-opacity fill or a blur would remove it.

### 7. Low — countdown has no scrim

`countdown` draws only the big `3` (78 px, centred at 480, 275) — no dim band, unlike
the round/match banner. Evidence `02`. The digit is clear over the arena at both sizes;
it just does not separate from the game one bit.

### 8. Low — timer keeps its end value at round and match end

At `roundEnd` the timer shows `0:00` in red, and at `matchEnd` it shows whatever the
round ended on. Evidence `04`, `05`. It is not wrong, but red `0:00 / 1:00` next to
MATCH WON reads like a fault. Hiding the timer outside `play` would be cleaner.

### 9. Low — score digits sit away from their labels

Player score at x 400, bot score at x 560, with the pips at 295–363 and 653–720.
Read left to right the row is `YOU · HP · pips · 2 · 0:42 · 1 · pips · BOT · HP`.
Evidence `03`, `04`, `05`. The numbers are legible and the colour matches the team;
the digit is just closest to the clock, not to its own label. Cosmetic.

## Passes

- **Bot/player distinction:** player mint `#57efce`, bot red `#ff7364`, both with the
  dark outline. Clear at 1280x720 and still clear at 693 px canvas width (evidence `03`).
  The dead-marker X keeps the team colour.
- **Clipped text:** none. Title tagline, buttons, both how-to lines, the keyboard line,
  HUD, reload line, ROUND/MATCH banners and the rematch hint all fit at both sizes.
- **PEEK-106 fix confirmed:** the title now shows the keyboard/mouse line
  (`WASD move / Mouse aim and fire / R reload / P pause / M mute`) next to the touch
  lines, so desktop users are no longer told to use thumbs only.
- **Round/match end:** banner band, label and hint are centred and readable at both
  sizes; placement above the ammo panel avoids all overlap.
- **Reload state:** `RELOADING` plus the progress bar replace the ammo count in the same
  panel, so the panel height does not jump.
- Console: no errors or warnings from the game scripts in any of the 13 captures.
