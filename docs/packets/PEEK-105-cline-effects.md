# PEEK-105 — Cline: OUT (no API limits left, B 2026-12-13)
Effects moved to Kilo under PEEK-104. Do not dispatch this packet today.
Read `00-BOARD-AND-INTERFACES.md` first. Own only `js/effects.js`.
Implement `PEEK.effects.spawn(event)`, `update(dt)`, `draw(ctx)`: muzzle flash, bullet tracers, wall sparks, hit flash/ring, death burst, low-hp pulse helper. Cap particle count for phone performance. No gameplay state changes.
Acceptance: effects fire from events only; 60fps feel on a mid phone; no console errors. Evidence: commit hash, screenshot.
