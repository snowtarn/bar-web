// A site's published recordings on disk (design section 2): finds them under
// <site>/recordings/, reads each one's manifest, stats.json and assets.json,
// and writes the index, the paged list (list.ts), the details and the thumbnails under
// <site>/replays/.
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";
import { gunzipSync } from "node:zlib";
import type { Manifest } from "../../../../renderer/ts/stream/src/format/manifest.ts";
import { mapSmf } from "../common/map-smf.ts";
import { PUBLISH_MANIFEST } from "../publish/publish-manifest.ts";
import { cardMapOfSmf, cardPath, drawCard } from "./card.ts";
import {
  type AssetList,
  buildIndex,
  detailsOf,
  type Index,
  type IndexEntry,
  indexEntry,
  type MapFiles,
  type Recording,
  type Stats,
} from "./entry.ts";
import { writeLocalList } from "./local-list.ts";
import { tagged } from "./tags.ts";
import { mapSlug, mapThumb, mapThumbPath, minimapFile } from "./thumbs.ts";

const isDirectory = async (path: string) => (await stat(path)).isDirectory(); // follows links

async function exists(path: string): Promise<boolean> {
  return stat(path).then(
    () => true,
    () => false,
  );
}

// Every directory under `dir` that holds a manifest.json (not looking inside those).
export async function findRecordingDirs(dir: string): Promise<string[]> {
  if (await exists(join(dir, "manifest.json"))) return [dir];
  const found: string[] = [];
  for (const name of (await readdir(dir)).sort()) {
    const path = join(dir, name);
    if (await isDirectory(path)) found.push(...(await findRecordingDirs(path)));
  }
  return found;
}

async function readJson<T>(path: string): Promise<T | null> {
  if (!(await exists(path))) return null;
  return JSON.parse(await readFile(path, "utf8")) as T;
}

// The game's start time from the recording's publish.json, if it has been published.
async function startedAt(dir: string): Promise<string | null> {
  const published = await readJson<{ summary?: { date?: string } }>(join(dir, PUBLISH_MANIFEST));
  return published?.summary?.date ?? null;
}

export async function readRecording(site: string, dir: string): Promise<Recording> {
  const manifest = await readJson<Manifest>(join(dir, "manifest.json"));
  if (!manifest) throw new Error(`no manifest in ${dir}`);
  return {
    dir: `${relative(site, dir).split(sep).join("/")}/`,
    manifest,
    stats: await readJson<Stats>(join(dir, "stats.json")),
    assets: manifest.assets ? await readJson<AssetList>(join(dir, manifest.assets.file)) : null,
    started: await startedAt(dir),
  };
}

// The map's thumbnail and minimap, each written once per map (a thumbnail of another
// definition has another name, so it is made anew); null without a content store.
async function writeMapFiles(
  rec: Recording,
  out: string,
  content: string | null,
): Promise<MapFiles | null> {
  const map = mapSmf(rec.assets?.files ?? []);
  if (!content || !map) return null;
  const slug = mapSlug(rec.manifest.replay.map);
  const files = { thumb: mapThumbPath(slug), minimap: `maps/${slug}.minimap.br` };
  const smf = async () => new Uint8Array(gunzipSync(await readFile(join(content, map.url))));
  await writeOnce(join(out, files.thumb), async () => mapThumb(await smf()));
  await writeOnce(join(out, files.minimap), async () => minimapFile(await smf()));
  return { ...files, minimapBytes: (await stat(join(out, files.minimap))).size };
}

// The replay's preview card, written once per replay; null without a content store.
async function writeCard(
  entry: IndexEntry,
  rec: Recording,
  out: string,
  content: string | null,
): Promise<string | null> {
  const map = mapSmf(rec.assets?.files ?? []);
  if (!content || !map) return null;
  const file = cardPath(entry.id);
  await writeOnce(join(out, file), async () => {
    const smf = new Uint8Array(gunzipSync(await readFile(join(content, map.url))));
    return drawCard(entry, cardMapOfSmf(smf));
  });
  return file;
}

async function writeOnce(path: string, make: () => Promise<Uint8Array>): Promise<void> {
  if (await exists(path)) return;
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, await make());
}

export interface IndexOptions {
  site: string;
  content: string | null; // the content store on disk, for thumbnails
  generated: string;
}

export async function writeSiteIndex({ site, content, generated }: IndexOptions): Promise<Index> {
  const out = join(site, "replays");
  await mkdir(out, { recursive: true });
  const entries = [];
  for (const dir of await findRecordingDirs(join(site, "recordings"))) {
    const rec = await readRecording(site, dir);
    const mapFiles = await writeMapFiles(rec, out, content);
    const entry = indexEntry(rec, mapFiles);
    const card = await writeCard(entry, rec, out, content);
    entries.push(tagged(card ? { ...entry, card } : entry));
    await writeFile(
      join(out, `${rec.manifest.replay.id}.json`),
      `${JSON.stringify(detailsOf(rec, mapFiles))}\n`,
    );
  }
  const index = buildIndex(entries, generated);
  await writeFile(join(out, "index.json"), `${JSON.stringify(index)}\n`);
  writeLocalList(out, entries, generated);
  return index;
}
