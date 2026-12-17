// The engine's own images as small stand-ins. The engine opens the images of its `cont/` and of
// the archives under its `base/` (cursors, effect textures, a loading picture) and never looks at
// their pixels in a headless run; the page already answers the game's textures with a 1x1 image
// of their type (player/replay/stand-in.mjs). Here every such image above MIN_BYTES is
// replaced the same way in the engine package, in loose files and inside the .sdz archives:
// 29 MB of `cont/` become 4 MB, 7 MB of `base/` become 0.6 MB.
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { standInImage } from "../player/replay/stand-in.mjs";
import { deflatedEntry, readZip, writeZip } from "./zip-rewrite.ts";

export const MIN_BYTES = 16 * 1024;
const ARCHIVE = /\.sdz$/i;

// The 1x1 image to store in place of the file `path` of `size` bytes, or null to keep it.
export function leanImage(path: string, size: number): Uint8Array | null {
  return size < MIN_BYTES ? null : standInImage(path);
}

// The archive with its large images replaced; the rest of it is as stored.
export function leanArchive(archive: Buffer): Buffer {
  const entries = readZip(archive).map((entry) => {
    const image = leanImage(entry.name, entry.size);
    return image ? deflatedEntry(entry.name, image) : entry;
  });
  return writeZip(entries);
}

// The bytes the engine package stores for the file `path` (relative to the package):
// the engine's own images lean, everything else as it is.
export function leanFile(path: string, bytes: Buffer): Buffer {
  if (path.startsWith("engine/base/") && ARCHIVE.test(path)) return leanArchive(bytes);
  if (!path.startsWith("cont/")) return bytes;
  const image = leanImage(path, bytes.length);
  return image ? Buffer.from(image) : bytes;
}

// A lean copy of the engine's `cont/` and `base/` for a local site (browser-replay.sh
// --lean-content): <out>/cont and <out>/base, the same layout, links followed.
function leanTree(from: string, to: string, prefix: string) {
  mkdirSync(to, { recursive: true });
  for (const name of readdirSync(from)) {
    const source = join(from, name);
    if (statSync(source).isDirectory()) leanTree(source, join(to, name), `${prefix}/${name}`);
    else writeFileSync(join(to, name), leanFile(`${prefix}/${name}`, readFileSync(source)));
  }
}

if (import.meta.main) {
  const [cont, base, out] = process.argv.slice(2);
  if (!cont || !base || !out) throw new Error("usage: lean-content.ts <cont> <base> <out>");
  leanTree(cont, join(out, "cont"), "cont");
  leanTree(base, join(out, "base"), "engine/base");
}
