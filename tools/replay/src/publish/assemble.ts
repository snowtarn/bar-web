// Completes a staged replay and puts it in place. The stage is the recording's directory with
// thumbnail.png and the side files. It gets the asset list, the assets, their texture previews
// and the map's height files go into the shared content folder, the publish manifest is
// written, and the stage is renamed to its key's folder in one step (so a key folder is either
// not there or finished).
// The replay's folders under other keys are removed: an out root holds one version of it.
import { readFileSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { Index } from "../../../../renderer/ts/stream/src/format7/index-file.ts";
import { replayIdentity } from "../encode/replay-identity.ts";
import {
  attachAssets,
  type ContentEntry,
  type ContentSources,
  publishContent,
  readAssets,
  withoutGroups,
} from "./assets.ts";
import { replayTimes } from "./demo-header.ts";
import { listFiles } from "./files.ts";
import { shareHeights } from "./heights.ts";
import { keyFor, keyPath, type PublishKey } from "./key.ts";
import { ensurePhoneManifest, phoneAssetSet } from "./phone.ts";
import { storePreviews } from "./previews.ts";
import { buildManifest, PUBLISH_MANIFEST, type PublishedManifest } from "./publish-manifest.ts";
import { manifestIn, storedManifest } from "./recording-manifest.ts";
import { FolderStore } from "./store.ts";
import { type Stats, summarise } from "./summary.ts";
import { removeOtherVersions } from "./versions.ts";

export interface AssembleOptions {
  stage: string; // the recording's directory, with thumbnail.png
  root: string; // the out root
  replayFile: string;
  sources: ContentSources;
  leaveOut: string[]; // asset groups not published (ground)
}

async function readJson<T>(path: string): Promise<T> {
  return JSON.parse(await readFile(path, "utf8")) as T;
}

/** The recording must be what the key says: the tool's format, not an older recording's. */
export function checkRecording(key: PublishKey, m: Index): void {
  if (m.replay.id !== key.replay) throw new Error(`recording of ${m.replay.id}, not ${key.replay}`);
  if (m.formatVersion !== key.formatVersion || m.interfaceVersion !== key.interfaceVersion)
    throw new Error(
      `recording is format ${m.formatVersion}, interface ${m.interfaceVersion}; the key says ${key.formatVersion}, ${key.interfaceVersion}`,
    );
}

export interface Assembled {
  path: string; // the key's folder under the root
  manifest: PublishedManifest;
  added: ContentEntry[]; // content files new to the folder
}

export async function assemble(o: AssembleOptions): Promise<Assembled> {
  const identity = replayIdentity(o.replayFile);
  const staged = await storedManifest(o.stage);
  const key = keyFor(identity, staged.compressor);
  checkRecording(key, staged);
  const set = withoutGroups(await readAssets(o.stage), o.leaveOut);
  await attachAssets(o.stage, set);
  const heights = await shareHeights(o.stage, o.root, keyPath(key));
  const phone = await ensurePhoneManifest(o.stage);
  const published = await publishContent(set, o.sources, o.root);
  const extra = await publishContent(phoneAssetSet(phone), o.sources, o.root);
  const previews = await storePreviews(new FolderStore(o.root), set);
  const entries = [...published.entries, ...extra.entries, ...heights, ...previews];
  const added = [...published.added, ...extra.added];
  const recording = await manifestIn(o.stage);
  const stats = await readJson<Stats>(join(o.stage, "stats.json"));
  const times = replayTimes(readFileSync(o.replayFile));
  const manifest = buildManifest({
    key,
    replay: {
      id: identity.id,
      fileName: identity.fileName,
      sha256: identity.sha256,
      map: identity.map,
    },
    summary: summarise(recording, stats, times.unixTime),
    files: await listFiles(o.stage, (p) => p === PUBLISH_MANIFEST),
    content: entries,
  });
  await writeFile(join(o.stage, PUBLISH_MANIFEST), `${JSON.stringify(manifest, null, 1)}\n`);
  const path = join(o.root, keyPath(key));
  await mkdir(dirname(path), { recursive: true });
  await rename(o.stage, path);
  await removeOtherVersions(o.root, identity.id, keyPath(key));
  return { path, manifest, added };
}
