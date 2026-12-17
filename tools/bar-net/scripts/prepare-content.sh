#!/usr/bin/env bash
# The --prepare command of `bar-lobby spectate`: puts the chosen battle's game version and map
# (BATTLE_GAME, BATTLE_MAP) on the dev data host when it lacks them, through bar-infra's
# scripts/game-content.sh (bar-main's `ops content`: fetched from BAR's content servers into
# $BAR_WEB_ROOT/data/content, mirrored into bar-dev-data, then the retention of game versions,
# which keeps the skirmish's pinned game). Needs SOPS_AGE_KEY_FILE for bar-infra's outputs.
#
# Environment: BATTLE_GAME, BATTLE_MAP (from bar-lobby), and
#   BAR_INFRA   a bar-infra checkout (default $BAR_WEB_ROOT/repos/bar-infra)
#   BAR_MAIN    a bar-main checkout with bar-web beside its ops/ (default $BAR_WEB_ROOT/repos/bar-main)
# Writes the tool's report to OUT/content.log when OUT is set.

set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO=${BAR_WEB_REPO:-"$(cd "$HERE/../../.." && pwd)"}
ROOT=${BAR_WEB_ROOT:-$HOME/bar-web}
: "${BATTLE_GAME:?}" "${BATTLE_MAP:?}"

# The skirmish's pinned game (pages/player/skirmish/setup.mjs), which the retention keeps.
skirmish_game() {
  node --input-type=module -e "
    const { FIXED_SETUP } = await import('$REPO/pages/player/skirmish/setup.mjs');
    console.log(FIXED_SETUP.game);"
}

main() {
  local log=/dev/null
  [[ -z ${OUT:-} ]] || log=$OUT/content.log
  "${BAR_INFRA:-$ROOT/repos/bar-infra}/scripts/game-content.sh" dev "${BAR_MAIN:-$ROOT/repos/bar-main}" \
    --game "$BATTLE_GAME" --map "$BATTLE_MAP" --keep-game "$(skirmish_game)" 2>&1 | tee -a "$log"
}

main
