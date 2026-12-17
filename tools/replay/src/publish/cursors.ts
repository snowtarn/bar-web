// The players' cursors and clicks as a side track of a published replay
// (pages/player/data/track.mjs): decoded from the replay file by the
// page's own decoder (shared/replay-messages.mjs, which the engine viewer runs in the
// page), written into every tier's folder as cursors/index.json and one Brotli
// part per 64 s of game time; publish.json is written again with the new files.
// No other file of the folder changes, so a replay published before gains the
// track by this step alone.
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { brotliCompressSync, constants, gunzipSync } from "node:zlib";
import {
  type ReplayMessages,
  replayMessages,
} from "../../../../pages/player/data/replay-messages.mjs";
import {
  buildTrack,
  encodePart,
  INDEX_FILE,
  TRACK_DIR,
  type TrackIndex,
} from "../../../../pages/player/data/track.mjs";
import { sha256Hex } from "../common/hash.ts";
import { readPublished, rewritePublished } from "./publish-manifest.ts";

const BROTLI_QUALITY = 9; // as the recording's own files

function compress(bytes: Uint8Array): Buffer {
  return brotliCompressSync(bytes, {
    params: { [constants.BROTLI_PARAM_QUALITY]: BROTLI_QUALITY },
  });
}

/** Writes the track into `dir` (a recording's folder), replacing any there; returns its index. */
export async function writeCursorTrack(
  messages: ReplayMessages,
  lastFrame: number,
  dir: string,
): Promise<TrackIndex> {
  const { index, parts } = buildTrack(messages, lastFrame);
  await rm(join(dir, TRACK_DIR), { recursive: true, force: true });
  await mkdir(join(dir, TRACK_DIR), { recursive: true });
  for (const [k, part] of parts.entries()) {
    const stored = compress(encodePart(part));
    const entry = index.parts[k] as TrackIndex["parts"][number];
    await writeFile(join(dir, entry.file), stored);
    entry.bytes = stored.length;
    entry.sha256 = sha256Hex(stored);
  }
  await writeFile(join(dir, INDEX_FILE), `${JSON.stringify(index)}\n`);
  return index;
}

async function lastFrameOf(recording: string): Promise<number> {
  const manifest = JSON.parse(await readFile(join(recording, "manifest.json"), "utf8"));
  return manifest.frames.last;
}

/** Adds the track to every tier of a published key's folder and writes its publish.json again. */
export async function addCursors(keyDir: string, replayFile: string): Promise<TrackIndex[]> {
  const old = await readPublished(keyDir);
  const messages = replayMessages(gunzipSync(await readFile(replayFile)));
  const written: TrackIndex[] = [];
  for (const tier of Object.values(old.tiers)) {
    const dir = join(keyDir, tier);
    written.push(await writeCursorTrack(messages, await lastFrameOf(dir), dir));
  }
  await rewritePublished(keyDir, old);
  return written;
}
