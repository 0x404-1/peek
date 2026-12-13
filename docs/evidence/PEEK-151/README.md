# PEEK-151 playtest

Rocket travel increased from 240 to 390 game units/s (+62.5%). A 300-unit
crossing takes about 0.77 s, or 46 frames at 60 Hz. The existing projectile,
splash and self-splash code is unchanged. The PEEK-140 travel assertion now
expects 19.5 units after 50 ms. Sniper damage remains 100.

The game supplies continuous facing angles. Both living snipers show a thin
team-colored center line during play, including before firing, except during
reload. The HUD checks live arena geometry every frame and clips to the first
wall or arena boundary.

Run `node --test docs/evidence/PEEK-151/playtest.test.js` for travel, damage
and canvas endpoint checks. Run `node --test` for the full suite.
An intermittent PEEK-133 patrol assertion (zero moving frames) also reproduced
on the unchanged base tree at 13818c9, identical to 200afea. No bot changes.

Serve the root, open docs/evidence/PEEK-146/phone.html and select Sniper on
Yard, Easy. This 740 × 360 browser capture shows both lines stopping at cover.

![Aim lines in play](laser.jpg)
