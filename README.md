# PEEK prototype

One-day playable-vs-bot duel build, 2026-12-13. Working name only.

Open `index.html` in a browser, or serve the folder: `python3 -m http.server 8000`.

Board and packets: `docs/packets/00-BOARD-AND-INTERFACES.md`.

## How to play

A 1-v-1 duel against the bot in one arena with one rifle. First to 5 round wins takes the match. Each round lasts up to 60 seconds, and the player with more HP at the end wins the round.

On the title screen, pick easy, normal or hard before the match starts.

**Stop to shoot straight.** Your shots spread more while you move, so stand still to tighten your aim before firing.

### Touch

- Left thumb: move (floating stick, appears where you touch).
- Right thumb: aim and fire. Push past the deadzone to fire.
- Top-left: pause (II) and mute (M). Top-right: reload (R).

### Keyboard and mouse

- WASD: move.
- Mouse: aim.
- Hold left mouse button: fire.
- R: reload.
- P or Esc: pause.
- M: mute.

### Gamepad

A standard-layout gamepad is detected after you press a button on it.

- Left stick: move.
- Right stick: aim and fire.
- Right trigger: fire without changing aim.
- X / Square: reload.
- Start: pause.
- Back / Select: mute.

Touch sticks take priority over the gamepad, and the gamepad works alongside WASD.
