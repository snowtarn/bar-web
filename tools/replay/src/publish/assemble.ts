// Completes a staged replay and puts it in place. The stage is the full tier's
// recording directory (with thumbnail.png and the side files); the other tiers'
// recording directories are moved into it. The tiers get the asset list and the side
// files, the assets, their texture previews and the map's height files go into the shared
// content folder, the publish manifest is written, and the stage is renamed to its key's
// folder in one step (so a key
// folder is either not there or finished). Other tiers nest inside the full one: a
// scan for recordings (the index's generator) stops at the first manifest.json it finds.
// The replay's folders under other keys are removed: an out root holds one version of it.
import { readFileSync } from "node:fs";
import { copyFile, mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { dirname, join, posix } from "node:path";
import { INDEX_VERSION } from "../../../../renderer/ts/stream/src/format7/index-file.ts";
import { replayIdentity } from "../encode/identity.ts";
import type { ReplayIdentity } from "../encode/write.ts";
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
import { currentKey, defaultOptions, keyPath, options7, type PublishKey } from "./key.ts";
import { PHONE_MANIFEST, phoneAssetSet, placePhoneManifest, readPhoneSet } from "./phone.ts";
import { storePreviews } from "./previews.ts";
import {
  buildManifest,
  PUBLISH_MANIFEST,
  type PublishedManifest,
  tierDir,
} from "./publish-manifest.ts";
import { manifestIn, type StoredManifest, storedManifest } from "./recording-manifest.ts";
import { FolderStore } from "./store.ts";
import { type Stats, summarise } from "./summary.ts";
import { removeOtherVersions } from "./versions.ts";

export interface AssembleOptions {
  stage: string; // the full recording directory, with thumbnail.png
  tierDirs: Record<string, string>; // other tiers' recording directories, moved into the stage
  root: string; // the out root
  replayFile: string;
  sources: ContentSources;
  leaveOut: string[]; // asset groups not published (ground)
}

const SIDE_FILES = ["stats.json", "cameras.json"];

async function readJson<T>(path: string): Promise<T> {
  return JSON.parse(await readFile(path, "utf8")) as T;
}

const exists = (path: string) =>
  stat(path).then(
    () => true,
    () => false,
  );

/** The key of what is staged: its format, and the options it was encoded with. */
export function keyOfStaged(replay: ReplayIdentity, m: StoredManifest): PublishKey {
  if (m.formatVersion === INDEX_VERSION)
    return currentKey(replay, options7(m.compressor), INDEX_VERSION);
  return currentKey(replay, defaultOptions(m.compressor));
}

/** The recording must be what the key says: the tool's formats, not an older recording's. */
export function checkRecording(key: PublishKey, m: StoredManifest): void {
  if (m.replay.id !== key.replay) throw new Error(`recording of ${m.replay.id}, not ${key.replay}`);
  if (m.formatVersion !== key.formatVersion || m.interfaceVersion !== key.interfaceVersion)
    throw new Error(
      `recording is format ${m.formatVersion}, interface ${m.interfaceVersion}; the key says ${key.formatVersion}, ${key.interfaceVersion}`,
    );
}

// Each other tier's directory goes into the stage (already there after an interrupted run).
async function nestTiers(o: AssembleOptions) {
  for (const [tier, dir] of Object.entries(o.tierDirs)) {
    const inside = join(o.stage, tier);
    if (await exists(dir)) await rename(dir, inside);
    else if (!(await exists(inside))) throw new Error(`tier ${tier}: no recording at ${dir}`);
  }
}

async function completeTiers(o: AssembleOptions) {
  const set = withoutGroups(await readAssets(o.stage), o.leaveOut);
  await attachAssets(o.stage, set);
  const tierDirs = Object.keys(o.tierDirs).map((tier) => join(o.stage, tier));
  for (const dir of tierDirs) {
    for (const f of SIDE_FILES) await copyFile(join(o.stage, f), join(dir, f));
    await attachAssets(dir, set);
  }
  const phone = (await exists(join(o.stage, PHONE_MANIFEST)))
    ? join(o.stage, PHONE_MANIFEST)
    : null;
  await placePhoneManifest(phone, phone ? tierDirs : [o.stage, ...tierDirs]);
  return set;
}

// Each tier's height files into the content folder, named from where the tier will be.
async function shareTierHeights(o: AssembleOptions, key: PublishKey): Promise<ContentEntry[]> {
  const entries = new Map<string, ContentEntry>();
  for (const tier of ["full", ...Object.keys(o.tierDirs)]) {
    const dir = tier === "full" ? o.stage : join(o.stage, tier);
    const recording = posix.join(keyPath(key), tierDir(tier));
    for (const e of await shareHeights(dir, o.root, recording)) entries.set(e.path, e);
  }
  return [...entries.values()];
}

export interface Assembled {
  path: string; // the key's folder under the root
  manifest: PublishedManifest;
  added: ContentEntry[]; // content files new to the folder
}

export async function assemble(o: AssembleOptions): Promise<Assembled> {
  const identity = replayIdentity(o.replayFile);
  const staged = await storedManifest(o.stage);
  const key = keyOfStaged(identity, staged);
  checkRecording(key, staged);
  await nestTiers(o);
  const set = await completeTiers(o);
  const heights = await shareTierHeights(o, key);
  const phone = await readPhoneSet(o.stage);
  const published = await publishContent(set, o.sources, o.root);
  const extra = phone
    ? await publishContent(phoneAssetSet(phone), o.sources, o.root)
    : { entries: [], added: [] };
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
