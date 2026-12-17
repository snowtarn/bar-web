#!/usr/bin/env bats

load helpers

# A fake node that prints its arguments and passes or fails the splat check,
# and a build directory with the loader.
setup() {
  use_temp_root
  export WASM_BUILD_DIR="$BATS_TEST_TMPDIR/build" NODE="$BATS_TEST_TMPDIR/bin/node"
  mkdir -p "$WASM_BUILD_DIR"
  touch "$WASM_BUILD_DIR/spring-headless.js"
  fake_node 0
}

# fake_node <exit code of the splat check>
fake_node() {
  make_executable "$NODE" <<EOF
case "\$1" in
  --version) echo v0.0.0 ;;
  *splat-check.mjs) exit $1 ;;
  *) echo "node \$*" ;;
esac
EOF
}

@test "runs the loader local-only with the build directory as isolation data dir" {
  run "$SCRIPTS/wasm-headless.sh" --isolation --write-dir /w script.txt
  [ "$status" -eq 0 ]
  [ "$output" = "node $WASM_BUILD_DIR/spring-headless.js --isolation-dir $WASM_BUILD_DIR --only-local --isolation --write-dir /w script.txt" ]
}

@test "refuses a Node that fails the splat check" {
  fake_node 1
  run "$SCRIPTS/wasm-headless.sh" --version
  [ "$status" -ne 0 ]
  [[ "$output" == *"fails the wasm64 splat check"* ]]
}

@test "the real check passes on this machine's node" {
  command -v node >/dev/null || skip "no node on PATH"
  run node "$SCRIPTS/../engine/wasm/node/splat-check.mjs"
  [ "$status" -eq 0 ]
}

@test "fails clearly without a wasm build" {
  rm "$WASM_BUILD_DIR/spring-headless.js"
  run "$SCRIPTS/wasm-headless.sh" --version
  [ "$status" -ne 0 ]
  [[ "$output" == *"no spring-headless.js"* ]]
}
