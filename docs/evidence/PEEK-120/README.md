# PEEK-120 — README how-to-play (finisher)

Haiku drafted a "How to play" section for `README.md` (uncommitted in the main
checkout). This packet finishes it: verified the working tree contained only
that README change (tracked), branched `peek-120` from `origin/main`, and
committed the edit verbatim plus this evidence.

Content added: match format (first to 5, 60s rounds, HP tiebreak), difficulty
select, stop-to-shoot-straight tip, and controls for touch (floating left
stick, right-stick aim/fire past deadzone, pause/mute/reload buttons),
keyboard+mouse (WASD/mouse/R/P/Esc/M), and gamepad (sticks, RT fire, X/Square
reload, Start pause, Back/Select mute). No code changed.

## Tests

- `node --test` — 75/75 pass on `origin/main` base (see `tests.txt`).
