#!/usr/bin/env bash
# PEEK — public link on its own Tailscale node.
#
#   bash scripts/tailscale-funnel.sh login    # one time: approve the PEEK device
#   bash scripts/tailscale-funnel.sh start    # stage app, serve :8100, Funnel :443
#   bash scripts/tailscale-funnel.sh refresh  # restage after edits (same link)
#   bash scripts/tailscale-funnel.sh status
#   bash scripts/tailscale-funnel.sh stop
#
# PEEK runs a second, PEEK-only tailscaled in userspace mode (no root, no
# systemd) with its own state dir and socket under
# ~/.local/share/peek/tailscale/node. That node is named `peek`, so the public
# link is https://peek.<tailnet>.ts.net/ — it never uses the Learning
# Playground node's hostname or its :443/:8443 funnel.
#
# Learning Playground keeps its own daemon and funnel; this script only ever
# talks to the PEEK socket.
set -euo pipefail

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
PORT=${PORT:-8100}
FUNNEL_PORT=${FUNNEL_PORT:-443}
HOSTNAME_WANT=${HOSTNAME_WANT:-peek}

DATA_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/peek/tailscale"
NODE_DIR="$DATA_DIR/node"
SHARE_DIR="$DATA_DIR/share"
SERVER_PIDFILE="$DATA_DIR/share-server.pid"
SERVER_LOG="$DATA_DIR/share-server.log"

TS_STATE="$NODE_DIR/state/tailscaled.state"
TS_SOCK="$NODE_DIR/state/tailscaled.sock"
TS_LOG="$NODE_DIR/tailscaled.log"
TS_BIN=${PEEK_TS_BIN:-}
TS_WG_PORT=${PEEK_TS_WG_PORT:-41642}

# The Learning Playground daemon. Only used to borrow the binary; never dialled.
LP_TS_DIR=${LP_TS_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/learning-playground/tailscale}

die() { printf 'error: %s\n' "$*" >&2; exit 1; }
note() { printf '%s\n' "$*"; }

# --- binary discovery -------------------------------------------------------

find_bin() {
  if [ -n "$TS_BIN" ] && [ -x "$TS_BIN" ]; then return 0; fi
  if [ -x "$LP_TS_DIR/tailscale" ]; then TS_BIN="$LP_TS_DIR/tailscale"; return 0; fi
  if command -v tailscale >/dev/null 2>&1; then TS_BIN=$(command -v tailscale); return 0; fi
  return 1
}

find_daemon() {
  local c
  for c in "$TS_BIN" "${TS_BIN%tailscale}tailscaled"; do
    if [ -x "$c" ]; then printf '%s\n' "$c"; return 0; fi
  done
  if command -v tailscaled >/dev/null 2>&1; then command -v tailscaled; return 0; fi
  return 1
}

ts() { "$TS_BIN" --socket="$TS_SOCK" "$@"; }

# --- guards -----------------------------------------------------------------

# Refuse to operate on another product's node (Learning Playground's socket or
# hostname). PEEK must stand on its own URL.
guard_foreign_node() {
  case "$TS_SOCK" in
    */learning-playground/*)
      [ "${PEEK_ALLOW_SHARED_NODE:-0}" = "1" ] ||
        die "refusing to drive the Learning Playground daemon ($TS_SOCK). PEEK uses its own node: $TS_SOCK"
      ;;
  esac
  local dns=${1:-}
  case "$dns" in
    learning-playground.*)
      die "this node is the Learning Playground node ($dns); PEEK needs its own node named '$HOSTNAME_WANT' (run: bash scripts/tailscale-funnel.sh login)"
      ;;
  esac
}

# --- daemon + node ----------------------------------------------------------

# Alive means the socket answers with JSON, whether the node is logged in or not.
# (Do not pipe `ts status` into `grep -q`: pipefail + SIGPIPE makes that fail.)
daemon_alive() {
  [ -S "$TS_SOCK" ] || return 1
  local out
  out=$(ts status --json 2>/dev/null || true)
  [ -n "$out" ] || return 1
  printf '%s' "$out" | jq -e . >/dev/null 2>&1
}

start_daemon() {
  find_bin || die "Tailscale binary not found; set PEEK_TS_BIN=/path/to/tailscale"
  local daemon
  daemon=$(find_daemon) || die "tailscaled not found next to $TS_BIN; set PEEK_TS_BIN to a full install"
  command -v jq >/dev/null 2>&1 || die "jq is required (sudo apt install jq)"
  if daemon_alive; then return 0; fi
  mkdir -p "$NODE_DIR/state"
  note "Starting the PEEK-only tailscaled (userspace, no root) ..."
  nohup "$daemon" --tun=userspace-networking \
    --statedir="$NODE_DIR/state" --state="$TS_STATE" \
    --socket="$TS_SOCK" --port="$TS_WG_PORT" \
    >>"$TS_LOG" 2>&1 &
  echo $! >"$NODE_DIR/tailscaled.pid"
  local i
  for i in $(seq 1 60); do
    [ -S "$TS_SOCK" ] && return 0
    sleep 0.25
  done
  die "tailscaled did not create $TS_SOCK; see $TS_LOG"
}

node_state() { ts status --json 2>/dev/null | jq -r '.BackendState // "?"' 2>/dev/null || echo "?"; }
node_dns() { ts status --json 2>/dev/null | jq -r '.Self.DNSName // empty' 2>/dev/null | sed 's/\.$//'; }

need_node() {
  start_daemon
  local st
  st=$(node_state)
  case "$st" in
    Running) ;;
    NeedsLogin|LoggedOut|Stopped|NoState|"")
      die "the PEEK device is not logged in (state: $st). Run: bash scripts/tailscale-funnel.sh login"
      ;;
    *) die "PEEK tailscaled is in state '$st'; see $TS_LOG" ;;
  esac
  guard_foreign_node "$(node_dns)"
}

login() {
  start_daemon
  local st
  st=$(node_state)
  if [ "$st" = "Running" ] && [ "$(node_dns)" != "" ]; then
    note "Already logged in as $(node_dns) (state: Running)."
    return 0
  fi
  guard_foreign_node
  note "Requesting a login link for device '$HOSTNAME_WANT' ..."
  note "Open the printed URL and approve; this command returns when the device is up."
  ts up --hostname="$HOSTNAME_WANT" --timeout=0
  guard_foreign_node "$(node_dns)"
  note "Logged in as $(node_dns)"
}

funnel_json() { ts funnel status --json 2>/dev/null || echo '{}'; }

public_url() {
  local dns
  dns=$(node_dns)
  [ -n "$dns" ] || return 1
  if [ "$FUNNEL_PORT" = "443" ]; then
    printf 'https://%s/\n' "$dns"
  else
    printf 'https://%s:%s/\n' "$dns" "$FUNNEL_PORT"
  fi
}

# --- static app -------------------------------------------------------------

build_share() {
  note "Staging the PEEK app in $SHARE_DIR ..."
  local tmp="$SHARE_DIR.tmp.$$" item
  rm -rf "$tmp"
  mkdir -p "$tmp"
  for item in index.html css js assets audio img fonts manifest.webmanifest service-worker.js favicon.ico; do
    [ -e "$ROOT/$item" ] && cp -a "$ROOT/$item" "$tmp/"
  done
  [ -f "$tmp/index.html" ] || { rm -rf "$tmp"; die "index.html not found under $ROOT"; }
  {
    printf 'PEEK share build\n'
    printf 'time: %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
    if git -C "$ROOT" rev-parse --short HEAD >/dev/null 2>&1; then
      printf 'commit: %s\n' "$(git -C "$ROOT" rev-parse --short HEAD)"
    fi
  } >"$tmp/build.txt"
  rm -rf "$SHARE_DIR.prev"
  [ -d "$SHARE_DIR" ] && mv "$SHARE_DIR" "$SHARE_DIR.prev"
  mv "$tmp" "$SHARE_DIR"
  rm -rf "$SHARE_DIR.prev"
  note "Staged index.html, css/ and js/ only (no .git, docs or tests)."
}

server_alive() {
  local pid cmdline
  pid=$(cat "$SERVER_PIDFILE" 2>/dev/null || true)
  [ -n "$pid" ] || return 1
  kill -0 "$pid" 2>/dev/null || return 1
  cmdline=$(tr '\0' ' ' <"/proc/$pid/cmdline" 2>/dev/null || true)
  case "$cmdline" in *"http.server $PORT"*) return 0 ;; esac
  return 1
}

port_owner() { ss -ltnp 2>/dev/null | grep -E "[:.]$PORT " | head -1 || true; }
port_in_use() {
  local addrs
  addrs=$(ss -ltn 2>/dev/null | awk 'NR>1{print $4}' || true)
  case $'\n'"$addrs"$'\n' in *":$PORT"$'\n'*|*".$PORT"$'\n'*) return 0 ;; esac
  return 1
}

ensure_server() {
  command -v python3 >/dev/null 2>&1 || die "python3 is required"
  if server_alive; then
    note "Static server already running on 127.0.0.1:$PORT (pid $(cat "$SERVER_PIDFILE"))."
    return 0
  fi
  if port_in_use; then
    die "port $PORT is already in use by another process: $(port_owner). Stop it or set PORT=..."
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

# --- funnel -----------------------------------------------------------------

funnel_ready() {
  local dns
  dns=$(node_dns)
  [ -n "$dns" ] || return 1
  funnel_json | jq -e --arg k "$dns:$FUNNEL_PORT" '.AllowFunnel[$k] == true' >/dev/null 2>&1
}

ensure_funnel() {
  need_node
  local dns
  dns=$(node_dns)
  note "Publishing PEEK through Funnel :$FUNNEL_PORT on $dns ..."
  local out
  out=$(ts funnel --bg --yes --https="$FUNNEL_PORT" "http://127.0.0.1:$PORT" 2>&1) || {
    printf '%s\n' "$out" >&2
    die "funnel failed; if it asks to enable Funnel for the tailnet, open the link it printed and re-run start"
  }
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
  if need_node && funnel_ready; then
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
  local code
  code=$(curl -sS -o /dev/null -w '%{http_code}' --max-time 10 "http://127.0.0.1:$PORT/" 2>/dev/null || true)
  note "Local HTTP:  ${code:-unreachable}"
  find_bin || { note "Tailscale:   binary not found; local copy only"; return 0; }
  if ! daemon_alive; then
    note "Tailscale:   PEEK daemon not running"
    return 0
  fi
  local st dns
  st=$(node_state)
  dns=$(node_dns)
  note "PEEK node:   ${dns:-<none>} (state: $st)"
  if [ "$st" = "Running" ]; then
    ts funnel status || true
    if url=$(public_url); then
      local pub
      pub=$(curl -sS -o /dev/null -w '%{http_code}' --max-time 20 "$url" 2>/dev/null || true)
      note "Public URL:  $url"
      note "Public HTTP: ${pub:-unreachable}"
    fi
  else
    note "Run 'bash scripts/tailscale-funnel.sh login' to approve this device."
  fi
}

stop() {
  if daemon_alive && [ "$(node_state)" = "Running" ]; then
    ts funnel --https="$FUNNEL_PORT" off || true
  fi
  if [ -f "$SERVER_PIDFILE" ]; then
    kill "$(cat "$SERVER_PIDFILE")" 2>/dev/null || true
    rm -f "$SERVER_PIDFILE"
  fi
  note "PEEK Funnel :$FUNNEL_PORT and the :$PORT static server stopped."
  note "The PEEK tailscaled keeps running (harmless, no public route). Learning Playground is untouched."
}

usage() {
  cat <<'USAGE'
usage: bash scripts/tailscale-funnel.sh [start|refresh|status|stop|login]

  start    stage the app, serve 127.0.0.1:8100, publish Funnel :443 on the PEEK node
  refresh  restage after edits; public link stays the same
  status   local/public HTTP, PEEK node state, funnel config
  stop     turn off PEEK Funnel and stop the :8100 server (node stays logged in)
  login    approve the PEEK device (prints a login.tailscale.com link once)

Env: PORT (default 8100), FUNNEL_PORT (default 443), HOSTNAME_WANT (default peek).
USAGE
}

case "${1:-start}" in
  login) login ;;
  start) start ;;
  refresh) refresh ;;
  status) status ;;
  stop) stop ;;
  help|-h|--help) usage ;;
  *) usage; die "unknown command: $1" ;;
esac
