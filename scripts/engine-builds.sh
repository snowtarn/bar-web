# shellcheck shell=bash
# The check's engine builds: each engine version whose key (scripts/engine-key.sh) has no
# passed build is built as its site packages are (scripts/build-site-engine.sh), BARb's too
# where the version has a series. Sourced by check.sh, after lib.sh, stamps.sh and
# processes.sh; adds to its FAILED and TIMES.

# Kept between checks: the logs, and the work folder of a build that failed.
engine_build_dir() {
  echo "$(bar_web_root)/cache/check-engine"
}

engine_builds() {
  local version
  if [[ ${CHECK_ENGINE_BUILD:-1} == 0 ]]; then
    log "engine builds left out (CHECK_ENGINE_BUILD=0)"
    TIMES+=("$(printf '%5s   %s' - "engine builds (NOT CHECKED: CHECK_ENGINE_BUILD=0)")")
    return
  fi
  for version in $("$REPO/scripts/engine-versions.sh"); do
    engine_build_step "$version"
  done
}

engine_build_step() {
  local version=$1 name="engine build $1" key note reason
  if ! key=$(ENGINE_VERSION=$version "$REPO/scripts/engine-key.sh"); then
    FAILED+=("$name (no engine key)")
  elif note=$(stamp_passed "$name" "$key"); then
    # Stamps are dropped by age: one that is still asked for stays.
    touch "$(stamp_file "$name" "$key")"
    log "$name: left out, key $key was built before ($note)"
  elif reason=$(engine_build_impossible "$version"); then
    log "$name: left out, $reason"
    TIMES+=("$(printf '%5s   %s' - "$name (NOT CHECKED: $reason)")")
  else
    engine_build_new "$version" "$key"
  fi
}

# Prints why this machine cannot build the version; fails when it can.
engine_build_impossible() {
  local clone commit
  clone=$(recoil_dir)
  commit=$(ENGINE_VERSION=$1 upstream_field commit)
  if ! git -C "$clone" cat-file -e "$commit" 2>/dev/null; then
    echo "no engine clone with its upstream tag at $clone"
  elif [[ ! -f $(bar_web_root)/cache/emsdk/${EMSDK_VERSION:-7.0.1}/emsdk_env.sh ]]; then
    echo "no emsdk (scripts/install-emsdk.sh)"
  else
    return 1
  fi
}

engine_build_new() {
  local version=$1 key=$2 start=$SECONDS output
  output=$(engine_build_dir)/logs/$key.log
  mkdir -p "$(dirname "$output")"
  log "engine build $version: building key $key, log $output"
  if ! with_heavy_lock engine_build_locked "$version" "$key" "$output"; then
    FAILED+=("engine build $version (log: $output)")
  fi
  TIMES+=("$(printf '%5ds  %s' $((SECONDS - start)) "engine build $version")")
}

# The lock is taken outside watched: waiting for it is not silence.
engine_build_locked() {
  local version=$1 key=$2 output=$3
  # Another check may have built it while this one waited.
  ! stamp_passed "engine build $version" "$key" >/dev/null || return 0
  (cd "$REPO" && watched engine_build_logged "$version" "$output") || return 1
  stamp_record "engine build $version" "$key" "$REPO"
  # Gigabytes; the compiler cache keeps what makes the next build quick.
  rm -rf "$(engine_build_dir)/work/$version" "$(engine_build_dir)/packages"
}

engine_build_logged() {
  engine_build "$1" 2>&1 | tee "$2" | once_a_minute
}

engine_build() {
  local version=$1
  engine_build_package "$version" || return 1
  if [[ -f $(ENGINE_VERSION=$version barb_series_dir)/barb.patch ]]; then
    engine_build_package "$version" --barb
  fi
}

# WASM_LTO is unset: the build that counts is the published packages'.
engine_build_package() {
  local version=$1
  shift
  env -u WASM_LTO ENGINE_VERSION="$version" "$REPO/scripts/build-site-engine.sh" "$@" \
    --work "$(engine_build_dir)/work" --out "$(engine_build_dir)/packages"
}

# A line a minute of a long output: enough to show that it moves.
once_a_minute() {
  local line next=0
  while IFS= read -r line; do
    ((SECONDS < next)) || {
      printf '%s\n' "$line"
      next=$((SECONDS + 60))
    }
  done
}

# What the versions' keys are made from.
engine_build_inputs() {
  local version
  for version in $("$REPO/scripts/engine-versions.sh"); do
    ENGINE_VERSION=$version "$REPO/scripts/engine-key.sh" --list
  done | sort -u
}
