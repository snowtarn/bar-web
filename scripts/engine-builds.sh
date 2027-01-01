# shellcheck shell=bash
# The check's engine builds: each engine version whose key (scripts/engine-key.sh) has no
# passed build is built as its site packages are (scripts/build-site-engine.sh), BARb's too
# where the version has a series and its light engine where it has one. Sourced by check.sh, after lib.sh, stamps.sh and
# processes.sh; adds to its FAILED and TIMES.

# Kept between checks: the logs, and the work folder of a build that failed.
engine_build_dir() {
  echo "$(bar_web_root)/cache/check-engine"
}

# Whether the engine's sources are as on the main branch, whose engine is built and released.
engine_as_on_main() {
  local main inputs
  main=$(git -C "$REPO" merge-base origin/main HEAD 2>/dev/null) || return 1
  mapfile -t inputs < <(engine_build_inputs)
  git -C "$REPO" diff --quiet "$main" -- "${inputs[@]}" &&
    [[ -z $(git -C "$REPO" ls-files --others --exclude-standard -- "${inputs[@]}") ]]
}

engine_builds() {
  local version
  if [[ ${CHECK_FORCE:-} != 1 ]] && engine_as_on_main; then
    log "engine builds left out: the engine's sources are as on the main branch"
    TIMES+=("$(printf '%5s   %s' - "engine builds (left out: as on the main branch)")")
    return
  fi
  if [[ ${CHECK_ENGINE_BUILD:-1} == 0 ]]; then
    log "engine builds left out (CHECK_ENGINE_BUILD=0)"
    TIMES+=("$(printf '%5s   %s' - "engine builds (NOT CHECKED: CHECK_ENGINE_BUILD=0)")")
    return
  fi
  for version in $("$REPO/scripts/engine-versions.sh"); do
    engine_build_step "$version"
  done
  for version in $("$REPO/scripts/engine-versions.sh" --light); do
    engine_build_step "$version" --light
  done
}

# The version's engine and its BARb build, or with --light its light engine.
engine_build_step() {
  local version=$1 kind=${2:-} name="engine build $1${2:+ ${2#--}}" key note reason
  if ! key=$(ENGINE_VERSION=$version "$REPO/scripts/engine-key.sh" ${kind:+"$kind"}); then
    FAILED+=("$name (no engine key)")
  elif note=$(stamp_passed "$name" "$key"); then
    # Stamps are dropped by age: one that is still asked for stays.
    touch "$(stamp_file "$name" "$key")"
    log "$name: left out, key $key was built before ($note)"
  elif reason=$(engine_build_impossible "$version"); then
    log "$name: left out, $reason"
    TIMES+=("$(printf '%5s   %s' - "$name (NOT CHECKED: $reason)")")
  else
    engine_build_new "$version" "$key" "$kind"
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
  local version=$1 key=$2 kind=$3 start=$SECONDS output name="engine build $1${3:+ ${3#--}}"
  output=$(engine_build_dir)/logs/$key.log
  mkdir -p "$(dirname "$output")"
  log "$name: building key $key, log $output"
  if ! with_heavy_lock engine_build_locked "$version" "$key" "$output" "$kind"; then
    FAILED+=("$name (log: $output)")
  fi
  TIMES+=("$(printf '%5ds  %s' $((SECONDS - start)) "$name")")
}

# The lock is taken outside watched: waiting for it is not silence.
engine_build_locked() {
  local version=$1 key=$2 output=$3 kind=$4 name="engine build $1${4:+ ${4#--}}"
  # Another check may have built it while this one waited.
  ! stamp_passed "$name" "$key" >/dev/null || return 0
  (cd "$REPO" && watched engine_build_logged "$version" "$output" "$kind") || return 1
  stamp_record "$name" "$key" "$REPO"
  # Gigabytes; the compiler cache keeps what makes the next build quick.
  rm -rf "$(engine_build_dir)/work/$version${kind:+-${kind#--}}" "$(engine_build_dir)/packages"
}

engine_build_logged() {
  engine_build "$1" "$3" 2>&1 | tee "$2" | once_a_minute
}

engine_build() {
  local version=$1 kind=$2
  if [[ -n $kind ]]; then
    engine_build_package "$version" "$kind"
    return
  fi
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
    ENGINE_EDITION=light ENGINE_VERSION=$version "$REPO/scripts/engine-key.sh" --list
  done | sort -u
}
