# PEEK-104 — Kilo: shell, HUD, menus, audio, effects
Read `00-BOARD-AND-INTERFACES.md` first. Own only `index.html`, `css/style.css`, `js/hud.js`, `js/audio.js`, `js/effects.js`.
Page: full-screen landscape canvas, letterboxed, touch-action none, script order per board. HUD draw: HP bars, ammo/reload, score pips, timer, difficulty, mute icon, stick visuals, countdown, round/match banners, title screen with difficulty choice (click/tap zones exported as `PEEK.hud.titleChoice`), pause overlay. Audio: WebAudio synth shot/hit/death/countdown/round/click, mute toggle, resume on first user gesture.
Effects (`js/effects.js`): `PEEK.effects.spawn(event)`, `update(dt)`, `draw(ctx)` — muzzle flash, tracers, wall sparks, hit flash/ring, death burst. Cap particles for phone performance. No gameplay state changes.
Acceptance: readable on phone landscape and desktop; title to match flow clear without instructions from B; no external assets. Evidence: commit hash, screenshots.
