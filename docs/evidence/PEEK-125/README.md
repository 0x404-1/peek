# PEEK-125 — mobile shell hardening (goose)

Task: fullscreen on first touch tap, landscape orientation lock attempt,
prevent page scroll/zoom/pull-refresh during play, safe resize handling —
without breaking twin-stick, WASD/mouse, gamepad or touch buttons.
Owned files: `js/input.js`, `index.html` (+ evidence only).

## What lives where

**`js/input.js`** (mobile shell layer, all best-effort and feature-detected):

| Requirement | Implementation |
|---|---|
| Fullscreen on first touch tap | `domTouchStart` → `requestFullscreenOnce()`: first canvas tap calls `documentElement.requestFullscreen({navigationUI:'hide'})`; **once per session** (deliberate: no re-request fight when the user exits fullscreen on purpose). Fully guarded: no API (iOS Safari / DOM-free tests) → no-op; rejection → recorded in `mobile.errors`, never thrown/unhandled |
| Landscape orientation lock attempt | attempted after the fullscreen attempt settles (resolve **or** reject): `screen.orientation.lock('landscape')`, guarded when missing, rejections recorded |
| Page scroll / zoom / pull-refresh | document-level non-passive blockers: `touchmove` (pull-refresh + rubber-band), `gesturechange`/`gestureend` (iOS pinch continuation), `wheel` **only with ctrlKey** (trackpad pinch; plain wheel untouched). Canvas touches were already non-passive + preventDefault-ed (PEEK-102) — these close the page around the canvas |
| Safe resize handling | coordinate mapping re-reads `canvas.getBoundingClientRect()` on **every** event — no cached rect — so rotation / fullscreen / URL-bar resizes re-map correctly with zero JS resize handlers (CSS aspect-fit in style.css owns layout). Regression-tested with a mutating fake rect |

**`index.html`**: `viewport` meta extended (`maximum-scale=1, user-scalable=no,
viewport-fit=cover`) + mobile-web-app meta + inline `<style>` hardening
(`touch-action:none; overscroll-behavior:none; user-select:none;
-webkit-touch-callout:none` on html/body). Canvas layout and the portrait
"rotate" hint stay owned by `css/style.css`.

**Fixes made while hardening (same file, behaviour-preserving):**
- `init()` referenced bare `window`/`document` — now feature-detected like
  `detach()`, so `init` is DOM-optional (testable headless)
- pre-existing init/detach asymmetry: `visibilitychange` listener was never
  removed — now named `onVisibilityChange` and removed on `detach()`

## Evidence

| Claim | Evidence |
|---|---|
| Fullscreen once, orientation after settle, rejections recorded | 7 DOM-free tests in `mobile-shell.test.js` (fake canvas captures real listeners; injected fs/orient fakes; resolve + reject + missing-API paths) |
| Real-browser behaviour | `browser-console.txt` + `mobile-844x390.png` (844×390 phone landscape, headless Chrome): real dispatched `TouchEvent` through `domTouchStart` → `fsAttempts:1` (second tap does not re-request), `PAGE-BLOCK body touchmove defaultPrevented=true`, sticks live `move=(0.79,0.62) aim=-46deg fire=true`, `mode=touch`, pause button `pressed=true` with the harness's `|| PAUSED` flash visible (the game loop consumed the edge first — correct single-consumer semantics; hence `consume=false` in the log) |
| Nothing broken | 74/74 across the six owned suites; 81/81 full repo (`run-log.txt`) |

## Known platform notes

- Headless Chrome accepts the fullscreen request but never settles the
  promise → the orientation attempt (promise-gated) never fires there; the
  unit tests prove both settle paths, and `orientAttempts:0` in the log is
  the guard working, not a failure. On devices with a real user gesture the
  lock follows the fullscreen result as designed.
- iOS Safari has neither `requestFullscreen` on iPhone nor
  `screen.orientation.lock` → clean no-op, errors stay empty; the
  `mobile-web-app-capable` meta covers homescreen-installed fullscreen.
