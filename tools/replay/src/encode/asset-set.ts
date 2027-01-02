// The files a recording-only viewer reads besides the recording, by content
// hash: the models and textures of the unit and feature definitions the
// recording uses (assets.ts), the units' pictures and icons, BAR's English
// names, and the map's files (its SMF for the minimap; with "ground" its tiles
// and ground textures). Game files are found in the game's rapid package and
// stay where BAR's pool keeps them (pool/xx/<md5>.gz); the map's files are put,
// gzipped, into a store named by their SHA-256 (sha256/xx/<hash>.gz). A viewer
// fetches each file by its entry, so nothing else of the game is downloaded.
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import {
  packageOf,
  packagePath,
  parseSdp,
  poolPath,
  VERSIONS_PATH,
} from "../../../../pages/player/data/rapid.mjs";
import { ddsBytesUpTo, readS3o, readSmf } from "../../../../renderer/ts/assets/src/index.ts";
import {
  DECAL_ATLAS,
  DECAL_ATLAS_TABLE,
  DECAL_NORMALS,
} from "../../../../renderer/ts/scene/src/effects/craters.ts";
import { modelPaths, texturePaths } from "../../../../renderer/ts/scene/src/models/model-loader.ts";
import {
  PLATE_ATLAS,
  PLATE_ATLAS_TABLE,
} from "../../../../renderer/ts/scene/src/overlays/ground-plates.ts";
import {
  GROUND_NAME_BYTES,
  GroundRecord,
} from "../../../../renderer/ts/scene/src/reader/render-interface.generated.ts";
import { HeaderField } from "../../../../renderer/ts/stream/src/block/block-layout.ts";
import { storeUrl } from "../textures/store.ts";
import { type AssetUse, UseCollector, type UsedFrame, type UsedRecording } from "./assets.ts";
import { cString, tableAt } from "./block-tables.ts";
import { DecodedRecording } from "./decoded.ts";
import { FileSource } from "./file-source.ts";
import { projectileModels } from "./projectile-use.ts";
import { rawFileStream } from "./raw-file.ts";
import { Recording } from "./recording.ts";
import { soundFiles } from "./sound-use.ts";

export const LANGUAGE_FILE = "language/en/units.json";

/** The map archive's settings: the viewer's sky (its fog colour) and metal read it. */
export const MAPINFO_FILE = "mapinfo.lua";

export interface AssetEntry {
  path: string; // as the engine's file system names it, lower case
  url: string; // relative to the content base
  bytes: number; // as stored (gzip)
  group: string; // models (units' and features'), interface, map, ground, sounds, effects
  plays?: number; // (sounds) how often the recording plays it: a viewer preloads the commonest
}

export interface AssetSet {
  game: string;
  map: string;
  files: AssetEntry[];
}

// Where the ground record's texture names are (each GROUND_NAME_BYTES long).
const GROUND_NAMES = [
  GroundRecord.detailTex,
  GroundRecord.splatDistrTex,
  ...[0, 1, 2, 3].map((i) => GroundRecord.splatDetailNormalTex + i * GROUND_NAME_BYTES),
  GroundRecord.blendNormalsTex,
  GroundRecord.specularTex,
];

// The names a recording's block holds that lead to files: its map's SMF file,
// the ground record's textures, the icon types' bitmaps of the unit definitions used.
export function blockNames(block: Uint8Array, unitDefs: number[]) {
  const view = new DataView(block.buffer, block.byteOffset);
  const at = (field: number) => view.getUint32(field, true);
  const string = (offset: number, n: number) => cString(block.subarray(offset, offset + n));
  const map = at(HeaderField.mapInfoOffset);
  const ground = at(HeaderField.groundOffset);
  const groundNames =
    ground === 0 ? [] : GROUND_NAMES.map((o) => string(ground + o, GROUND_NAME_BYTES));
  const defs = tableAt(view, at(HeaderField.unitDefsOffset));
  const icons = tableAt(view, at(HeaderField.iconTypesOffset));
  const bitmaps = new Set<string>();
  for (const id of unitDefs) {
    if (id >= defs.count) continue;
    const type = view.getUint32(defs.recordAt(id) + 24, true);
    if (type < icons.count) bitmaps.add(string(icons.recordAt(type) + 64, 64));
  }
  return {
    mapFile: string(map + 128, 128),
    ground: groundNames.filter(Boolean),
    icons: [...bitmaps].filter(Boolean),
  };
}

// Pictures of the unit definitions used, from the definitions' names (the details track).
function pictures(recording: UsedRecording, unitDefs: number[]): string[] {
  const used = new Set(unitDefs);
  return recording.defNames
    .filter((d) => used.has(d.def))
    .map((d) => cString(d.bytes.subarray(192, 320)))
    .filter(Boolean);
}

// A projectile model's file in the game and its textures (the S3O names
// them; weapon definitions do not), lower case; none if the game lacks it.
async function modelFiles(
  model: string,
  inGame: Map<string, string>,
  content: string,
): Promise<string[]> {
  const path = modelPaths(model)
    .map((p) => p.toLowerCase())
    .find((p) => inGame.has(p));
  if (!path) return [];
  const bytes = gunzipSync(await readFile(join(content, poolPath(inGame.get(path) as string))));
  const textures = readS3o(new Uint8Array(bytes)).textures.filter(Boolean);
  return [path, ...textures.map((t) => (texturePaths(t)[0] as string).toLowerCase())];
}

class Store {
  readonly dir: string;
  constructor(dir: string) {
    this.dir = dir;
  }

  // A file's bytes put under their hash; its entry.
  put(path: string, bytes: Uint8Array, group: string): AssetEntry {
    const url = storeUrl(bytes);
    const file = join(this.dir, url);
    if (!existsSync(file)) {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, gzipSync(bytes, { level: 9 }));
    }
    return { path, url, bytes: readFileSync(file).length, group };
  }
}

// The map's files (an extracted copy: its files and files.txt), by lower-case path.
function mapFiles(dir: string): Map<string, string> {
  const listing = readFileSync(join(dir, "files.txt"), "utf8").split("\n").filter(Boolean);
  return new Map(listing.map((p) => [p.toLowerCase(), join(dir, p)]));
}

// The game's files by lower-case path: their md5 in BAR's pool.
async function gameFiles(o: AssetOptions): Promise<Map<string, string>> {
  const versions = gunzipSync(await readFile(join(o.content, VERSIONS_PATH))).toString();
  const sdp = parseSdp(
    gunzipSync(await readFile(join(o.content, packagePath(packageOf(versions, o.game))))),
  );
  return new Map<string, string>(
    sdp.map((f: { name: string; md5: string }) => [f.name.toLowerCase(), f.md5]),
  );
}

// The map group's files: the SMF file and the archive's mapinfo.lua.
export function mapPaths(mapFile: string): string[] {
  return [mapFile, MAPINFO_FILE];
}

// The map's file, its tile files and its ground textures, as the asset set names them.
export function groundPaths(block: Uint8Array, inMap: Map<string, string>): string[] {
  const names = blockNames(block, []);
  const paths = [names.mapFile];
  const smf = inMap.get(names.mapFile.toLowerCase());
  if (smf)
    for (const tile of readSmf(new Uint8Array(readFileSync(smf))).tileFiles)
      paths.push(`maps/${tile.name}`);
  return [...paths, ...names.ground];
}

export interface AssetOptions {
  content: string; // BAR's content directory (rapid/, packages/, pool/)
  game: string;
  mapDir: string; // the map archive extracted (common/maps.ts)
  store: string; // where the map's files are put by hash
  follow?: boolean; // the raw file is still being recorded (raw-file.ts)
  // Called with the set of what the first frame uses (the map, its ground, the units and
  // features there at the start) while the engine still records, so that work on those
  // files can start early (replay publish: phone textures).
  onStart?: (set: AssetSet) => void;
}

// Where the files come from: the game's pool, the map archive, and the store for the latter.
interface Sources {
  inGame: Map<string, string>;
  inMap: Map<string, string>;
  store: Store;
  o: AssetOptions;
}

// The set of the files `use` (of the frames read so far) needs. The map's own files are put
// into the store (gzip level 9 of a map's tiles takes seconds: done at the first frame, it
// does not come after the engine).
async function listOf(recording: UsedRecording, use: AssetUse, s: Sources): Promise<AssetSet> {
  const { inGame, inMap, store, o } = s;
  const start = recording.start as NonNullable<UsedRecording["start"]>;
  const names = blockNames(start.replay.block, use.unitDefs);
  const files = new Map<string, AssetEntry>();
  const add = (path: string, group: string) => {
    const lower = path.toLowerCase();
    if (files.has(lower)) return;
    const md5 = inGame.get(lower);
    if (md5) {
      const url = poolPath(md5);
      files.set(lower, {
        path: lower,
        url,
        bytes: readFileSync(join(o.content, url)).length,
        group,
      });
      return;
    }
    const local = inMap.get(lower);
    if (local) files.set(lower, store.put(lower, readFileSync(local), group));
  };
  for (const path of use.files.keys()) add(path, "models");
  for (const p of pictures(recording, use.unitDefs)) add(p, "interface");
  for (const p of names.icons) add(p, "interface");
  add(LANGUAGE_FILE, "interface");
  const [mapFile, ...ground] = groundPaths(start.replay.block, inMap);
  for (const p of mapPaths(mapFile as string)) add(p, "map");
  for (const p of ground) add(p, "ground");
  for (const model of projectileModels(start.replay.block, use.shots))
    for (const p of await modelFiles(model, inGame, o.content)) add(p, "models");
  add(DECAL_ATLAS_TABLE, "effects");
  add(PLATE_ATLAS_TABLE, "effects");
  for (const atlas of [DECAL_ATLAS, DECAL_NORMALS, PLATE_ATLAS]) addAtlas(atlas, files, s);
  for (const sound of soundFiles(start.replay.block, use.soundPlays)) {
    add(sound.file, "sounds");
    const entry = files.get(sound.file);
    if (entry?.group === "sounds") entry.plays = sound.plays;
  }
  return {
    game: o.game,
    map: names.mapFile,
    files: [...files.values()].sort((a, b) => a.path.localeCompare(b.path)),
  };
}

/** The decal atlases' largest level kept (pages/player/viewer/model-assets.mjs DECAL_ATLAS_SIZE). */
export const DECAL_ATLAS_SIZE = 1024;

// One of BAR's decal atlases (the craters' are 4096 texels a side, 13 and 7.5 MB gzipped, the
// ground plates' 2048) as its levels from DECAL_ATLAS_SIZE down, the ones the pages draw with.
function addAtlas(path: string, files: Map<string, AssetEntry>, s: Sources): void {
  const md5 = s.inGame.get(path);
  if (!md5 || files.has(path)) return;
  const atlas = gunzipSync(readFileSync(join(s.o.content, poolPath(md5))));
  const kept = ddsBytesUpTo(new Uint8Array(atlas), DECAL_ATLAS_SIZE);
  files.set(path, s.store.put(path, kept, "effects"));
}

type Played = UsedRecording & { frames: (follow?: boolean) => AsyncIterable<UsedFrame> };

/** The recording at `path`: an encoded one's folder, or a raw file. */
function opened(path: string): Played {
  if (statSync(path, { throwIfNoEntry: false })?.isDirectory())
    return new DecodedRecording(new FileSource(path));
  const raw = new Recording();
  return {
    get start() {
      return raw.start;
    },
    defNames: raw.defNames,
    frames: (follow) => raw.frames(rawFileStream(path, follow)),
  };
}

export async function assetSet(path: string, o: AssetOptions): Promise<AssetSet> {
  const recording = opened(path);
  const collector = new UseCollector();
  const sources = {
    inGame: await gameFiles(o),
    inMap: mapFiles(o.mapDir),
    store: new Store(o.store),
    o,
  };
  let started = false;
  for await (const f of recording.frames(o.follow)) {
    collector.add(f);
    if (!started && recording.start) {
      const early = await listOf(recording, collector.result(recording), sources);
      o.onStart?.(early);
      started = true;
    }
  }
  if (!recording.start) throw new Error(`${path}: no frames`);
  return listOf(recording, collector.result(recording), sources);
}
