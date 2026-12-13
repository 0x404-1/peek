# PEEK-112

Run node --test from the repository root. Serve the checkout over HTTP and open
the following pages under docs/evidence/PEEK-112/.

- feel.html embeds index.html and drives the real loop at synthetic 60 Hz.
  The screenshot shows aim, impact, death and banner. Callback measurements
  include gameplay and canvas commands but exclude display and screenshot capture.
- cadence.html loads all game scripts on a foreground canvas. Add ?short for
  30 native frame intervals after skipping the countdown.
- baseline.html samples idle callbacks. Add ?paint for a single solid fill
  on a 960 by 540 canvas per frame.

The attached browser could not demonstrate sustained 60 fps. A solid fill alone
also fell below target. The earlier embedded live sample used index.html in an
iframe. See the raw samples below. Recheck on target hardware.

60 Hz synthetic clock • 1082 gameplay frames • 3 player hits • 4 held frames before death
Callback ms (excludes display) • p50 0.10 • p95 0.30 • p99 0.90
30 idle intervals over 533.4 ms, 56.2 fps
30 solid canvas intervals over 15334.2 ms, 2.0 fps
30 live gameplay intervals over 10619.4 ms, 2.8 fps
120 live gameplay intervals over 58416.2 ms, 2.1 fps
