# PEEK-146 controls

Run `node --test docs/evidence/PEEK-146/auto.test.js` or `node --test`.
Serve the repository root and open phone.html for the real page in a 740 × 360 frame.
The title opened OFF. I clicked ON, started Normal and pressed P. Clicking OFF
in pause kept the game paused. Screenshots show the enabled state in both menus.

![Title](title.jpg)
![Pause](pause.jpg)

The session option applies to the player only. Auto ignores manual trigger state
and requires a living opponent, clear center LOS and a clear aim ray to the circle.
It keeps the current aim. The single duel uses the bot created at round reset.

Auto capacity rounds two thirds to the nearest integer. Pistol 8, rifle 20,
SMG 21, shotgun 4, sniper 3 and bazooka 2. Mode changes clamp ammunition on
the next combat update. Returning to manual gives no free refill.

The rifle lock runs from shot ten to the next eligible shot 600 ms later.
Releasing earlier breaks continuity. PEEK-101 and PEEK-140 evidence expectations
were updated for the new lock and recovery during it.
