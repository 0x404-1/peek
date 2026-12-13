# PEEK Day 1 — board and frozen interfaces

One rule today: playable vs bot in 16 hours. Scope frozen. No online, skins, marketplace, accounts, extra maps/weapons, bomb mode, final art/name, CT/T or Counter-Strike assets.

## Stack and layout (classic scripts, no build step, no modules)
- `index.html` — canvas + script tags in this order: config, arena, input, effects, combat, bot, audio, hud, main
- `css/style.css`
- `js/config.js` — `window.PEEK.config`
- `js/arena.js` — `PEEK.arena`
- `js/input.js` — `PEEK.input`
- `js/effects.js` — `PEEK.effects`
- `js/combat.js` — `PEEK.combat`
- `js/bot.js` — `PEEK.bot`
- `js/audio.js` — `PEEK.audio`
- `js/hud.js` — `PEEK.hud`
- `js/main.js` — game state, rounds, loop, render
- `tests/logic.test.js` — `node --test`
- `docs/packets/`, `docs/evidence/<task-id>/`

Logical size 960x540 landscape. All gameplay in logical units. Delta-time update, cap dt at 0.05.

## Frozen contracts
- Config: `W=960,H=540,playerSpeed=210,botSpeed=200,radius=16,hp=100,damage=34,mag=30,reloadTime=1.4,fireInterval=0.13,bulletSpeed=720,roundTime=60,winRounds=5`.
- Arena: `WALLS=[{x,y,w,h}...]`, `SPAWNS={player:{x,y},bot:{x,y}}`, `WAYPOINTS=[{x,y}...]`, `collideCircle(p,r)` mutates/clamps p out of walls and bounds, `lineOfSight(a,b)` returns boolean, `rayHitWall(a,angle,maxDist)` returns distance or Infinity.
- Intent (player and bot both produce this): `{move:{x,y},aimAngle:number,firing:boolean,reload:boolean}`. Move is normalized or zero.
- Fighter: `{x,y,vx,vy,angle,hp,ammo,reloading,spread,alive,team}`. Combat: `createFighter(spawn,team)`, `updateFighter(f,intent,dt,bullets,events)`, `updateBullets(bullets,fighters,dt,events)`.
- Recoil: spread in radians. Base 0.01. Each shot +0.035, moving while firing +0.02 extra, cap 0.22. Recovery 0.35/s when not firing, faster (0.6/s) when standing still. Bullet angle = aimAngle + uniform(-spread,spread).
- Bot: `createBot(difficulty)` returns state; `botIntent(state,bot,player,dt)` returns an Intent. Bot may only use lineOfSight for targeting. Reaction delay and aim error by difficulty.
- Events array entries: `{type:'shot'|'hit'|'death'|'reload'|'wall',x,y,team}` for audio/effects/HUD.
- Audio: `PEEK.audio.play(name)`, `toggleMute()`. Names: shot, hit, death, countdown, round, click.
- HUD: `PEEK.hud.draw(ctx,state)` where state={phase,player,bot,score:{player,bot},timer,countdown,difficulty,muted}. Phases: title, countdown, play, roundEnd, matchEnd, paused.

## Board
- PEEK-101 Codex — combat + main game state/rounds/render (`js/combat.js`, `js/main.js`, `js/config.js`)
- PEEK-102 Goose — arena + twin-stick/WASD-mouse input (`js/arena.js`, `js/input.js`)
- PEEK-103 Dai — bot AI (`js/bot.js`)
- PEEK-104 Kilo — page shell, CSS, HUD/menus, synth audio, effects (`index.html`, `css/style.css`, `js/hud.js`, `js/audio.js`, `js/effects.js`)
- PEEK-105 Cline — OUT today: no API limits left (B, 2026-12-13). Effects moved to Kilo in PEEK-104.
- PEEK-106 Haiku — title/how-to text + CSS micro-edits (after PEEK-104, finisher merges)
- PEEK-107 Bug — visual QA screenshots/report (after first integration)
- PEEK-108 OpenCode — verdict: tests, diff vs packet, CI status (each wave)
- Muse — packets, integration, merges, seeded simulations, verdict record.
- B — go commands and playtests at gates.

## Rules for every agent
Own branch/worktree. Edit only your named files. Commit code + evidence in `docs/evidence/<task-id>/`. Report commit hash. If the contract blocks you, stop and report; do not redesign another agent's file. No secrets in any prompt or file.
