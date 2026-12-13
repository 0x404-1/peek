# PEEK-126 • Bay 07

All scenery is procedurally drawn into a single opaque 960 × 540 canvas.
Only the evidence uses image files. The static layer is built once and
its texture generator is independent of combat randomness.

Serve the repository root. Open docs/evidence/PEEK-124/poses.html and
press 3 for the posed desktop capture, or append ?phone for 844 × 390.
PEEK-123/menus.html exercises two accelerated matches on the real page.
Run node --test for the cache, cover dimension and gameplay checks.

## Browser timing

The live sample did not reach 60 fps. Even a single solid canvas repaint
was slow in this browser. The synthetic callback sample excludes presentation.
The optional timing.html stress test forces a full pixel readback each frame,
which the actual game never does. Recheck sustained fps on target hardware.

844 × 390  ✓ countdown frozen  ✓ Esc resume  ✓ outside ignored  ✓ mouse resume  ✓ touch resume without fire  ✓ P resume  ✓ touch pause  ✓ restart  ✓ quit  ✓ first to five  ✓ rematch  ✓ title

60 Hz synthetic clock • 356 gameplay frames • 3 player hits • 4 held frames before death
Callback ms (excludes display) • p50 0.30 • p95 1.10 • p99 4.20

30 live gameplay intervals over 23121.1 ms, 1.3 fps

30 solid canvas intervals over 19667.0 ms, 1.5 fps

180 fixed steps with full 960x540 readback. Cost in ms: p50 18.70, p95 35.10, p99 60.80. Within 16.67 ms: 78/180. Excludes presentation.

Timing fixtures in order after the match check are PEEK-112/feel.html, PEEK-112/cadence.html?short, PEEK-112/baseline.html?paint and PEEK-126/timing.html.
