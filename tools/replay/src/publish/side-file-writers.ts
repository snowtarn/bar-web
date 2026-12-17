// The sources that make a published recording's side files, and a fingerprint of them
// (side-files.ts). The TypeScript writers are followed through their relative imports
// (and the worker files they start); the encoders' installer and the tool's dependencies are
// listed. Code that
// another version of the key already covers is left out: the stored format's reader
// (the format version) and the render interface's records (the interface version).
import { fingerprintOf, sourcesOf } from "./source-fingerprint.ts";

/** The commands of the steps that write side files, and the publish command that runs them. */
export const WRITER_ENTRIES = [
  "tools/replay/src/pipeline/cli/publish.ts",
  "tools/replay/src/stats/cli/stats.ts",
  "tools/replay/src/encode/cli/asset-set.ts",
  "tools/replay/src/publish/cli/thumbnail.ts",
  "tools/replay/src/publish/cli/assemble.ts",
  "tools/replay/src/publish/cli/cursors.ts",
  "tools/replay/src/textures/cli/build.ts",
];

/** Files that are not followed through imports: the pinned texture encoders and the tool's
 * dependencies. */
export const OTHER_WRITER_SOURCES = [
  "scripts/install-texture-tools.sh",
  "tools/replay/package.json",
];

/** Covered by another version in the key: the format version and the interface version. */
export const COVERED_ELSEWHERE = ["renderer/ts/stream/", "renderer/ts/scene/"];

/** Every source file of the side files' writers, sorted, tests left out. */
export function writerSources(repo: string): string[] {
  return sourcesOf(repo, WRITER_ENTRIES, OTHER_WRITER_SOURCES, COVERED_ELSEWHERE);
}

/** A hash of every writer source's path and bytes. */
export function writersFingerprint(repo: string): string {
  return fingerprintOf(repo, writerSources(repo));
}
