# PEEK-103 — Dai: bot AI
Read `00-BOARD-AND-INTERFACES.md` first. Own only `js/bot.js`.
Bot states: patrol waypoints, peek (move to cover edge, pause, strafe out/in), engage (strafe, stop to fire in short bursts, same recoil rules via Intent), retreat/reload when hp<=34 or ammo low. Targeting only with lineOfSight; remember last seen position for 2s, then patrol. Reaction delay: easy 0.55s, normal 0.38s, hard 0.25s. Aim error: easy 0.09, normal 0.055, hard 0.03 rad, shrinking while bot stands still. No wallhack, no instant 180 aim.
Acceptance: bot completes rounds without getting stuck on walls for >2s; beatable on normal; visibly peeks and stops to shoot. Evidence: commit hash, seeded simulation or playtest notes.
