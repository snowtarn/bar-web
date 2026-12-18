#!/usr/bin/env bash
# Pre-merge check: lints, unit tests, generated files, doc paths, free disk,
# the engine viewer and the built site. Never builds the engine (docs/testing.md).
#
# Usage: scripts/check.sh
#        scripts/check.sh --affected PATH...   which stamped steps an edit of each path runs
#   CHECK_ENGINE_VIEWER=0   leave out the engine viewer's 1v1 (about 5 minutes)
#   CHECK_BUILT_SITE=0      leave out the built site's pages (check-built-site.sh)
#   CHECK_FORCE=1           run every step, also those that passed on the same inputs (stamps.sh)
#   CHECK_JOBS              Node packages checked side by side (default 4)
#   WASM_BUILD_DIR          the web build, seen only by the engine viewer and built site steps
#   CHECK_WASM_BUILD_DIR    the same, and wins, for a shell that exports WASM_BUILD_DIR

set -euo pipefail
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
source "$REPO/scripts/lib.sh"
source "$REPO/scripts/stamps.sh"

# The web build override is the slow steps' alone: the other steps run without it.
VIEWER_BUILD=${CHECK_WASM_BUILD_DIR:-${WASM_BUILD_DIR:-}}
unset WASM_BUILD_DIR CHECK_WASM_BUILD_DIR

FAILED=()
TIMES=()
PART_TIMES=$(mktemp)
export PART_TIMES
HEAVY_PID=
# A stopped check leaves no slow steps behind.
trap 'rm -f "$PART_TIMES"; [[ -z $HEAVY_PID ]] || pkill -P "$HEAVY_PID" 2>/dev/null || true' EXIT
trap 'exit 143' TERM INT

repo_files() {
  git -C "$REPO" ls-files --cached --others --exclude-standard -- "$@"
}

has_files() {
  [[ -n $(repo_files "$@") ]]
}

step() {
  local name=$1 start=$SECONDS
  shift
  log "$name"
  if ! (cd "$REPO" && "$@"); then
    FAILED+=("$name")
  fi
  TIMES+=("$(printf '%5ds  %s' $((SECONDS - start)) "$name")")
  part_times
}

part_times() {
  local seconds part
  while read -r seconds part; do
    TIMES+=("$(printf '%9ds  %s' "$seconds" "$part")")
  done <"$PART_TIMES"
  : >"$PART_TIMES"
}

shell_lint() {
  repo_files '*.sh' '*.bash' '*.bats' 'scripts/hooks/*' | xargs --no-run-if-empty shellcheck
}

rust_checks() {
  cargo fmt --check &&
    cargo clippy --all-targets -- -D warnings &&
    cargo test
}

# Half the cores: the tests start servers and builds of their own.
unit_tests() {
  if command -v parallel >/dev/null; then
    bats --jobs "$(($(nproc) / 2 + 1))" tests/unit
  else
    bats tests/unit
  fi
}

node_packages() {
  local lock
  for lock in $(repo_files '*package-lock.json'); do
    dirname "$lock"
  done
}

# Builds every package first, so no test runs against a stale bundle.
node_builds() {
  local dir
  for dir in $(node_packages); do
    timed "$dir build" node_build "$dir" || return 1
  done
}

node_build() {
  ensure_npm_packages "$REPO/$1" && npm --prefix "$1" run --silent --if-present build
}

node_lint_and_test() {
  ensure_npm_packages "$REPO/$1" && (cd "$1" && npm run lint && npm test)
}

# What a package's lint and tests read besides its folder. The rest reach into everything.
node_inputs() {
  case $1 in
    interface) echo interface engine renderer docs ;;
    renderer/ts/*) echo renderer interface tests/fixtures ;;
    pages) echo pages renderer interface engine tests/fixtures tools/replay tools/bar-net ;;
    tools/usage) echo tools/usage ;;
    *) echo . ;;
  esac
}

node_checks() {
  local dir key note extra pending=()
  extra="node $(node --version) shader tools $(basename "$("$REPO/scripts/install-shader-tools.sh" --dir)")"
  for dir in $(node_packages); do
    key=$(step_key "node $dir" "$extra") || key=
    if [[ -n $key ]] && note=$(stamp_passed "node $dir" "$key"); then
      left_out "node $dir" "$note" "$key"
    else
      pending+=("$dir:$key")
    fi
  done
  ((${#pending[@]} > 0)) || return 0
  ((${#NODE_BUILDS_FAILED[@]} == 0)) || return 0
  node_package_steps "${pending[@]}"
}

# CHECK_JOBS at a time, reported in order.
node_package_steps() {
  local work entry dir i=0 failed pids=()
  work=$(mktemp -d)
  for entry in "$@"; do
    while (($(running "${pids[@]}") >= ${CHECK_JOBS:-4})); do wait -n "${pids[@]}" || true; done
    background_step "$work/$i" node_lint_and_test "${entry%%:*}" &
    pids+=($!)
    i=$((i + 1))
  done
  wait "${pids[@]}"
  i=0
  for entry in "$@"; do
    dir=${entry%%:*} failed=${#FAILED[@]}
    background_step_report "node $dir" "$work/$i"
    if [[ -n ${entry#*:} ]] && ((${#FAILED[@]} == failed)); then
      stamp_record "node $dir" "${entry#*:}" "$REPO"
    fi
    i=$((i + 1))
  done
  rm -rf "$work"
}

# Counts only these pids: the slow steps run beside them.
running() {
  local pid count=0
  for pid in "$@"; do
    ! kill -0 "$pid" 2>/dev/null || count=$((count + 1))
  done
  echo "$count"
}

# Output, exit status and wall time go to files at $1.
background_step() {
  local out=$1 start=$SECONDS status=0
  shift
  (cd "$REPO" && "$@") >"$out.log" 2>&1 || status=$?
  echo "$status $((SECONDS - start))" >"$out.result"
}

background_step_report() {
  local name=$1 out=$2 status seconds
  log "$name"
  cat "$out.log"
  read -r status seconds <"$out.result"
  ((status == 0)) || FAILED+=("$name")
  TIMES+=("$(printf '%5ds  %s' "$seconds" "$name")")
}

page_packages() {
  ensure_npm_packages "$REPO/pages" && node pages/site/package-boundaries.ts
}

# Runs before the builds, which remake the shader modules.
generated_current() {
  ensure_npm_packages "$REPO/interface" && npm --prefix interface run --silent check-generated &&
    npm --prefix renderer/ts/shader-gen run --silent check-generated
}

doc_paths() {
  ensure_npm_packages "$REPO/tools/replay" && node scripts/check-doc-paths.ts "$REPO"
}

engine_patches() {
  local version
  for version in $(scripts/engine-versions.sh); do
    ENGINE_VERSION=$version engine_patches_of "$version" || return 1
  done
}

engine_patches_of() {
  local clone
  clone=$(recoil_dir)
  if ! git -C "$clone" cat-file -e "$(upstream_field commit)" 2>/dev/null; then
    log "engine patch check of $1 left out: no engine clone with its upstream tag at $clone"
    return 0
  fi
  scripts/engine-patches.sh check "$clone"
  [[ ! -f $(barb_series_dir)/barb.patch ]] || scripts/barb-patch.sh check "$clone"
}

engine_surface() {
  local status=0
  scripts/engine-surface.sh check || status=$?
  if [[ $status == 3 ]]; then
    # A skip, not a pass: no stamp.
    [[ -z ${CHECK_SKIP_FILE:-} ]] || echo "no kept web build or libclang" >"$CHECK_SKIP_FILE"
    return 0
  fi
  return "$status"
}

headless_browser() {
  scripts/browser-test.sh --selftest
}

engine_unit_tests() {
  scripts/engine-unit-tests.sh
}

engine_unit_tests_compiler() {
  "${CXX:-$(command -v clang++-23 || command -v c++)}" --version | head -n 1
}

left_out() {
  local name=$1 note=$2 key=$3
  log "$name: left out, it passed on the same inputs ($note; stamp ${key:0:8}; CHECK_FORCE=1 runs it)"
  TIMES+=("$(printf '%5s   %s (left out: passed on the same inputs)' - "$name")")
}

# A stamped step's paths as git pathspecs. A missing path lets a change go unchecked:
# when unsure, name the parent.
step_paths() {
  case $1 in
    shellcheck) printf '%s\n' '*.sh' '*.bash' '*.bats' 'scripts/hooks/*' ;;
    "unit tests") printf '%s\n' . ':!*.md' ;;
    "headless browser") printf '%s\n' scripts tests/browser pages interface ;;
    "engine surface")
      printf '%s\n' engine tools/engine-surface Cargo.toml Cargo.lock scripts/engine-surface.sh \
        scripts/engine-lib.sh ':!*.md' ;;
    "engine unit tests")
      printf '%s\n' engine/spring engine/render-interface engine/recorder engine/tests \
        scripts/engine-unit-tests.sh ':!*.md' ;;
    # Not the landing page: the player never imports it (pages/packages.json).
    "engine viewer")
      printf '%s\n' scripts renderer pages interface engine tests/browser tools/replay tools/bar-net \
        ':!pages/landing' ':!*.test.ts' ':!*.test.mjs' ':!*.md' ;;
    "built site")
      printf '%s\n' scripts renderer pages interface engine tests/browser tools/bar-net \
        ':!*.test.ts' ':!*.test.mjs' ':!*.md' ;;
    "node "*) node_paths "${1#node }" ;;
    *) die "no paths for step $1" ;;
  esac
}

node_paths() {
  # shellcheck disable=SC2046 # node_inputs prints paths without spaces
  printf '%s\n' "$1" biome.json $(node_inputs "$1")
}

step_key() {
  local paths
  mapfile -t paths < <(step_paths "$1")
  stamp_key "$REPO" "$2" "${paths[@]}"
}

# Not stamped when it fails or skips itself (it writes its reason to CHECK_SKIP_FILE).
stamped_step() {
  local name=$1 function=$2 extra=$3 key note
  if ! key=$(step_key "$name" "$extra" 2>/dev/null); then
    log "$name: inputs not readable for a stamp; running it"
    step "$name" "$function"
    return
  fi
  if note=$(stamp_passed "$name" "$key"); then
    left_out "$name" "$note" "$key"
    return
  fi
  run_and_stamp "$name" "$function" "$key"
}

run_and_stamp() {
  local name=$1 function=$2 key=$3 skipped failed=${#FAILED[@]}
  skipped=$(mktemp)
  CHECK_SKIP_FILE=$skipped step "$name" "$function"
  if ((${#FAILED[@]} == failed)) && [[ ! -s $skipped ]]; then
    stamp_record "$name" "$key" "$REPO"
  fi
  rm -f "$skipped"
}

headless_browser_stamped() {
  stamped_step "headless browser" headless_browser "node $(node --version)"
}

engine_viewer() {
  if [[ ${CHECK_ENGINE_VIEWER:-1} == 0 ]]; then
    log "engine viewer check left out (CHECK_ENGINE_VIEWER=0)"
    [[ -z ${CHECK_SKIP_FILE:-} ]] || echo "CHECK_ENGINE_VIEWER=0" >"$CHECK_SKIP_FILE"
    return 0
  fi
  LOCK_ASKED=$SECONDS with_heavy_lock engine_viewer_run
}

engine_viewer_run() {
  echo "$((SECONDS - LOCK_ASKED)) waiting for the heavy lock" >>"$PART_TIMES"
  timed "the 1v1" env WASM_BUILD_DIR="$VIEWER_BUILD" scripts/check-engine-viewer.sh
}

engine_viewer_stamped() {
  local inputs
  inputs=$(WASM_BUILD_DIR=$VIEWER_BUILD scripts/check-engine-viewer.sh --inputs)
  stamped_step "engine viewer" engine_viewer "$inputs"
}

built_site() {
  if [[ ${CHECK_BUILT_SITE:-1} == 0 ]]; then
    log "built site check left out (CHECK_BUILT_SITE=0)"
    [[ -z ${CHECK_SKIP_FILE:-} ]] || echo "CHECK_BUILT_SITE=0" >"$CHECK_SKIP_FILE"
    return 0
  fi
  LOCK_ASKED=$SECONDS with_heavy_lock built_site_run
}

built_site_run() {
  echo "$((SECONDS - LOCK_ASKED)) waiting for the heavy lock" >>"$PART_TIMES"
  timed "the pages" env WASM_BUILD_DIR="$VIEWER_BUILD" scripts/check-built-site.sh
}

built_site_stamped() {
  local inputs
  inputs=$(WASM_BUILD_DIR=$VIEWER_BUILD scripts/check-built-site.sh --inputs)
  stamped_step "built site" built_site "$inputs"
}

# Started before the other steps, reported after them.
heavy_steps_start() {
  HEAVY_OUT=$(mktemp -d)
  LOCK_ASKED=$SECONDS with_heavy_lock heavy_steps "$HEAVY_OUT" &
  HEAVY_PID=$!
}

heavy_steps() {
  echo "$((SECONDS - LOCK_ASKED))" >"$1/lock-wait"
  heavy_step "$1/viewer" engine_viewer_stamped &
  heavy_step "$1/site" built_site_stamped &
  wait
}

# Runs in a subshell with its own FAILED and TIMES, written to files at $1.
heavy_step() {
  local out=$1 FAILED=() TIMES=() PART_TIMES=$1.parts
  : >"$PART_TIMES"
  "$2" >"$out.log" 2>&1
  printf '%s\n' "${FAILED[@]}" >"$out.failed"
  printf '%s\n' "${TIMES[@]}" >"$out.times"
}

heavy_steps_report() {
  local part line
  wait "$HEAVY_PID" || true
  HEAVY_PID=
  [[ ! -s $HEAVY_OUT/lock-wait ]] ||
    TIMES+=("$(printf '%5ds  %s' "$(<"$HEAVY_OUT/lock-wait")" "waiting for the heavy lock")")
  for part in viewer site; do
    [[ -f $HEAVY_OUT/$part.log ]] || continue
    cat "$HEAVY_OUT/$part.log"
    while IFS= read -r line; do [[ -z $line ]] || FAILED+=("$line"); done <"$HEAVY_OUT/$part.failed"
    while IFS= read -r line; do [[ -z $line ]] || TIMES+=("$line"); done <"$HEAVY_OUT/$part.times"
  done
  rm -rf "$HEAVY_OUT"
}

shell_lint_stamped() {
  stamped_step "shellcheck" shell_lint "$(shellcheck --version)"
}

unit_tests_stamped() {
  stamped_step "unit tests" unit_tests "$(bats --version) node $(node --version)"
}

timed() {
  local name=$1 start=$SECONDS status=0
  shift
  "$@" || status=$?
  echo "$((SECONDS - start)) $name" >>"$PART_TIMES"
  return "$status"
}

timings() {
  echo "step times (total ${SECONDS}s):"
  printf '  %s\n' "${TIMES[@]}"
}

summary() {
  timings
  if ((${#FAILED[@]} > 0)); then
    echo "check FAILED: ${FAILED[*]}" >&2
    return 1
  fi
  echo "check passed"
}

affected() {
  local path steps step joined
  for path in "$@"; do
    steps=()
    for step in shellcheck $(node_packages | sed 's/^/node:/') "headless browser" "engine surface" "engine unit tests" "engine viewer" \
      "built site" "unit tests"; do
      step=${step/#node:/node }
      ! pathspecs_match "$path" < <(step_paths "$step") || steps+=("$step")
    done
    joined=$(IFS=,; echo "${steps[*]}")
    echo "$path: ${joined//,/, }"
  done
}

main() {
  if [[ ${1:-} == --affected ]]; then
    shift
    affected "$@"
    return
  fi
  renice -n 10 $$ >/dev/null
  if [[ -f $REPO/interface/package.json ]]; then
    step "generated files current" generated_current
  fi
  # The slow steps read the renderer's bundles: build them before they start.
  local failed=${#FAILED[@]}
  NODE_BUILDS_FAILED=()
  if has_files '*package-lock.json'; then
    step "shader tools" scripts/install-shader-tools.sh
    step "node builds" node_builds
    ((${#FAILED[@]} == failed)) || NODE_BUILDS_FAILED=(failed)
  fi
  if [[ -f $REPO/tests/browser/package.json ]] && ((${#NODE_BUILDS_FAILED[@]} == 0)); then
    heavy_steps_start
  fi
  shell_lint_stamped
  if [[ -f $REPO/Cargo.toml ]]; then
    step "rust fmt, clippy and tests" rust_checks
  fi
  ! has_files '*package-lock.json' || node_checks
  if [[ -f $REPO/pages/packages.json ]]; then
    step "page package boundaries" page_packages
  fi
  step "doc paths" doc_paths
  step "engine patches apply" engine_patches
  stamped_step "engine surface" engine_surface "$(scripts/engine-surface.sh inputs)"
  stamped_step "engine unit tests" engine_unit_tests "$(engine_unit_tests_compiler)"
  if [[ -f $REPO/tests/browser/package.json ]]; then
    headless_browser_stamped
  fi
  unit_tests_stamped
  step "free disk" "$REPO/scripts/check-disk.sh" 10 /
  [[ -z $HEAVY_PID ]] || heavy_steps_report
  summary
}

# Sourced by the tests for its functions.
if [[ ${BASH_SOURCE[0]} == "$0" ]]; then
  main "$@"
fi
