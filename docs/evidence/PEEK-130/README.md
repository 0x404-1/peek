# PEEK-130 synth checks

Run node --test from the checkout. Serve the repository root over HTTP
and open docs/evidence/PEEK-130/mix.html. The page schedules the production
synth into a 48 kHz OfflineAudioContext. No audio assets are used or saved.

levels.txt contains sample peaks relative to 1.0 full scale and the first
100 ms RMS for each cue. The run includes simultaneous eliminations,
all seven cues retriggered every 15 ms, mute during a phrase, unmute,
and a combat-generated reload passed through effects.spawn. Muting fades
over 5 ms. The test checks silence after the fade and after the unmute click.
These are signal measurements. Physical speaker playback was not evaluated.

The PEEK-123 browser regression passed all 12 checks. Node tests cover manual
and automatic reloads, effects forwarding, pitch schedules and overlap limits.
If main starts calling audio.play for reload directly, remove the temporary
effects.spawn adapter from audio.js.
