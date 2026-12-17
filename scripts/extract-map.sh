#!/usr/bin/env bash
# Extract a map archive (.sd7) into a new directory, for the asset readers in
# renderer/ts/assets. The archive is untrusted data: it is only unpacked, never run.
#
# Usage: scripts/extract-map.sh <archive.sd7> <empty-or-new-output-dir>

set -euo pipefail

if [[ $# -ne 2 ]]; then
  echo "usage: $0 <archive.sd7> <output-dir>" >&2
  exit 2
fi
archive=$1
out=$2

if [[ -e $out ]] && [[ -n $(ls -A "$out") ]]; then
  echo "refusing to extract into the non-empty directory $out" >&2
  exit 1
fi
mkdir -p "$out"
7z x -y -bd "-o$out" "$archive" >/dev/null
echo "extracted $archive to $out"
