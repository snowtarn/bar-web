// The map's height files in the shared content folder (docs/pipeline.md): named by the hash
// of their stored bytes, `content/sha256/<xx>/<hash><extension>`, so that every recording on
// the map names the same files and a browser keeps them for all of them. A recording's manifest
// names them relative to itself, as every file it names.
import { readFile, rm, writeFile } from "node:fs/promises";
import { extname, join, posix } from "node:path";
import type {
  Manifest,
  ManifestFile,
  MapHeights,
} from "../../../../renderer/ts/stream/src/format/manifest.ts";
import { type ContentEntry, putOnce } from "./assets.ts";

/** The group the height files are in among a publish manifest's content. */
export const HEIGHTS_GROUP = "heights";

/** A height file's path in the content folder. */
export function contentPathOf(f: ManifestFile): string {
  return `sha256/${f.sha256.slice(0, 2)}/${f.sha256}${extname(f.file)}`;
}

/** The height files named in the content folder, relative to the recording at `recording`
 * (both relative to the out root). */
export function sharedHeights(heights: MapHeights, recording: string): MapHeights {
  const named = (f: ManifestFile) => ({
    ...f,
    file: posix.relative(recording, posix.join("content", contentPathOf(f))),
  });
  return { full: named(heights.full), coarse: named(heights.coarse) };
}

/** The height files as a publish manifest's content entries. */
export function heightEntries(heights: MapHeights): ContentEntry[] {
  return [heights.coarse, heights.full].map((f) => ({
    path: contentPathOf(f),
    bytes: f.bytes,
    sha256: f.sha256,
    group: HEIGHTS_GROUP,
  }));
}

/**
 * Moves the height files of the recording staged in `dir` into `<root>/content/` (each once)
 * and names them there in its manifest, for its place `recording` under the root. Returns
 * their content entries (none for a recording with its heights in the header).
 */
export async function shareHeights(
  dir: string,
  root: string,
  recording: string,
): Promise<ContentEntry[]> {
  const path = join(dir, "manifest.json");
  const manifest = JSON.parse(await readFile(path, "utf8")) as Manifest;
  const heights = manifest.heights;
  if (!heights) return [];
  for (const f of [heights.full, heights.coarse]) {
    await putOnce(join(dir, f.file), join(root, "content", contentPathOf(f)));
    await rm(join(dir, f.file));
  }
  manifest.heights = sharedHeights(heights, recording);
  await writeFile(path, `${JSON.stringify(manifest, null, 1)}\n`);
  return heightEntries(heights);
}
