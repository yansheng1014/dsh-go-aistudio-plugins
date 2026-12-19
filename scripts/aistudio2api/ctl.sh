#!/usr/bin/env bash
set -euo pipefail

DSH_HOME="${DSH_HOME:-$HOME/.dsh}"
DIR="$DSH_HOME/aistudio2api"
BIN="$DIR/aistudio2api"
PID_FILE="$DIR/runtime/aistudio2api.pid"
LOG_FILE="$DIR/runtime/stdout.log"
PIN_FILE="$DIR/pinned-node.txt"
META_FILE="$DSH_HOME/agy-mihomo/meta.json"
API_PORT="${AISTUDIO2API_PORT:-2048}"
MIHOMO_PORT="${AGY_MIHOMO_PORT:-17891}"

mkdir -p "$DIR/runtime" "$DIR/auth"

is_running() {
  if [ -f "$PID_FILE" ]; then
    local pid
    pid=$(cat "$PID_FILE" 2>/dev/null || true)
    if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then
      return 0
    fi
  fi
  return 1
}

get_pid() {
  if is_running; then
    cat "$PID_FILE"
  fi
}

apply_pinned_node() {
  if [ ! -f "$PIN_FILE" ] || [ ! -f "$META_FILE" ]; then
    return 0
  fi
  local node
  node=$(tr -d '\r\n' < "$PIN_FILE" 2>/dev/null || true)
  if [ -z "$node" ]; then
    return 0
  fi
  python3 - "$META_FILE" "$node" <<'PY' 2>/dev/null || true
import json, sys, urllib.parse, urllib.request
meta = json.load(open(sys.argv[1]))
node = sys.argv[2]
url = meta['controller'].rstrip('/') + '/proxies/' + urllib.parse.quote('AGY代理', safe='')
req = urllib.request.Request(
    url,
    data=json.dumps({'name': node}).encode('utf-8'),
    headers={
        'Authorization': 'Bearer ' + meta['secret'],
        'Content-Type': 'application/json',
    },
    method='PUT',
)
urllib.request.urlopen(req, timeout=3).read()
PY
}

cmd_start() {
  apply_pinned_node
  if is_running; then
    echo "running:$(get_pid)"
    return 0
  fi
  if [ ! -x "$BIN" ]; then
    echo "error:binary_missing" >&2
    return 1
  fi
  cd "$DIR"
  nohup "$BIN" >> "$LOG_FILE" 2>&1 </dev/null &
  local pid=$!
  echo "$pid" > "$PID_FILE"
  sleep 1
  if kill -0 "$pid" 2>/dev/null; then
    echo "started:$pid"
    return 0
  else
    rm -f "$PID_FILE"
    echo "error:failed_to_start" >&2
    return 1
  fi
}

cmd_stop() {
  if ! is_running; then
    rm -f "$PID_FILE"
    echo "stopped"
    return 0
  fi
  local pid
  pid=$(get_pid)
  kill -TERM "$pid" 2>/dev/null || true
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    if ! kill -0 "$pid" 2>/dev/null; then
      break
    fi
    sleep 0.3
  done
  if kill -0 "$pid" 2>/dev/null; then
    kill -KILL "$pid" 2>/dev/null || true
  fi
  rm -f "$PID_FILE"
  echo "stopped"
}

cmd_status() {
  local running="false"
  local pid=""
  local rss_mb="0"
  if is_running; then
    running="true"
    pid=$(get_pid)
    local rss_kb
    rss_kb=$(awk '/VmRSS:/ {print $2}' "/proc/$pid/status" 2>/dev/null || echo 0)
    rss_mb=$(awk -v kb="${rss_kb:-0}" 'BEGIN {printf "%.1f", kb/1024}')
  fi
  local proxy_up="false"
  if (echo >/dev/tcp/127.0.0.1/"$MIHOMO_PORT") 2>/dev/null; then
    proxy_up="true"
  fi
  local api_up="false"
  if (echo >/dev/tcp/127.0.0.1/"$API_PORT") 2>/dev/null; then
    api_up="true"
  fi
  printf '{"running":%s,"pid":"%s","rssMb":"%s","proxyUp":%s,"apiUp":%s,"url":"http://127.0.0.1:%s"}\n' \
    "$running" "$pid" "$rss_mb" "$proxy_up" "$api_up" "$API_PORT"
}

case "${1:-status}" in
  start) cmd_start ;;
  stop) cmd_stop ;;
  restart) cmd_stop; cmd_start ;;
  status) cmd_status ;;
  *) echo "Usage: $0 {start|stop|restart|status}" >&2; exit 2 ;;
esac
