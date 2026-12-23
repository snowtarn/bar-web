#!/usr/bin/env bats
# The site scripts' options: refused before any work, each with the reason.

load helpers

setup() {
  use_temp_root
  # shellcheck source=../../scripts/lib.sh
  source "$SCRIPTS/lib.sh"
}

refused() {
  local reason=$1
  shift
  run "$@"
  [ "$status" -eq 1 ]
  [[ "$output" == *"error: $reason"* ]]
}

@test "option_value gives the value after the option" {
  [ "$(option_value --data https://d/ --out x)" = "https://d/" ]
}

@test "option_value dies without a value: at the end, or before another option" {
  run option_value --data
  [ "$status" -eq 1 ]
  [ "$output" = "error: --data needs a value" ]
  run option_value --data --out x
  [ "$output" = "error: --data needs a value" ]
}

@test "build-site.sh names an option given without its value" {
  refused "--data needs a value" "$SCRIPTS/build-site.sh" --data
  refused "--out needs a value" "$SCRIPTS/build-site.sh" --data https://d.example/ --out
  refused "--engine needs a value" "$SCRIPTS/build-site.sh" --engine --data https://d.example/
  refused "--source needs a value" "$SCRIPTS/build-site.sh" --data https://d.example/ --source
  refused "--indexable needs a value" "$SCRIPTS/build-site.sh" --data https://d.example/ --indexable
}

@test "check-site.sh names an option given without its value" {
  refused "--replay needs a value" "$SCRIPTS/check-site.sh" --hosted https://s.example/ --replay
  refused "--frames needs a value" "$SCRIPTS/check-site.sh" --engine-data / --frames
}

@test "check-site.sh takes one mode" {
  refused "--built and --hosted are two modes" \
    "$SCRIPTS/check-site.sh" --built / --hosted https://s.example/ --landing
}

@test "check-site.sh refuses an option its mode does not take" {
  refused "--page does not go with --hosted" \
    "$SCRIPTS/check-site.sh" --hosted https://s.example/ --replay a --page x
  refused "--profile does not go with --hosted" \
    "$SCRIPTS/check-site.sh" --hosted https://s.example/ --replay a --profile p
  refused "--engine-id does not go with --built" \
    "$SCRIPTS/check-site.sh" --built / --landing --engine-id x
}

@test "check-site.sh takes the engine with BARb only beside a named engine" {
  refused "--engine-barb-id goes with --engine-id" \
    "$SCRIPTS/check-site.sh" --engine-data "$BATS_TEST_TMPDIR" --landing --engine-barb-id b
  refused "--engine-barb-id does not go with --built" \
    "$SCRIPTS/check-site.sh" --built / --landing --engine-barb-id b
}

@test "check-site.sh takes --engine-only default or barb, beside the engine with BARb" {
  refused "--engine-only is default or barb" \
    "$SCRIPTS/check-site.sh" --engine-data "$BATS_TEST_TMPDIR" --landing --engine-id a --engine-barb-id b --engine-only both
  refused "--engine-only is default or barb, and goes with --engine-barb-id" \
    "$SCRIPTS/check-site.sh" --engine-data "$BATS_TEST_TMPDIR" --landing --engine-id a --engine-only default
}

@test "check-site.sh takes the skirmish check with a hosted site or engine data, not with --built" {
  refused "--skirmish does not go with --built" "$SCRIPTS/check-site.sh" --built / --skirmish default
  refused "--skirmish needs a value" "$SCRIPTS/check-site.sh" --hosted https://s.example/ --skirmish
}

@test "check-site.sh takes a data host to stand in for with a built site's engine data only" {
  refused "--upstream does not go with --hosted" \
    "$SCRIPTS/check-site.sh" --hosted https://s.example/ --landing --upstream https://d.example/
  refused "--upstream takes an address ending in /" \
    "$SCRIPTS/check-site.sh" --engine-data / --skirmish default --upstream https://d.example
}

# Chrome on the host keeps what it stores per origin: the same ports every run make a warm visit.
host_site() {
  # shellcheck source=../../scripts/check-site.sh
  source "$SCRIPTS/check-site.sh"
  OUT="$BATS_TEST_TMPDIR/out-$1"
}

@test "check-site.sh --host keeps its ports in one folder, whatever the run's folder" {
  host_site one
  HOST=(--host)
  [ "$(ports_dir)" = "$BAR_WEB_ROOT/cache/host-chrome" ]
  first=$(profile_port "$(ports_dir)" site)
  host_site two
  HOST=(--host)
  [ "$(profile_port "$(ports_dir)" site)" = "$first" ]
}

@test "check-site.sh without --host keeps the ports in the browser's profile" {
  host_site one
  HOST=()
  [ "$(ports_dir)" = "$OUT/profile" ]
  PROFILE=$BATS_TEST_TMPDIR/kept
  [ "$(ports_dir)" = "$PROFILE" ]
}

@test "check-site.sh --host holds the host-browser lock until it ends, and says so to its node runs" {
  host_site one
  HOST=(--host)
  hold_host_lock
  [ "$BAR_WEB_HOST_LOCK_HELD" = 1 ]
  run flock --nonblock "$BAR_WEB_ROOT/locks/host-browser" true
  [ "$status" -ne 0 ]
}

@test "check-site.sh without --host takes no lock" {
  host_site one
  HOST=()
  hold_host_lock
  [ -z "${BAR_WEB_HOST_LOCK_HELD:-}" ]
  [ ! -e "$BAR_WEB_ROOT/locks/host-browser" ]
}

# skirmish_verdict on a page that reported this BARb check, having played its frames.
barb_verdict() {
  # shellcheck source=../../scripts/check-site.sh
  source "$SCRIPTS/check-site.sh"
  OUT=$BATS_TEST_TMPDIR SKIRMISH=barbcheck=1 FRAMES=300
  echo "{\"report\":{\"result\":{\"played\":300,\"barb\":$1}}}" >"$OUT/report.json"
  skirmish_verdict
}

@test "check-site.sh fails a skirmish whose BARb built nothing, saying so" {
  run barb_verdict '{"ok":false,"problems":["BARb on team 1 built nothing"]}'
  [ "$status" -ne 0 ]
  [[ "$output" == *"the BARb check failed: [\"BARb on team 1 built nothing\"]"* ]]
}

@test "check-site.sh passes a skirmish whose BARb builds" {
  run barb_verdict '{"ok":true,"problems":[]}'
  [ "$status" -eq 0 ]
  [[ "$output" == *"its BARb check passed"* ]]
}

@test "check-site.sh builds the engine's site once for the checks that share --site-build" {
  # shellcheck source=../../scripts/check-site.sh
  source "$SCRIPTS/check-site.sh"
  REPO="$BATS_TEST_TMPDIR/repo" SITE_BUILD="$BATS_TEST_TMPDIR/build"
  make_executable "$REPO/scripts/build-site.sh" <<'EOF'
echo "$*"
[[ $1 != --build-only ]] || mkdir "${@: -1}"
EOF
  SITE=one run build_engine_site http://data --engine http://data/e/
  [ "${lines[0]}" = "--build-only --engine http://data/e/ --out $SITE_BUILD" ]
  [ "${lines[1]}" = "--from-build $SITE_BUILD --data http://data/ --online --out one" ]
  SITE=two run build_engine_site http://data --engine http://data/e/
  [ "$output" = "--from-build $SITE_BUILD --data http://data/ --online --out two" ]
}
