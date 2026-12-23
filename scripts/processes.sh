#!/usr/bin/env bash
# Commands that end with everything they started. Sourced by the checks; run as a script, it
# starts the session that in_own_session asks for.
#
#   enter_own_session "$@"          near a script's start: the script runs from there in a
#                                   session of its own, which ends, with every process left in
#                                   it, when the script ends or is stopped in any way (killed
#                                   outright too)
#   while_it_speaks SECONDS CMD...  runs the command (a function too), its output passed on as it
#                                   comes; one that says nothing for SECONDS is ended with what it
#                                   started, and fails with 124

# How long processes have to end by themselves.
END_GRACE=${END_GRACE:-10}

# Starts the script anew in the session, where the same call only returns.
enter_own_session() {
  local status=0
  if [[ ${OWN_SESSION:-} == "$$" ]]; then
    unset OWN_SESSION
    return
  fi
  in_own_session "$0" "$@" || status=$?
  exit "$status"
}

in_own_session() {
  setsid "${BASH_SOURCE[0]}" "$$" "$@" &
  wait "$!"
}

# The command becomes the session's leader. The keeper beside it ends the session once the
# owner or the leader is gone: it asks nothing of the owner, which may be killed outright.
session() {
  local owner=$1
  shift
  keep_session "$owner" "$$" </dev/null >/dev/null 2>&1 &
  export OWN_SESSION=$$
  exec "$@"
}

keep_session() {
  local owner=$1 leader=$2
  while kill -0 "$owner" && kill -0 "$leader"; do sleep 0.5; done
  end_processes session_others "$leader" "$BASHPID"
}

session_others() {
  pgrep --session "$1" | grep -vx -e "$2" || true
}

# end_processes LIST ARGS...: ends the processes LIST prints: asked first, then killed.
end_processes() {
  local end=$((SECONDS + END_GRACE)) pids
  mapfile -t pids < <("$@")
  signal TERM "${pids[@]}"
  while mapfile -t pids < <("$@") && any_alive "${pids[@]}" && ((SECONDS < end)); do sleep 0.2; done
  signal KILL "${pids[@]}"
}

signal() {
  local name=$1
  shift
  (($# == 0)) || kill "-$name" "$@" 2>/dev/null || true
}

any_alive() {
  local pid
  for pid in "$@"; do ! kill -0 "$pid" 2>/dev/null || return 0; done
  return 1
}

# The process and all it started, parents first.
process_tree() {
  local pid
  echo "$1"
  for pid in $(pgrep --parent "$1"); do process_tree "$pid"; done
}

while_it_speaks() {
  local limit=$1 out pid part='' line='' last='' spoke=$SECONDS status
  shift
  exec {out}< <("$@" 2>&1)
  pid=$!
  while true; do
    status=0
    IFS= read -r -t 1 -u "$out" part || status=$?
    line+=$part
    if ((status == 0)); then
      printf '%s\n' "$line"
      last=$line line='' spoke=$SECONDS
    elif ((status <= 128)); then
      break # the end of the output
    elif ! kill -0 "$pid" 2>/dev/null; then
      break # it ended, and something it left holds the output
    elif ((SECONDS - spoke >= limit)); then
      echo "error: nothing said for $limit s, so it was ended; the last line was: ${line:-$last}"
      end_tree "$pid"
      exec {out}<&-
      return 124
    fi
  done
  printf '%s' "$line"
  exec {out}<&-
  wait "$pid"
}

# The tree is listed once: a child whose parent ended first is no longer found under it.
end_tree() {
  local pids
  mapfile -t pids < <(process_tree "$1")
  end_processes printf '%s\n' "${pids[@]}"
}

if [[ ${BASH_SOURCE[0]} == "$0" ]]; then
  session "$@"
fi
