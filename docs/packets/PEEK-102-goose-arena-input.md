# PEEK-102 — Goose: arena + input
Read `00-BOARD-AND-INTERFACES.md` first. Own only `js/arena.js`, `js/input.js`.
Arena: symmetric 960x540 map, walls/crates, two peek corners, one open lane, spawns at opposite ends, 10-14 waypoints. Implement collideCircle, lineOfSight (segment vs AABB), rayHitWall.
Input: twin-stick touch (left half move stick, right half aim stick; fire when aim stick pushed past deadzone), WASD + mouse aim + mouse hold fire, R reload, P/Esc pause, M mute. Prevent scroll/zoom. Export current Intent plus `pausePressed`/`mutePressed` edge flags and stick visuals data for HUD.
Acceptance: both thumbs work together on phone landscape; WASD/mouse works; no wall clipping; LOS blocked by walls, clear in lane. Evidence: commit hash, phone-viewport screenshot, test notes.
