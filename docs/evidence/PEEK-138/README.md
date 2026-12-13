# PEEK-138 — public share link for the PEEK folder (Tailscale Funnel)

**Result: PASS.** The PEEK app is reachable from the public internet at a stable
link, with no install on the friend's side, and an update is one `refresh`
command. Learning Playground's funnel was verified untouched throughout.

> **Superseded URL.** This first cut shared the Learning Playground node on
> `:8443`. PEEK now runs its own Tailscale node, so the link is
> **`https://peek.tail200d32.ts.net/`** and the `:8443` mapping on the LP node
> has been removed. See [`dedicated-node/`](./dedicated-node/README.md) for the
> current design, the new transcripts and the screenshots. The rest of this file
> is kept as the record of the first approach.

## Public link (original, now retired)

```
https://learning-playground.tail200d32.ts.net:8443/
```

Open it in any browser, phone or desktop. No Tailscale account, no app, no
install.

## Commands

```bash
bash scripts/tailscale-funnel.sh start     # first run: stage app, serve :8100, publish Funnel :8443
bash scripts/tailscale-funnel.sh refresh   # after a code change: restage, same public link
bash scripts/tailscale-funnel.sh status    # local + public HTTP, funnel config
bash scripts/tailscale-funnel.sh stop      # remove PEEK's :8443 funnel and stop the :8100 server
```

After an update the friend just refreshes the browser (hard refresh if it looks
cached). The URL never changes.

## Design

- **Static server**: `python3 -m http.server` on `127.0.0.1:8100`, documented by
  `PORT` (default `8100`).
- **Funnel port**: `8443`, not `443`. This Tailscale node's `:443` is the
  Learning Playground funnel
  (`https://learning-playground.tail200d32.ts.net/` → `http://127.0.0.1:8080`).
  PEEK gets its own HTTPS port on the same hostname so the two links coexist.
- **Guard**: `start` refuses `FUNNEL_PORT=443` unless `PEEK_ALLOW_443=1`, and
  `ensure_funnel` snapshots the `:443` handler before and after publishing and
  aborts if it changed.
- **Daemon reuse**: the script attaches to the existing userspace
  `tailscaled` from Learning Playground
  (`~/.local/share/learning-playground/tailscale/state/tailscaled.sock`), so no
  new login, no root, no second tailnet node. `PEEK_TS_BIN` / `PEEK_TS_SOCK`
  override this.
- **Staging**: only runtime files are published —
  `index.html`, `css/`, `js/`, plus `build.txt`. `docs/`, `tests/`, `scripts/`,
  `.git/` and `.env` are never in the served tree (verified 404 below).
- **build.txt**: records the staging time and the short commit, so a refresh can
  be confirmed from the outside.

## Evidence collected at `063bd3e` (origin/main at the time)

Transcripts are in this folder:

| File | What it proves |
| --- | --- |
| `refresh.txt` | `refresh` restages, keeps the funnel, `build.txt` over the public link shows `commit: 063bd3e` |
| `stop-start.txt` | `:443` guard refuses LP takeover; `stop` closes `:8100` + `:8443`; LP `:443` stays `200`; `start` brings PEEK back up |
| `public-surface.txt` | full `status` output, staged file list, HTTP codes for every asset, 404s for `.git`, `docs`, `tests`, `scripts` |
| `title-screen.jpeg` | public URL rendered in a browser: PEEK title, Normal/Yard selected |
| `duel-live.jpeg` | public URL after Enter: live duel running (timer 0:57, 100 HP both sides, arena + HUD) |

Key lines:

```
$ bash scripts/tailscale-funnel.sh status
Static server: running (pid 153340) on 127.0.0.1:8100
Local HTTP:  200
https://learning-playground.tail200d32.ts.net      (Funnel on) |-- / proxy http://127.0.0.1:8080
https://learning-playground.tail200d32.ts.net:8443 (Funnel on) |-- / proxy http://127.0.0.1:8100
Public URL:  https://learning-playground.tail200d32.ts.net:8443/
Public HTTP: 200

$ bash scripts/tailscale-funnel.sh start   # FUNNEL_PORT=443
error: refusing Funnel :443: Learning Playground owns it. ...
exit=1
```

## Browser check over the public link

- `document.title` → `PEEK · First to five`
- `<canvas>` present, `960x540`, `window.PEEK` is an object
- all nine script tags (`js/config.js` … `js/main.js`) loaded, **zero console
  errors**
- `Enter` starts a duel: countdown then live play at `0:57` with both fighters
  at 100 HP

## Refresh behaviour

`refresh` rebuilds `~/.local/share/peek/tailscale/share` from the repo and the
running static server picks it up immediately; the funnel mapping is reused, so
the public URL is byte-identical and only the content changes. Proven by
`build.txt` (`time: 2026-12-13T09:18:22Z`, `commit: 063bd3e`) fetched from
`https://…:8443/build.txt` after the refresh.

## Note on scope

- No `.js`, `.css` or `.html` changes: `node --test` output is unchanged.
- Learning Playground's `:443` funnel stayed `200` before, during and after the
  PEEK funnel was added, restarted and removed.
- The service is left running so the link above works right now.
