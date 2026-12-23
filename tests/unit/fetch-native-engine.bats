#!/usr/bin/env bats

load helpers

# curl answers with a release whose one file is a small archive, $DIGEST its stated digest.
setup() {
  local bin="$BATS_TEST_TMPDIR/bin"
  OUT="$BATS_TEST_TMPDIR/native"
  export ARCHIVE="$BATS_TEST_TMPDIR/engine.7z" DIGEST
  echo engine >"$BATS_TEST_TMPDIR/spring-headless"
  7z a "$ARCHIVE" "$BATS_TEST_TMPDIR/spring-headless" >/dev/null
  DIGEST=$(sha256sum "$ARCHIVE" | cut -d' ' -f1)
  make_executable "$bin/uname" <<<'echo aarch64'
  # shellcheck disable=SC2016 # expanded by the stand-in
  make_executable "$bin/curl" <<<'[[ $2 == -o ]] && exec cp "$ARCHIVE" "$3"
echo "{\"assets\": [{\"name\": \"recoil_1.0_arm64-linux.7z\", \"browser_download_url\": \"u\", \"digest\": \"sha256:$DIGEST\"}]}"'
  PATH="$bin:$PATH"
}

@test "unpacks this machine's build of the release" {
  run "$SCRIPTS/fetch-native-engine.sh" 1.0 "$OUT"
  [ "$status" -eq 0 ]
  [ "$(cat "$OUT/spring-headless")" == engine ]
  [ ! -e "$OUT.7z" ]
}

@test "refuses a file with another digest" {
  DIGEST=$(printf '%064d' 0)
  run "$SCRIPTS/fetch-native-engine.sh" 1.0 "$OUT"
  [[ $status -ne 0 && $output == *"does not have the digest"* ]]
  [ ! -e "$OUT" ]
}

@test "says when the release has no build for this machine" {
  run "$SCRIPTS/fetch-native-engine.sh" 2.0 "$OUT"
  [[ $status -ne 0 && $output == *"has no recoil_2.0_arm64-linux.7z"* ]]
}
