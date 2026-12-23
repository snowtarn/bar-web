#!/usr/bin/env bash
# A pr-downloader release file from nothing but this checkout: BAR's content downloader for the
# bar job's image, a native amd64 program. Of the engine only its submodule tools/pr-downloader
# is fetched, at the commit the release tag pins, and patched (engine/versions/<version>/
# pr-downloader.patch); it is built with Ubuntu's cross compiler (on amd64 the machine's own)
# against the static libraries upstream's build image uses (curl, OpenSSL, zlib, minizip).
# The file holds VERSION (the engine's release tag) and install/pr-downloader, as the native
# recorder releases before it do. Its key is scripts/pr-downloader-key.sh's.
#
# Usage: scripts/release-pr-downloader.sh <work dir> <out.tar.zst>   (the work dir: none yet, or empty)
#   ENGINE_VERSION=...   the engine version (default: engine/default-version.txt)
#   BUILD_JOBS=4         parallel jobs
#
# Needs cmake, ninja, pkg-config and g++-13-x86-64-linux-gnu (on amd64: g++-13).

set -euo pipefail
source "$(dirname "$0")/engine-lib.sh"

LIBS_URL=https://github.com/beyond-all-reason/spring-static-libs.git
LIBS_COMMIT=25a1f8685b3e60fc09aa111a70a1f6a8c89c8154 # its branch 18.04, for amd64
SUBMODULE=tools/pr-downloader

# The engine at its tag without its files, then the submodule alone.
fetch_source() {
  local engine=$1 commit
  commit=$(upstream_field commit)
  git clone --quiet --depth 1 --filter=blob:none --sparse --branch "$(upstream_field tag)" \
    "$(upstream_field url)" "$engine"
  [[ $(git -C "$engine" rev-parse HEAD) == "$commit" ]] || die "the tag is not $commit"
  git -C "$engine" submodule --quiet update --init --recursive --depth 1 "$SUBMODULE"
}

# pr-downloader's build names its version with `git describe`, which needs a tag.
tag_version() {
  git -C "$1" tag "$(git -C "$1" rev-parse --short=7 HEAD)"
}

# The static libraries, their .pc files (made for a prefix /build) naming the folder they are in.
fetch_libs() {
  git init --quiet "$1"
  git -C "$1" fetch --quiet --depth 1 "$LIBS_URL" "$LIBS_COMMIT"
  git -C "$1" checkout --quiet FETCH_HEAD
  sed -i "s|/build|$1|g" "$1"/lib/pkgconfig/*.pc
}

build() {
  local source=$1 libs=$2 build=$3 install=$4
  export PKG_CONFIG_LIBDIR=$libs/lib/pkgconfig PKG_CONFIG="pkg-config --static"
  cmake -S "$source" -B "$build" -G Ninja \
    -DCMAKE_BUILD_TYPE=Release \
    -DCMAKE_SYSTEM_NAME=Linux -DCMAKE_SYSTEM_PROCESSOR=x86_64 \
    -DCMAKE_C_COMPILER=x86_64-linux-gnu-gcc-13 -DCMAKE_CXX_COMPILER=x86_64-linux-gnu-g++-13 \
    -DCMAKE_PREFIX_PATH="$libs" \
    -DCMAKE_{C,CXX}_FLAGS="-ffile-prefix-map=$source=/pr-downloader -ffile-prefix-map=$libs=/libs" \
    -DCMAKE_EXE_LINKER_FLAGS="-static-libgcc -static-libstdc++" \
    -DCMAKE_INSTALL_PREFIX="$install"
  cmake --build "$build" --parallel "${BUILD_JOBS:-4}" --target pr-downloader_cli
  cmake --install "$build" --strip
}

# Names sorted, no owners, times zero: the same program packs to the same bytes.
pack() {
  local work=$1 out=$2
  upstream_field tag >"$work/VERSION"
  tar --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner --mode=u=rwX,go=rX \
    -C "$work" -cf - VERSION install/pr-downloader | zstd -q -19 -f -o "$out"
  log "pr-downloader: $out ($(du -h "$out" | cut -f1))"
}

main() {
  (($# == 2)) || die "usage: $0 <work dir> <out.tar.zst>"
  local work out source
  work=$(realpath -m "$1")
  out=$(realpath -m "$2")
  source=$work/engine/$SUBMODULE
  mkdir -p "$work"
  fetch_source "$work/engine"
  tag_version "$source"
  git -C "$source" apply "$(series_dir)/pr-downloader.patch"
  fetch_libs "$work/libs"
  build "$source" "$work/libs" "$work/build" "$work/install"
  pack "$work" "$out"
}

main "$@"
