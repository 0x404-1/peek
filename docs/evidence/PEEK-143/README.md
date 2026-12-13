# PEEK-143 WebAudio voices

Pass the exact name to `PEEK.audio.play(name)`. Gameplay callers are unchanged.

| Name | Sound |
| --- | --- |
| pistol | Sharp 66 ms tap with a steep downward pitch sweep |
| rifle | Bright noise crack followed by a fuller, lower body |
| smg | Three tight rattle pulses starting at 0, 34 and 66 ms |
| shotgun | Deep 295 ms boom with darkening noise and a low pitch drop |
| sniper | Heavy crack with softer echoes at 145 and 330 ms |
| bazooka | Rising launch whoosh with a 110 ms swell |
| rocketBoom | Rolling explosion with three bass and noise pulses over 940 ms |
| emptyClick | Quiet dry double tick spaced 42 ms apart |

Run `node --test` from the repository root. Serve the root over HTTP and open
`docs/evidence/PEEK-143/mix.html` to repeat the offline render or audition cues.
The 48 kHz mono render in levels.txt distinguishes all ten energy profiles
including shot and hit. Simultaneous playback peaked at 0.383 and rapid
retriggers at 0.471 against full scale 1. Muted output and residual tails after
unmute measured zero. The existing PEEK-130/mix.html regression render is in
existing.txt. Measurements cover digital output only.
