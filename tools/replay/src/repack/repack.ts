// A replay published in format 6 as one published in format 7, for a replay that cannot be
// recorded again: the recording is written again from the published one (stream-game.ts), and
// every other file is carried over as it is. The published folder is the key's
// (docs/pipeline.md), in an out root of its own; the content files are those the old one names.
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  INDEX_VERSION,
  type Index,
} from "../../../../renderer/ts/stream/src/format7/index-file.ts";
import { FileSource } from "../encode/file-source.ts";
import { writeGame } from "../encode/format7/recording-writer.ts";
import { type FileEntry, listFiles, sha256File } from "../publish/files.ts";
import { keyPath, options7, type PublishKey } from "../publish/key.ts";
import {
  buildManifest,
  PUBLISH_MANIFEST,
  type PublishedManifest,
  readPublished,
} from "../publish/publish-manifest.ts";
import { RECORDING_7_VERSION } from "../publish/recording.ts";
import { changeManifest, storedManifest } from "../publish/recording-manifest.ts";
import { streamGame } from "./stream-game.ts";

/** The files that are the old recording itself, and its smaller tier's folder. */
const RECORDING = /^(chunks\/|thin\/|header\.|manifest\.)/;

/** The key the replay gets: its side files are the old ones, of their version. */
export function repackedKey(old: PublishKey): PublishKey {
  return {
    ...old,
    formatVersion: INDEX_VERSION,
    options: options7(old.options.compressor),
    recordingVersion: RECORDING_7_VERSION,
  };
}

/** Copies the files that stay, each checked against the old publish manifest. */
async function carryOver(files: FileEntry[], from: string, to: string): Promise<void> {
  for (const { path, sha256 } of files) {
    mkdirSync(dirname(join(to, path)), { recursive: true });
    cpSync(join(from, path), join(to, path));
    if ((await sha256File(join(to, path))) !== sha256)
      throw new Error(`${join(from, path)} is not the file that was published`);
  }
}

async function writePublished(dir: string, old: PublishedManifest, key: PublishKey) {
  const manifest = buildManifest({
    key,
    replay: old.replay,
    summary: old.summary,
    files: await listFiles(dir, (path) => path === PUBLISH_MANIFEST),
    content: old.content,
  });
  writeFileSync(join(dir, PUBLISH_MANIFEST), `${JSON.stringify(manifest, null, 1)}\n`);
  return manifest;
}

export interface Repacked {
  folder: string; // under the root
  index: Index;
  published: PublishedManifest;
}

/** @param from the published folder; the content files it names must be where it names them */
export async function repack(from: string, root: string, threads?: number): Promise<Repacked> {
  const old = await readPublished(from);
  const key = repackedKey(old.key);
  const folder = keyPath(key);
  const to = join(root, folder);
  if (existsSync(join(to, PUBLISH_MANIFEST))) throw new Error(`${to} is there already`);
  rmSync(to, { recursive: true, force: true });
  await carryOver(
    old.files.filter((f) => !RECORDING.test(f.path)),
    from,
    to,
  );
  const { compressor, replay, assets } = await storedManifest(from);
  const game = await streamGame(new FileSource(from));
  await writeGame(game, to, { compressor, threads }, replay);
  await changeManifest(to, { assets });
  const published = await writePublished(to, old, key);
  return { folder, index: (await storedManifest(to)) as Index, published };
}
