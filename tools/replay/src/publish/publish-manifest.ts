// The publish manifest (`publish.json` in the key's folder; the folder's own
// `manifest.json` is the recording's): the key, every file of the key's folder
// and of the content folder the replay uses, with size and hash, and the numbers the
// index shows. It holds no time and no path of this machine: the same replay and
// options give the same bytes.
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ContentEntry } from "./assets.ts";
import { type FileEntry, listFiles } from "./files.ts";
import type { PublishKey } from "./key.ts";
import type { ReplaySummary } from "./summary.ts";

export const PUBLISHED_FORMAT = "bar-published-replay";
export const PUBLISH_MANIFEST = "publish.json";
export const THUMBNAIL = "thumbnail.png";

export interface RecordingBytes {
  stream: number; // the start file, the world files and the chunks
  tracks: number; // 0: what was in files of its own is in the chunks
  other: number; // the recording's manifest, assets.json, stats.json, cameras.json
}

export interface PublishedManifest {
  format: typeof PUBLISHED_FORMAT;
  layoutVersion: number;
  key: PublishKey;
  replay: { id: string; fileName: string; sha256: string; map: string };
  tiers: { full: "./" }; // the recording's directory, relative to the key's folder
  thumbnail: string;
  summary: ReplaySummary;
  files: FileEntry[]; // under the key's folder, this file excluded
  content: ContentEntry[]; // under content/ (shared with other replays)
  totals: {
    files: number;
    bytes: number;
    byTier: { full: RecordingBytes };
    thumbnail: number;
    content: { files: number; bytes: number };
  };
}

const sum = (entries: { bytes: number }[]) => entries.reduce((n, e) => n + e.bytes, 0);

const isStream = ({ path }: FileEntry) => /^(chunks\/|worlds\/|start\.bin)/.test(path);

export function recordingBytes(files: FileEntry[]): RecordingBytes {
  const own = files.filter((f) => f.path !== THUMBNAIL);
  const stream = sum(own.filter(isStream));
  return { stream, tracks: 0, other: sum(own) - stream };
}

export interface ManifestInput {
  key: PublishKey;
  replay: PublishedManifest["replay"];
  summary: ReplaySummary;
  files: FileEntry[];
  content: ContentEntry[];
}

export function buildManifest(input: ManifestInput): PublishedManifest {
  const byPath = (a: { path: string }, b: { path: string }) => (a.path < b.path ? -1 : 1);
  const files = [...input.files].sort(byPath);
  const content = [...input.content].sort(byPath);
  return {
    format: PUBLISHED_FORMAT,
    layoutVersion: input.key.layoutVersion,
    key: input.key,
    replay: input.replay,
    tiers: { full: "./" },
    thumbnail: THUMBNAIL,
    summary: input.summary,
    files,
    content,
    totals: {
      files: files.length,
      bytes: sum(files),
      byTier: { full: recordingBytes(files) },
      thumbnail: files.find((f) => f.path === THUMBNAIL)?.bytes ?? 0,
      content: { files: content.length, bytes: sum(content) },
    },
  };
}

/** A published key folder's publish.json. */
export async function readPublished(keyDir: string): Promise<PublishedManifest> {
  return JSON.parse(await readFile(join(keyDir, PUBLISH_MANIFEST), "utf8")) as PublishedManifest;
}

/** Writes `old`'s publish.json again for the folder's files as they are now, with `content`. */
export async function rewritePublished(
  keyDir: string,
  old: PublishedManifest,
  content = old.content,
): Promise<void> {
  const manifest = buildManifest({
    key: old.key,
    replay: old.replay,
    summary: old.summary,
    files: await listFiles(keyDir, (p) => p === PUBLISH_MANIFEST),
    content,
  });
  await writeFile(join(keyDir, PUBLISH_MANIFEST), `${JSON.stringify(manifest, null, 1)}\n`);
}
