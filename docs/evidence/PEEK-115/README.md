# PEEK-115

Run `node --test` at the repo root. Serve the checkout with a static HTTP server.
Open `/` to play and `/docs/evidence/PEEK-115/match.html` to replay the browser checks.

The harness embeds the real page at 844 × 390, wraps HUD draw to record frames
and advances requestAnimationFrame callbacks in 50 ms steps. Synthetic inputs
select Hard, pause, mute, resume, fire and reload, then let the bot finish.
The rematch selects Easy and checks simultaneous touch movement, aim and fire.
No score, fighter, AI or phase state is injected. Randomness is live.

The title capture is from the standalone page. The match capture shows the
first frame of each phase and the rematch with two active sticks.
Audio scheduling uses a mocked AudioContext in media.test.js. Speaker output
and physical touch hardware were not tested.
