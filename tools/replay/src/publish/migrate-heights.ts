// A published recording of format version 5 (the map's heights in its header) moved to the
// height files of version 6, in place, in new files only: per tier a header without the
// heights (HEADER_FILE), the map's height files in the content folder if they are not there,
// the old manifest kept as BACKUP_MANIFEST, and a manifest naming the new files; then the
// publish manifest lists them. The old header stays, so putting the old manifest back
// (rollBack) gives the recording as it was. A recording already moved, or of another
// version, is left as it is.
import { posix } from "node:path";
import type { Patch } from "../../../../renderer/ts/stream/src/block/block-writer.ts";
import { withoutHeights } from "../../../../renderer/ts/stream/src/format/base-heights.ts";
import { decodeHeader, encodeHeader } from "../../../../renderer/ts/stream/src/format/header.ts";
import type {
  Manifest,
  ManifestFile,
  MapHeights,
} from "../../../../renderer/ts/stream/src/format/manifest.ts";
import { sha256Hex } from "../common/hash.ts";
import { compressorNamed, suffixOf } from "../encode/compress.ts";
import {
  COARSE_HEIGHT_FILE,
  compressedHeights,
  HEIGHT_FILE,
  heightFilesOf,
} from "../encode/height-files.ts";
import type { ContentEntry } from "./assets.ts";
import type { FileEntry } from "./files.ts";
import { contentPathOf, heightEntries, sharedHeights } from "./heights.ts";
import { buildManifest, PUBLISH_MANIFEST, type PublishedManifest } from "./publish-manifest.ts";
import type { Store } from "./store.ts";

/** The format version moved from and to. */
const FROM_VERSION = 5;
const TO_VERSION = 6;
/** The header without the heights, beside the old one (header.bin.br). */
export const HEADER_FILE = "header.f6.bin";
/** The old manifest, kept for a roll back. */
export const BACKUP_MANIFEST = "manifest.f5.json";

const MANIFEST = "manifest.json";
const json = (value: unknown) => new TextEncoder().encode(`${JSON.stringify(value, null, 1)}\n`);

async function readJson<T>(store: Store, path: string): Promise<T | null> {
  const bytes = await store.read(path);
  return bytes && (JSON.parse(new TextDecoder().decode(bytes)) as T);
}

/** The tiers' folders of the published recording at `recording` (relative to the root). */
async function tierFolders(store: Store, recording: string): Promise<string[]> {
  const published = await readJson<PublishedManifest>(
    store,
    posix.join(recording, PUBLISH_MANIFEST),
  );
  const tiers = published ? Object.values(published.tiers) : ["./"];
  return tiers.map((t) => posix.join(recording, t));
}

// What a tier's move wrote: the folder's files (relative to the recording) and content.
interface Moved {
  files: FileEntry[];
  content: ContentEntry[];
}

const fileEntry = (path: string, bytes: Uint8Array): FileEntry => ({
  path,
  bytes: bytes.length,
  sha256: sha256Hex(bytes),
});

// The height files as stored, written into the content folder unless there.
async function storeHeights(store: Store, base: Patch[], encoding: string): Promise<MapHeights> {
  const files = heightFilesOf(base);
  const suffix = suffixOf(encoding);
  const stored = async (name: string, bytes: Uint8Array): Promise<ManifestFile> => {
    const compressed = await compressedHeights(bytes, encoding);
    const file = { file: name + suffix, bytes: compressed.length, sha256: sha256Hex(compressed) };
    const path = posix.join("content", contentPathOf(file));
    if (!(await store.has(path))) await store.write(path, compressed, true);
    return file;
  };
  return {
    full: await stored(HEIGHT_FILE, files.full),
    coarse: await stored(COARSE_HEIGHT_FILE, files.coarse),
  };
}

// One tier: its header without the heights, the height files, its manifest kept and replaced.
async function moveTier(store: Store, dir: string, recording: string): Promise<Moved | null> {
  const manifestBytes = await store.read(posix.join(dir, MANIFEST));
  if (!manifestBytes) throw new Error(`${store.name}: no ${posix.join(dir, MANIFEST)}`);
  const manifest = JSON.parse(new TextDecoder().decode(manifestBytes)) as Manifest;
  if (manifest.heights || manifest.formatVersion !== FROM_VERSION) return null;
  const headerBytes = await store.read(posix.join(dir, manifest.header.file));
  if (!headerBytes) throw new Error(`${store.name}: no ${posix.join(dir, manifest.header.file)}`);
  const header = decodeHeader(headerBytes);
  const heights = await storeHeights(store, header.base, manifest.encoding);
  const newHeader = await compressorNamed(manifest.compressor).compress(
    encodeHeader({ ...header, base: withoutHeights(header.base) }),
  );
  const headerFile = HEADER_FILE + suffixOf(manifest.encoding);
  await store.write(posix.join(dir, headerFile), newHeader, true);
  if (!(await store.has(posix.join(dir, BACKUP_MANIFEST))))
    await store.write(posix.join(dir, BACKUP_MANIFEST), manifestBytes, false);
  const moved = json({
    ...manifest,
    formatVersion: TO_VERSION,
    header: { file: headerFile, bytes: newHeader.length, sha256: sha256Hex(newHeader) },
    heights: sharedHeights(heights, dir),
  });
  await store.write(posix.join(dir, MANIFEST), moved, false);
  const inRecording = (name: string) => posix.relative(recording, posix.join(dir, name));
  return {
    files: [
      fileEntry(inRecording(headerFile), newHeader),
      fileEntry(inRecording(BACKUP_MANIFEST), manifestBytes),
      fileEntry(inRecording(MANIFEST), moved),
    ],
    content: heightEntries(heights),
  };
}

/** The publish manifest with the files and content the move wrote. */
export function withMoved(old: PublishedManifest, moved: Moved[]): PublishedManifest {
  const files = new Map(old.files.map((f) => [f.path, f]));
  const content = new Map(old.content.map((c) => [c.path, c]));
  for (const m of moved) {
    for (const f of m.files) files.set(f.path, f);
    for (const c of m.content) content.set(c.path, c);
  }
  return buildManifest({
    key: old.key,
    replay: old.replay,
    summary: old.summary,
    files: [...files.values()],
    content: [...content.values()],
  });
}

/** Moves the published recording at `recording` (relative to the store's root); whether it did. */
export async function migrateHeights(store: Store, recording: string): Promise<boolean> {
  const moved: Moved[] = [];
  for (const dir of await tierFolders(store, recording)) {
    const tier = await moveTier(store, dir, recording);
    if (tier) moved.push(tier);
  }
  if (moved.length === 0) return false;
  const path = posix.join(recording, PUBLISH_MANIFEST);
  const published = await readJson<PublishedManifest>(store, path);
  if (published) await store.write(path, json(withMoved(published, moved)), false);
  return true;
}

/** Puts back the manifests the move kept (and names them in the publish manifest); whether
 * there were any. The new files stay: the old manifests do not name them. */
export async function rollBack(store: Store, recording: string): Promise<boolean> {
  const files: FileEntry[] = [];
  for (const dir of await tierFolders(store, recording)) {
    const kept = await store.read(posix.join(dir, BACKUP_MANIFEST));
    if (!kept) continue;
    await store.write(posix.join(dir, MANIFEST), kept, false);
    files.push(fileEntry(posix.relative(recording, posix.join(dir, MANIFEST)), kept));
  }
  if (files.length === 0) return false;
  const path = posix.join(recording, PUBLISH_MANIFEST);
  const published = await readJson<PublishedManifest>(store, path);
  if (published)
    await store.write(path, json(withMoved(published, [{ files, content: [] }])), false);
  return true;
}

/** The published recordings the store's replay index lists (replays/index.json). */
export async function indexedRecordings(store: Store): Promise<string[]> {
  const index = await readJson<{ replays: { rec: string }[] }>(store, "replays/index.json");
  if (!index) throw new Error(`${store.name}: no replays/index.json`);
  return index.replays.map((e) => posix.normalize(posix.join("replays", e.rec)).replace(/\/$/, ""));
}

// The recordings of these replays among `all` (indexedRecordings'); an error names a replay
// that has none.
export function recordingsOf(all: string[], replays: string[]): string[] {
  return replays.flatMap((id) => {
    const found = all.filter((r) => r.startsWith(`recordings/${id}/`));
    if (found.length === 0) throw new Error(`no published recording of replay ${id}`);
    return found;
  });
}
