# PEEK-138 follow-up — PEEK gets its own Tailscale node and URL

**Result: PASS.** PEEK is served from a dedicated node named `peek`, so the public
link no longer carries the Learning Playground hostname and no longer shares its
Funnel ports.

```
https://peek.tail200d32.ts.net/
```

The Learning Playground link (`https://learning-playground.tail200d32.ts.net/`)
is back to exactly its original state: one Funnel handler, `:443` →
`http://127.0.0.1:8080`. PEEK's temporary `:8443` mapping on that node was
removed (see `old-link-removed.txt`).

## What changed in the script

`scripts/tailscale-funnel.sh` now owns a PEEK-only daemon instead of borrowing
the Learning Playground one:

| | before (PEEK-138 first cut) | now |
| --- | --- | --- |
| daemon | Learning Playground `tailscaled` socket | own `tailscaled` under `~/.local/share/peek/tailscale/node` |
| node | `learning-playground` | `peek` |
| port | `8443` to dodge LP's `:443` | `443` |
| URL | `https://learning-playground.tail200d32.ts.net:8443/` | `https://peek.tail200d32.ts.net/` |
| guards | refused `FUNNEL_PORT=443` on the LP node | refuses the LP socket and the LP hostname outright |

Commands are unchanged, plus `login`:

```bash
bash scripts/tailscale-funnel.sh login    # one time: approve the peek device
bash scripts/tailscale-funnel.sh start    # stage app, serve :8100, Funnel :443
bash scripts/tailscale-funnel.sh refresh  # after edits; same URL
bash scripts/tailscale-funnel.sh status
bash scripts/tailscale-funnel.sh stop
```

`start` is idempotent, starts the PEEK daemon if it is down, and gives a clear
"run login" error when the node is not authenticated. `stop` turns off the Funnel
and the static server but leaves the node logged in, so the next `start` needs no
approval.

## Node

```
100.125.170.97  peek                 jhonmills39@  linux  -
100.71.207.117  learning-playground  jhonmills39@  linux  -
```

The second daemon runs in userspace mode (no root, no systemd, no TUN device)
with its own state dir, socket and WireGuard port, so the two nodes coexist on
one machine without interfering.

## Evidence

| File | What it proves |
| --- | --- |
| `start.txt` | `start` stages the app and publishes `https://peek.tail200d32.ts.net/` |
| `public-surface.txt` | node state, staged tree, all assets `200`, `.git`/`docs`/`tests`/`scripts` `404`, both funnels side by side |
| `refresh.txt` | refresh restages, URL unchanged, public `build.txt` timestamp moves |
| `stop-start.txt` | stop takes the public link down (`502` from the Funnel edge), LP stays `200`, start brings it back |
| `old-link-removed.txt` | LP node before/after: PEEK's `:8443` handler gone, LP's `:443` untouched |
| `title-screen.jpeg` | `https://peek.tail200d32.ts.net/` in a browser: PEEK title screen |
| `duel-live.jpeg` | same URL after Enter: live duel, HUD, arena |

Browser check on the public URL: title `PEEK · First to five`, canvas `960x540`,
nine scripts loaded, `window.PEEK` present, **zero console errors**, `Enter`
starts a playable duel.

## Notes

- Reboot: the PEEK daemon and Funnel do not come back by themselves; run `start`
  once after a boot. The node stays authorised, so no new login link is needed.
- The app itself is unchanged; `node --test` still reports 130 pass, 0 fail.
