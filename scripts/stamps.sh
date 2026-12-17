# shellcheck shell=bash
# Stamps: a check step that passed on some inputs is not run again on the same inputs.
# Stamps live in $BAR_WEB_ROOT/cache/check-stamps (CHECK_STAMP_DIR), shared by every worktree.
# Sourced after lib.sh.
#
#   stamp_key <repo> <extra text> <path>...   digest of git's view of the paths and the extra text
#   stamp_passed <step> <key>                 prints where and when it passed; fails otherwise or with CHECK_FORCE=1
#   stamp_record <step> <key> <repo>          records a pass; drops stamps older than 30 days
#   pathspecs_match <path> <pathspecs         whether the path is under the pathspecs on stdin

stamp_dir() {
  echo "${CHECK_STAMP_DIR:-$(bar_web_root)/cache/check-stamps}"
}

# The paths' files as git would store them, from a private copy of the index.
# cp -p keeps the index's file time: git rehashes only entries not older than the index file, so a
# later-dated copy would trust a stale entry for a same-size file changed in the second it was indexed.
stamp_listing() {
  local repo=$1 index status=0
  shift
  index=$(mktemp)
  cp -p "$(git -C "$repo" rev-parse --path-format=absolute --git-path index)" "$index"
  GIT_INDEX_FILE=$index git -C "$repo" add --all -- "$@" &&
    GIT_INDEX_FILE=$index git -C "$repo" ls-files --stage -- "$@" || status=$?
  rm -f "$index"
  return "$status"
}

stamp_key() {
  local repo=$1 extra=$2 listing
  shift 2
  listing=$(stamp_listing "$repo" "$@") || return
  stamp_digest "$listing" "$extra"
}

# Bump STAMP_FORMAT when earlier stamps can no longer be trusted.
STAMP_FORMAT=2

stamp_digest() {
  printf 'stamps %s\n%s\n%s\n' "$STAMP_FORMAT" "$1" "$2" | sha256sum | cut -d' ' -f1
}

stamp_file() {
  local step=$1 key=$2
  echo "$(stamp_dir)/${step//\//-}-$key"
}

stamp_passed() {
  [[ ${CHECK_FORCE:-0} != 1 ]] && cat "$(stamp_file "$1" "$2")" 2>/dev/null
}

stamp_record() {
  local step=$1 key=$2 repo=$3 dir
  dir=$(stamp_dir)
  mkdir -p "$dir"
  echo "$(date +%F) in $(basename "$repo")" >"$(stamp_file "$step" "$key")"
  find "$dir" -type f -mtime +30 -delete
}

# One pathspec a line, :! leaves out. As in git, a folder holds what is under it and * crosses /.
pathspecs_match() {
  local path=$1 spec matched=1
  while IFS= read -r spec; do
    if [[ $spec == :!* ]]; then
      ! pathspec_holds "${spec#:!}" "$path" || return 1
    elif pathspec_holds "$spec" "$path"; then
      matched=0
    fi
  done
  return "$matched"
}

pathspec_holds() {
  local spec=$1 path=$2
  # shellcheck disable=SC2053 # the spec is a pattern
  [[ $spec == . || $path == "$spec" || $path == "$spec"/* || $path == $spec ]]
}
