# PEEK-124 visual checks

Serve the checkout and open docs/evidence/PEEK-124/poses.html at 1280 × 720.
Append ?phone for an 844 × 390 landscape iframe. With focus on the parent page,
press 1 through 8 for title, countdown, play, top overlap, bottom overlap,
two-fighter reload, round end and match end. The fixture poses the real page
with fixed state for repeatable comparisons, following PEEK-107.

The top shot places the player behind the score. Only the background fades.
The bottom shot places the player at (480, 505). Reload adds the bot at
(240, 505) so the 168 × 38 panel moves to the right. At 390 CSS pixels high,
the 20-unit difficulty, sound and keyboard text renders at about 14.4 CSS pixels.
The cone is shown at 0.12 radians. Both end scenes have an expired clock.

Run node --test for the full suite. The PEEK-123 browser regression also passed
all 12 checks across two accelerated matches. Phone screenshots use a browser
viewport, not physical hardware.
