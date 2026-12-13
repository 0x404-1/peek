#!/usr/bin/env bash
# PEEK — stable public link via Tailscale Funnel.
#
#   bash scripts/tailscale-funnel.sh start    # stage app, serve :8100, publish :8443
#   bash scripts/tailscale-funnel.sh refresh  # restage after edits (same link)
#   bash scripts/tailscale-funnel.sh status
#   bash scripts/tailscale-funnel.sh stop
#
# The local static server listens on 127.0.0.1:8100. The public link uses
# Funnel port 8443 because this Tailscale node's :443 is already the Learning
# Playground funnel. This script never reads, writes or disables :443.
#
# It reuses the Learning Playground userspace tailscaled (same node, same
# tailnet), so no new login or friend-side install is needed. The friend just
# opens the public URL and refreshes the browser after `refresh`.
set -euo pipefail

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
PORT=${PORT:-8100}
FUNNEL_PORT=${FUNNEL_PORT:-8443}

DATA_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/peek/tailscale"
SHARE_DIR="$DATA_DIR/share"
SERVER_PIDFILE="$DATA_DIR/share-server.pid"
SERVER_LOG="$DATA_DIR/share-server.log"

LP_TS_DIR=${LP_TS_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/learning-playground/tailscale}
TS_BIN=${PEEK_TS_BIN:-}
TS_SOCK=${PEEK_TS_SOCK:-}

die() { printf 'error: %s\n' "$*" >&2; exit 1; }
note() { printf '%s\n' "$*"; }

# Learning Playground owns :443 on this node. Never take it over by accident.
if [ "$FUNNEL_PORT" = "443" ] && [ "${PEEK_ALLOW_443:-0}" != "1" ]; then
  die "refusing Funnel :443: Learning Playground owns it. Use FUNNEL_PORT=8443 (default) or 10000; override with PEEK_ALLOW_443=1 only if you mean to replace LP."
fi

if [ -z "$TS_BIN" ]; then
  if [ -x "$LP_TS_DIR/tailscale" ]; then
    TS_BIN="$LP_TS_DIR/tailscale"
  elif command -v tailscale >/dev/null 2>&1; then
    TS_BIN=$(command -v tailscale)
  fi
fi

if [ -z "$TS_SOCK" ] && [ -S "$LP_TS_DIR/state/tailscaled.sock" ]; then
  TS_SOCK="$LP_TS_DIR/state/tailscaled.sock"
fi

ts() {
  if [ -n "$TS_SOCK" ]; then
    "$TS_BIN" --socket="$TS_SOCK" "$@"
  else
    "$TS_BIN" "$@"
  fi
}

need_ts() {
  command -v jq >/dev/null 2>&1 || die "jq is required (sudo apt install jq)"
  [ -n "$TS_BIN" ] && [ -x "$TS_BIN" ] ||
    die "Tailscale binary not found; set PEEK_TS_BIN or run Learning Playground's scripts/install-tailscale.sh"
  ts status >/dev/null 2>&1 ||
    die "tailscaled is not reachable${TS_SOCK:+ at $TS_SOCK}; start the Learning Playground funnel daemon first"
}

funnel_json() { ts funnel status --json 2>/dev/null || echo '{}'; }
dns_name() { ts status --json | jq -r '.Self.DNSName // empty' | sed 's/\.$//'; }

funnel_ready() {
  local dns
  dns=$(dns_name)
  [ -n "$dns" ] || return 1
  funnel_json | jq -e --arg k "$dns:$FUNNEL_PORT" '.AllowFunnel[$k] == true' >/dev/null 2>&1
}

public_url() {
  local dns
  dns=$(dns_name)
  [ -n "$dns" ] || return 1
  if [ "$FUNNEL_PORT" = "443" ]; then
    printf 'https://%s/\n' "$dns"
  else
    printf 'https://%s:%s/\n' "$dns" "$FUNNEL_PORT"
  fi
}

build_share() {
  note "Staging the PEEK app in $SHARE_DIR ..."
  local tmp="$SHARE_DIR.tmp.$$"
  rm -rf "$tmp"
  mkdir -p "$tmp"
  local item
  for item in index.html css js assets audio img fonts manifest.webmanifest service-worker.js favicon.ico; do
    if [ -e "$ROOT/$item" ]; then
      cp -a "$ROOT/$item" "$tmp/"
    fi
  done
  if [ ! -f "$tmp/index.html" ]; then
    rm -rf "$tmp"
    die "index.html not found under $ROOT"
  fi
  {
    printf 'PEEK share build\n'
    printf 'time: %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
    if git -C "$ROOT" rev-parse --short HEAD >/dev/null 2>&1; then
      printf 'commit: %s\n' "$(git -C "$ROOT" rev-parse --short HEAD)"
    fi
  } >"$tmp/build.txt"
  rm -rf "$SHARE_DIR.prev"
  if [ -d "$SHARE_DIR" ]; then mv "$SHARE_DIR" "$SHARE_DIR.prev"; fi
  mv "$tmp" "$SHARE_DIR"
  rm -rf "$SHARE_DIR.prev"
  note "Staged index.html, css/ and js/ only (no .git, docs or tests)."
}

server_alive() {
  local pid
  pid=$(cat "$SERVER_PIDFILE" 2>/dev/null || true)
  [ -n "$pid" ] || return 1
  kill -0 "$pid" 2>/dev/null || return 1
  tr '\0' ' ' <"/proc/$pid/cmdline" 2>/dev/null | grep -q "http.server $PORT" || return 1
  return 0
}

port_owner() {
  ss -ltnp 2>/dev/null | grep -E "[:.]$PORT " | head -1 || true
}

port_in_use() {
  ss -ltn 2>/dev/null | awk '{print $4}' | grep -qE "[:.]$PORT$"
}

ensure_server() {
  command -v python3 >/dev/null 2>&1 || die "python3 is required"
  if server_alive; then
    note "Static server already running on 127.0.0.1:$PORT (pid $(cat "$SERVER_PIDFILE"))."
    return 0
  fi
  if port_in_use; then
    die "port $PORT is already in use by another process: $(port_owner). Stop it or set PORT=... "
  fi
  mkdir -p "$DATA_DIR"
  note "Serving $SHARE_DIR on http://127.0.0.1:$PORT ..."
  nohup python3 -m http.server "$PORT" --bind 127.0.0.1 --directory "$SHARE_DIR" >>"$SERVER_LOG" 2>&1 &
  echo $! >"$SERVER_PIDFILE"
  local i
  for i in $(seq 1 40); do
    sleep 0.25
    if curl -fsS -o /dev/null "http://127.0.0.1:$PORT/" 2>/dev/null; then
      note "Static server up (pid $(cat "$SERVER_PIDFILE"))."
      return 0
    fi
  done
  die "static server did not start; see $SERVER_LOG"
}

ensure_funnel() {
  need_ts
  local dns before443 after443
  dns=$(dns_name)
  [ -n "$dns" ] || die "could not read the Tailscale DNS name"
  before443=$(funnel_json | jq -c --arg k "$dns:443" '.Web[$k] // null')
  note "Publishing PEEK through Tailscale Funnel :$FUNNEL_PORT ..."
  ts funnel --bg --yes --https="$FUNNEL_PORT" "http://127.0.0.1:$PORT" >/dev/null
  after443=$(funnel_json | jq -c --arg k "$dns:443" '.Web[$k] // null')
  if [ "$before443" != "null" ] && [ "$before443" != "$after443" ]; then
    die "the :443 mapping changed (was $before443, now $after443); Learning Playground funnel was disturbed"
  fi
  funnel_ready || die "Funnel :$FUNNEL_PORT did not come up; run: bash scripts/tailscale-funnel.sh status"
  note "PEEK Funnel: $(public_url)"
}

start() {
  build_share
  ensure_server
  ensure_funnel
  echo
  note "Public link: $(public_url)"
  note "Local copy:  http://127.0.0.1:$PORT/"
  note "Friend: open the public link. After an update run: bash scripts/tailscale-funnel.sh refresh"
}

refresh() {
  build_share
  ensure_server
  if need_ts 2>/dev/null && funnel_ready; then
    note "Funnel :$FUNNEL_PORT still points at http://127.0.0.1:$PORT."
  else
    ensure_funnel
  fi
  echo
  note "Updated. Public link unchanged: $(public_url 2>/dev/null || echo 'not available')"
  note "Friend: refresh the browser (hard refresh if it looks cached)."
}

status() {
  note "Static dir:  $SHARE_DIR"
  if server_alive; then
    note "Static server: running (pid $(cat "$SERVER_PIDFILE")) on 127.0.0.1:$PORT"
  else
    note "Static server: not running"
  fi
  local local_code public_code
  local_code=$(curl -sS -o /dev/null -w '%{http_code}' --max-time 10 "http://127.0.0.1:$PORT/" 2>/dev/null || true)
  note "Local HTTP:  ${local_code:-unreachable}"
  if [ -n "$TS_BIN" ] && ts funnel status >/dev/null 2>&1; then
    ts funnel status || true
    if url=$(public_url 2>/dev/null); then
      public_code=$(curl -sS -o /dev/null -w '%{http_code}' --max-time 20 "$url" 2>/dev/null || true)
      note "Public URL:  $url"
      note "Public HTTP: ${public_code:-unreachable}"
    else
      note "Public URL:  not logged in"
    fi
  else
    note "Tailscale:   not reachable; local copy only"
  fi
}

stop() {
  if [ "$FUNNEL_PORT" = "443" ]; then
    die "refusing to disable :443; Learning Playground owns it"
  fi
  if [ -n "$TS_BIN" ] && ts funnel status >/dev/null 2>&1; then
    ts funnel --https="$FUNNEL_PORT" off || true
  fi
  if [ -f "$SERVER_PIDFILE" ]; then
    kill "$(cat "$SERVER_PIDFILE")" 2>/dev/null || true
    rm -f "$SERVER_PIDFILE"
  fi
  note "PEEK Funnel :$FUNNEL_PORT and the :$PORT static server stopped."
  note "Learning Playground :443 is untouched."
}

usage() {
  cat <<'USAGE'
usage: bash scripts/tailscale-funnel.sh [start|refresh|status|stop]

  start    stage the app, serve 127.0.0.1:8100, publish Funnel :8443
  refresh  restage after edits; public link stays the same
  status   local/public HTTP + Funnel config
  stop     remove PEEK Funnel :8443 and stop the :8100 server

Env: PORT (default 8100), FUNNEL_PORT (default 8443).
USAGE
}

case "${1:-start}" in
  start) start ;;
  refresh) refresh ;;
  status) status ;;
  stop) stop ;;
  help|-h|--help) usage ;;
  *) usage; die "unknown command: $1" ;;
esac
