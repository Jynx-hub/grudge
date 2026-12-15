#!/bin/bash
# Grudge as an always-on local server on this Mac: a LaunchAgent keeps uvicorn
# up on http://localhost:8000, running a live checkout of main on its own store.
#
#   scripts/serve.sh install | uninstall | status | logs | check | refresh
#
# No key is read, written or printed here: the app loads ../.env itself.
set -euo pipefail

LABEL=dev.grudge.server
PORT=8000
URL=http://localhost:$PORT
REPO=$(cd "$(dirname "$0")/.." && pwd -P)
BASE=$(dirname "$REPO")                  # holds the shared .venv and .env
PYTHON=$BASE/.venv/bin/python
LIVE=$BASE/grudge-live                   # the checkout the service runs: main, detached
STORE=$LIVE/.cognee_store                # the service's own store
SEED=$BASE/grudge-merge/.cognee_store    # copied into an empty STORE
LOGS=$HOME/Library/Logs/grudge
PLIST=$HOME/Library/LaunchAgents/$LABEL.plist
TEMPLATE=$REPO/scripts/$LABEL.plist.template
DOMAIN=gui/$(id -u)

die() { echo "serve: $*" >&2; exit 1; }

loaded() { launchctl print "$DOMAIN/$LABEL" >/dev/null 2>&1; }

# One field of launchd's own report on the service: state, pid, runs, "last exit code".
field() { launchctl print "$DOMAIN/$LABEL" 2>/dev/null | sed -n "s/^[[:space:]]*$1 = //p" | head -1; }

listeners() { lsof -nP -iTCP:$PORT -sTCP:LISTEN -t 2>/dev/null | sort -u || true; }  # lsof fails on "none"

ensure_live() {
    if [ ! -e "$LIVE" ]; then
        git -C "$REPO" rev-parse --verify --quiet main >/dev/null || die "there is no local main branch"
        echo "serve: creating the live checkout $LIVE (main, detached)"
        git -C "$REPO" worktree add --quiet --detach "$LIVE" main
    fi
    [ -f "$LIVE/server.py" ] && git -C "$LIVE" rev-parse --git-dir >/dev/null 2>&1 \
        || die "$LIVE is not a Grudge checkout"
}

stop_service() {
    loaded || return 0
    launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
    for _ in $(seq 1 90); do  # the plist gives the server 60 s to finish storing an event
        loaded || return 0
        sleep 1
    done
    die "$LABEL did not stop"
}

# Stop a server someone left on the port by hand, but only a uvicorn serving this app.
stop_stale() {
    local pid command cwd
    for pid in $(listeners); do
        command=$(ps -o command= -p "$pid" 2>/dev/null || true)
        cwd=$(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p')
        case $command in
            *uvicorn*server:app*) ;;
            *) die "port $PORT is held by pid $pid, which is not Grudge ($command); it is left running" ;;
        esac
        [ -f "$cwd/server.py" ] && [ -f "$cwd/grudge/memory.py" ] \
            || die "port $PORT is held by a uvicorn outside Grudge (pid $pid in $cwd); it is left running"
        echo "serve: stopping the Grudge server left on port $PORT (pid $pid in $cwd)"
        kill "$pid"
        for _ in $(seq 1 60); do
            kill -0 "$pid" 2>/dev/null || continue 2
            sleep 1
        done
        die "pid $pid is still storing an event; try again once it has exited"
    done
}

# Runs with the service stopped: the store is single-writer.
ensure_store() {
    if [ -z "$(ls -A "$STORE" 2>/dev/null)" ]; then
        "$PYTHON" "$REPO/scripts/serve_seed.py" "$SEED" "$STORE" || true
    fi
    # On a store with no town in it the server loads one at every start until
    # it is there (~65 s of metered calls), so that needs a yes first.
    local town=0
    (cd "$LIVE" && GRUDGE_STORE=$STORE "$PYTHON" -c \
        'from grudge import memory; raise SystemExit(0 if memory.is_loaded() else 3)') || town=$?
    case $town in
        0) ;;
        3) [ "${GRUDGE_ALLOW_LOAD:-0}" = 1 ] || die "$STORE holds no loaded town, so the server \
would load one when it starts (~65 s, metered). To allow that: GRUDGE_ALLOW_LOAD=1 make serve-install" ;;
        *) die "could not read the store $STORE" ;;
    esac
}

install() {
    [ -x "$PYTHON" ] || die "there is no virtualenv python at $PYTHON"
    ensure_live
    stop_service
    stop_stale
    ensure_store
    mkdir -p "$LOGS" "$(dirname "$PLIST")"
    sed -e "s|__PYTHON__|$PYTHON|g" -e "s|__LIVE__|$LIVE|g" \
        -e "s|__STORE__|$STORE|g" -e "s|__LOGS__|$LOGS|g" "$TEMPLATE" >"$PLIST"
    plutil -lint -s "$PLIST" || die "the rendered plist $PLIST is not valid"
    launchctl enable "$DOMAIN/$LABEL"
    launchctl bootstrap "$DOMAIN" "$PLIST"
    echo "serve: installed $PLIST"
    check
}

uninstall() {
    stop_service
    rm -f "$PLIST"
    echo "serve: $LABEL is unloaded and its plist removed."
    echo "serve: left in place: the live checkout $LIVE (with its store) and the logs in $LOGS"
}

status() {
    if loaded; then
        local pid code
        pid=$(field pid) code=$(field 'last exit code')
        echo "service   $LABEL: $(field state)${pid:+, pid $pid}, started $(field runs) time(s)${code:+, last exit code $code}"
    else
        echo "service   $LABEL: not loaded (make serve-install)"
    fi
    echo "plist     $PLIST$([ -f "$PLIST" ] || echo ' (missing)')"
    local pids
    pids=$(listeners | tr '\n' ' ')
    echo "url       $URL: $([ -n "$pids" ] && echo "listening, pid ${pids% }" || echo 'nothing is listening')"
    if [ -d "$LIVE" ]; then
        echo "checkout  $LIVE at $(git -C "$LIVE" log -1 --format='%h %s')"
        if [ "$(git -C "$LIVE" rev-parse HEAD)" = "$(git -C "$LIVE" rev-parse main)" ]; then
            echo "          up to date with main"
        else
            echo "          main is at $(git -C "$LIVE" rev-parse --short main): make serve-refresh"
        fi
    else
        echo "checkout  $LIVE (missing)"
    fi
    echo "store     $STORE$([ -d "$STORE" ] && du -sh "$STORE" | awk '{print " (" $1 ")"}' || echo ' (missing)')"
    echo "logs      $LOGS/server.log"
}

logs() {
    [ -f "$LOGS/server.log" ] || die "no log yet at $LOGS/server.log"
    if [ "${FOLLOW:-0}" = 1 ]; then
        exec tail -n 40 -F "$LOGS/server.log"
    fi
    tail -n 40 "$LOGS/server.log"
}

# The service is loaded, it is the one on the port, and /api/state lists the cast.
check() {
    loaded || die "$LABEL is not loaded: make serve-install"
    local limit=${WAIT:-90} body names pid
    for _ in $(seq 1 "$limit"); do
        if body=$(curl -fsS --max-time 5 "$URL/api/state" 2>/dev/null); then
            pid=$(field pid)
            [ -n "$pid" ] && listeners | grep -qx "$pid" \
                || die "$URL answers, but from another process than $LABEL: make serve-status"
            names=$(printf %s "$body" | "$PYTHON" -c \
                'import json, sys; print(", ".join(c["name"] for c in json.load(sys.stdin)["characters"]))') \
                || die "$URL/api/state did not answer with the town's state"
            [ -n "$names" ] || die "$URL/api/state lists no characters"
            echo "serve: ok. $URL/api/state answers (pid $pid) with $names"
            return 0
        fi
        sleep 1
    done
    die "$URL/api/state did not answer within $limit s: make serve-logs"
}

# Move the live checkout to the local main and restart the service on it.
refresh() {
    [ -d "$LIVE" ] || die "there is no live checkout at $LIVE: make serve-install"
    local changes before
    changes=$(git -C "$LIVE" status --porcelain)
    [ -z "$changes" ] || die "$LIVE has uncommitted changes, which a refresh would overwrite:
$changes
Commit or discard them, then refresh again."
    git -C "$LIVE" merge-base --is-ancestor HEAD main \
        || die "$LIVE holds commits that main does not; merge them into main first"
    # A restart gives the server 60 s to finish storing an event. One cut off
    # while the graph is building leaves the town to be built again (metered)
    # at the next start, so the restart waits for a quiet moment.
    if [ "${FORCE:-0}" != 1 ] && curl -fsS --max-time 5 "$URL/api/state" 2>/dev/null \
        | grep -qE '"status": ?"(pending|cognifying)"'; then
        die "an event is still on its way into the graph; try again in a moment (FORCE=1 restarts anyway)"
    fi
    before=$(git -C "$LIVE" rev-parse --short HEAD)
    git -C "$LIVE" checkout --quiet --detach main
    echo "serve: live checkout $before -> $(git -C "$LIVE" log -1 --format='%h %s')"
    loaded || die "the checkout is refreshed, but $LABEL is not loaded: make serve-install"
    launchctl kickstart -k "$DOMAIN/$LABEL"
    check
}

case ${1:-} in
    install | uninstall | status | logs | check | refresh) "$1" ;;
    *) die "usage: scripts/serve.sh install | uninstall | status | logs | check | refresh" ;;
esac
