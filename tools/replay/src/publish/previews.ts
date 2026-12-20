// Texture previews in an out root's or a bucket's content folder (renderer/ts/assets
// previews.ts, docs/pipeline.md "Texture previews"): each made once, from its texture there,
// for every texture of an asset set that has one. A published recording names them among its
// publish manifest's content, as the files it uses.
import { posix } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { ddsBytesUpTo } from "../../../../renderer/ts/assets/src/dds.ts";
import { PREVIEW_SIZE, previewUrl } from "../../../../renderer/ts/assets/src/previews.ts";
import { sha256Hex } from "../common/hash.ts";
import type { AssetSet } from "../encode/asset-set.ts";
import type { ContentEntry } from "./assets.ts";
import { buildManifest, PUBLISH_MANIFEST, type PublishedManifest } from "./publish-manifest.ts";
import type { Store } from "./store.ts";

/** The group previews are in among a publish manifest's content. */
export const PREVIEWS_GROUP = "previews";

/**
 * The preview of a DDS file (its bytes, not gzipped): its levels from PREVIEW_SIZE down; a
 * file that is not a plain 2D DDS texture is its own preview, so that every entry previewUrl
 * names has one.
 */
export function previewOf(dds: Uint8Array): Uint8Array {
  try {
    return ddsBytesUpTo(dds, PREVIEW_SIZE);
  } catch {
    return dds;
  }
}

const isGzip = (bytes: Uint8Array) => bytes[0] === 0x1f && bytes[1] === 0x8b;

async function readJson<T>(store: Store, path: string): Promise<T | null> {
  const bytes = await store.read(path);
  return bytes && (JSON.parse(new TextDecoder().decode(bytes)) as T);
}

// The preview at `url` (in the content folder) as stored, made from `source`'s file unless there.
async function previewStored(store: Store, url: string, source: string): Promise<Uint8Array> {
  const path = posix.join("content", url);
  const stored = await store.read(path);
  if (stored) return stored;
  const original = await store.read(posix.join("content", source));
  if (!original) throw new Error(`${store.name}: no content/${source} to make its preview of`);
  const dds = isGzip(original) ? new Uint8Array(gunzipSync(original)) : original;
  const made = new Uint8Array(gzipSync(previewOf(dds), { level: 9 }));
  await store.write(path, made, true);
  return made;
}

/** The previews of `set`'s textures, made in the store's content folder where missing: their content entries. */
export async function storePreviews(store: Store, set: AssetSet): Promise<ContentEntry[]> {
  const entries: ContentEntry[] = [];
  for (const file of set.files) {
    const url = previewUrl(file);
    if (!url) continue;
    const stored = await previewStored(store, url, file.url);
    entries.push({
      path: url,
      bytes: stored.length,
      sha256: sha256Hex(stored),
      group: PREVIEWS_GROUP,
    });
  }
  return entries;
}

/** The publish manifest naming `entries` among its content too. */
export function withContent(old: PublishedManifest, entries: ContentEntry[]): PublishedManifest {
  const content = new Map(old.content.map((c) => [c.path, c]));
  for (const e of entries) content.set(e.path, e);
  return buildManifest({
    key: old.key,
    replay: old.replay,
    summary: old.summary,
    files: old.files,
    content: [...content.values()],
  });
}

/**
 * The previews of the textures the recording at `recording` (relative to the store's root)
 * lists, made where missing, and named in its publish manifest if it has one; how many it
 * newly names there.
 */
export async function addPreviews(store: Store, recording: string): Promise<number> {
  const set = await readJson<AssetSet>(store, posix.join(recording, "assets.json"));
  if (!set) throw new Error(`${store.name}: no ${posix.join(recording, "assets.json")}`);
  const entries = await storePreviews(store, set);
  const path = posix.join(recording, PUBLISH_MANIFEST);
  const published = await readJson<PublishedManifest>(store, path);
  if (!published) return 0;
  const named = new Set(published.content.map((c) => c.path));
  const added = entries.filter((e) => !named.has(e.path)).length;
  if (added > 0) {
    const json = `${JSON.stringify(withContent(published, entries), null, 1)}\n`;
    await store.write(path, new TextEncoder().encode(json), false);
  }
  return added;
}
