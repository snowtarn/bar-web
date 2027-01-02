#!/usr/bin/env bash
# The supported engine versions, oldest first: upstream tags with a series in
# engine/versions/<tag>/. Scripts act on ENGINE_VERSION (default engine/default-version.txt).
#
# Usage: scripts/engine-versions.sh [--barb | --light | --recorder | --default]
#   --barb      only the versions with a BARb series
#   --light     only the versions with a light engine (engine/light/<tag>/)
#   --recorder  only the versions with a recorder for the contribute page: the light engine's
#   --default   the default version only

set -euo pipefail
source "$(dirname "$0")/engine-lib.sh"

main() {
  local version
  case "$*" in
    "") engine_versions ;;
    --barb)
      for version in $(engine_versions); do
        [[ ! -f $(ENGINE_VERSION=$version barb_series_dir)/barb.patch ]] || echo "$version"
      done
      ;;
    --light | --recorder) light_versions ;;
    --default) default_engine_version ;;
    *) die "usage: $0 [--barb | --light | --recorder | --default]" ;;
  esac
}

main "$@"
