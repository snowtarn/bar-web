#!/usr/bin/env bash
# Runs a native spring-headless as spectator on a start script from `bar-lobby spectate --run`,
# and measures it: the UDP traffic to and from the game server (packet sizes and times only),
# the engine's CPU and memory each second, and each frame's wall time (the sync logger widget).
# Leaves the game with `quitforce` at QUIT_FRAME or after QUIT_SECONDS of wall time, whichever
# comes first; is stopped after MAX_SECONDS if it has not left by then.
#
# Usage: spectate-native.sh SCRIPT     (OUT, ENGINE_DIR and CONTENT in the environment)
#   OUT          the session's folder (the lobby client's out-dir)
#   ENGINE_DIR   the engine release (spring-headless in it)
#   CONTENT      the shared content folder (pool, packages, maps, rapid)
#   QUIT_FRAME   the game frame to leave at (default 27000: 15 game minutes)
#   QUIT_SECONDS the wall seconds to leave after (default 1800)
#   MAX_SECONDS  stop the engine after this long (default QUIT_SECONDS + 120)
# Writes OUT/engine.log, OUT/infolog.txt and OUT/demos/ (scrubbed of the account's name, the
# e-mail and the script password; the engine's write directory is deleted afterwards), OUT/packets.tsv (time, direction, UDP payload bytes),
# OUT/proc.csv (time, RSS KiB, CPU ticks), OUT/stats.csv and OUT/timing.csv (the widget's).

set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../../.." && pwd)"
SCRIPT=$1
: "${OUT:?}" "${ENGINE_DIR:?}" "${CONTENT:?}"
QUIT_FRAME=${QUIT_FRAME:-27000}
QUIT_SECONDS=${QUIT_SECONDS:-1800}
MAX_SECONDS=${MAX_SECONDS:-$((QUIT_SECONDS + 120))}
WRITE_DIR=$OUT/write-dir

script_value() {
  sed -n "s/^[[:space:]]*$1=\(.*\);[[:space:]]*$/\1/p" "$SCRIPT" | head -n 1
}

prepare_write_dir() {
  mkdir -p "$WRITE_DIR/LuaUI/Widgets" "$WRITE_DIR/LuaUI/Config"
  local item
  for item in pool packages maps rapid; do
    ln -sfn "$CONTENT/$item" "$WRITE_DIR/$item"
  done
  cp "$REPO/engine/widgets/sync_logger.lua" "$HERE/../widgets/quit_after.lua" "$WRITE_DIR/LuaUI/Widgets/"
  printf 'return { seconds = %d }\n' "$QUIT_SECONDS" >"$WRITE_DIR/LuaUI/Config/quit_after.lua"
  printf 'return { statsInterval = 30, commands = { { frame = %d, cmd = "quitforce" } } }\n' \
    "$QUIT_FRAME" >"$WRITE_DIR/LuaUI/Config/replay_config.lua"
}

# Packet headers only (48 bytes: no payload beyond the first few bytes), never written whole.
start_capture() {
  sudo -n tcpdump -i any -nn -tt -s 48 -l "udp and host $1 and port $2" 2>/dev/null |
    awk -v host="$1." '/ IP / {
      for (i = 1; i < NF; i++) if ($i == "IP") src = $(i + 1)
      print $1 "\t" (index(src, host) == 1 ? "down" : "up") "\t" $NF
    }' >"$OUT/packets.tsv" &
  CAPTURE_PID=$!
}

sample_process() {
  local pid=$1 rss ticks
  echo "t,rss_kib,cpu_ticks" >"$OUT/proc.csv"
  while kill -0 "$pid" 2>/dev/null; do
    rss=$(awk '/^VmRSS/ { print $2 }' "/proc/$pid/status" 2>/dev/null || echo 0)
    ticks=$(awk '{ print $14 + $15 }' "/proc/$pid/stat" 2>/dev/null || echo 0)
    echo "$(date +%s.%N),$rss,$ticks" >>"$OUT/proc.csv"
    sleep 1
  done
}

scrub() {
  local name password
  name=$(script_value MyPlayerName)
  password=$(script_value MyPasswd)
  local file
  while IFS= read -r -d '' file; do
    SCRUB_FILE=$file SCRUB_A=$name SCRUB_B=$password python3 -I -c '
import os, re
f = os.environ["SCRUB_FILE"]
secrets = [os.environ.get(k, "") for k in ("SCRUB_A", "SCRUB_B", "BAR_LOBBY_USERNAME", "BAR_LOBBY_NAME", "BAR_LOBBY_PASSWORD")]
secrets += [re.sub(r"[^A-Za-z0-9]", "", s) for s in secrets]
data = open(f, "rb").read()
for s in sorted({s for s in secrets if len(s) >= 4}, key=len, reverse=True):
    data = data.replace(s.encode(), b"<redacted>")
open(f, "wb").write(data)'
  done < <(find "$OUT" -maxdepth 1 -type f \( -name '*.log' -o -name '*.txt' \) ! -name script.txt -print0)
}

main() {
  local host port engine_pid start
  host=$(script_value HostIP)
  port=$(script_value HostPort)
  prepare_write_dir
  start_capture "$host" "$port"
  start=$(date +%s.%N)
  echo "{\"t\":$start,\"kind\":\"engine-exec\"}" >>"$OUT/events.jsonl"
  nice -n 10 "$ENGINE_DIR/spring-headless" --isolation --write-dir "$WRITE_DIR" "$SCRIPT" \
    >"$OUT/engine.log" 2>&1 &
  engine_pid=$!
  sample_process "$engine_pid" &
  local sampler=$!
  local waited=0
  while kill -0 "$engine_pid" 2>/dev/null && ((waited < MAX_SECONDS)); do
    sleep 1
    waited=$((waited + 1))
  done
  if kill -0 "$engine_pid" 2>/dev/null; then
    echo "stopping the engine after ${MAX_SECONDS}s" >&2
    kill -TERM "$engine_pid"
  fi
  wait "$engine_pid" || echo "engine exit $?" >&2
  wait "$sampler" || true
  sudo -n pkill -f "tcpdump -i any -nn -tt -s 48 -l udp and host $host and port $port" || true
  wait "$CAPTURE_PID" 2>/dev/null || true
  cp "$WRITE_DIR/infolog.txt" "$OUT/infolog.txt" 2>/dev/null || true
  cp "$WRITE_DIR/LuaUI/Config/"{stats.csv,timing.csv} "$OUT/" 2>/dev/null || true
  mkdir -p "$OUT/demos"
  cp "$WRITE_DIR"/demos/*.sdfz "$OUT/demos/" 2>/dev/null || true
  # The write directory keeps unscrubbed copies (the infolog, BAR's settings with our name).
  rm -rf "$WRITE_DIR"
  scrub
}

main
