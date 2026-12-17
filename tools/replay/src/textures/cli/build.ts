// Makes a recording's phone texture set: every texture of its asset list
// (assets.json) that kinds.ts names, in each of its kind's formats and sizes,
// put into the store by hash; writes the manifest (phone-textures.json).
//
//   replay textures (--recording DIR | --list FILE --raw FILE --out FILE) --store DIR
//     [--content DIR] [--tools DIR] [--sizes full,half] [--kinds unit,tiles,...]
//     [--formats astc-8x8-unorm,...] [--quality -medium] [--out FILE]
//     [--cache DIR --cache-files DIR...] [--jobs N]
//
// --recording   the recording's directory (manifest.json, its header, assets.json)
// --list, --raw instead of a recording: an asset list (asset-set.ts --early: what the first
//               frame uses) and the raw recording whose first frame names the ground's textures;
//               made while the engine records, so that the recording's own set finds them in the cache
// --content     BAR's content folder (pool/) for the game's files (default $BAR_WEB_ROOT/data/content)
// --store       the content store (sha256/) of the map's files; the variants go there too
// --tools       the encoders' folder (default: texture-tools.ts, installed on first use)
// --out         the manifest (default: phone-textures.json in the recording's directory)
// --cache       textures made before, by what they were made from (cache.ts); new ones are added
// --cache-files where earlier textures' files are (a published content folder; repeatable)
// --jobs        encoding processes (default: one per core); the bytes do not depend on it
//
// Textures are made a few at a time (TEXTURES_AT_ONCE), each image cut into strips that the
// encoding processes encode at once; the manifest keeps the asset list's order.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import {
  type AssetEntry,
  type AssetList,
  originalHash,
  type PhoneSet,
  type PhoneTexture,
  type TextureFormat,
  type TextureKind,
  type TextureSize,
} from "../../../../../renderer/ts/assets/src/index.ts";
import { ExitError } from "../../common/exit-error.ts";
import { mapLimited } from "../../common/limited.ts";
import { mapSmf } from "../../common/map-smf.ts";
import { contentDir } from "../../common/workspace.ts";
import { cacheKey, TextureCache } from "../cache.ts";
import { DEFAULT_JOBS, EncodePool } from "../encode-pool.ts";
import type { Encoders } from "../encoders.ts";
import { kindOf, type Names, PLANS } from "../kinds.ts";
import { rawNames, recordingNames } from "../names.ts";
import { fileLevels, type Layers, tileLayers } from "../sources.ts";
import { put, readEntry } from "../store.ts";
import { ENCODERS, installedTextureTools } from "../texture-tools.ts";
import { makeVariants } from "../variants.ts";

const USAGE =
  "usage: replay textures (--recording DIR | --list FILE --raw FILE --out FILE) --store DIR [options]";

// Textures whose source images are held at once: enough to keep the encoding processes busy between
// one texture's last strips and the next one's first.
const TEXTURES_AT_ONCE = 2;

interface Options {
  list: string;
  names: () => Promise<Names>;
  content: string;
  store: string;
  enc: Encoders;
  sizes: TextureSize[];
  kinds: TextureKind[] | null;
  formats: TextureFormat[] | null;
  out: string;
  cache: TextureCache | null;
  jobs: number;
}

function options(args: string[]): Options {
  const { values } = parseArgs({
    args,
    options: {
      recording: { type: "string" },
      list: { type: "string" },
      raw: { type: "string" },
      content: { type: "string" },
      store: { type: "string" },
      tools: { type: "string" },
      sizes: { type: "string", default: "full,half" },
      kinds: { type: "string" },
      formats: { type: "string" },
      quality: { type: "string", default: "-medium" },
      out: { type: "string" },
      cache: { type: "string" },
      "cache-files": { type: "string", multiple: true },
      jobs: { type: "string" },
    },
  });
  const { recording, list, raw, store } = values;
  const content = values.content ?? contentDir();
  const out = values.out ?? (recording && join(recording, "phone-textures.json"));
  if (!(recording || (list && raw)) || !out || !store) throw new ExitError(USAGE);
  const tools = values.tools ?? installedTextureTools();
  return {
    list: recording ? join(recording, "assets.json") : (list as string),
    names: recording ? async () => recordingNames(recording) : () => rawNames(raw as string),
    content,
    store,
    enc: { tools, astcQuality: values.quality as string },
    sizes: (values.sizes as string).split(",") as TextureSize[],
    kinds: values.kinds ? (values.kinds.split(",") as TextureKind[]) : null,
    formats: values.formats ? (values.formats.split(",") as TextureFormat[]) : null,
    out,
    cache: values.cache ? new TextureCache(values.cache, values["cache-files"] ?? []) : null,
    jobs: values.jobs ? Number(values.jobs) : DEFAULT_JOBS,
  };
}

const log = (text: string) => process.stderr.write(`${text}\n`);

// The entries one texture is made from: the file, and for the tiles first the map's SMF.
function sourcesOf(entry: AssetEntry, kind: TextureKind, list: AssetList): AssetEntry[] {
  if (kind !== "tiles") return [entry];
  const smf = mapSmf(list.files);
  if (!smf) throw new Error("tiles without the map's SMF in the list");
  return [smf, entry];
}

// The source layers of one texture entry (the tiles: with the map's SMF).
function layersOf(entry: AssetEntry, kind: TextureKind, list: AssetList, o: Options): Layers {
  const [first, ...rest] = sourcesOf(entry, kind, list).map((e) =>
    readEntry(e.url, o.content, o.store),
  );
  if (kind !== "tiles") return [fileLevels(first as Uint8Array, entry.path, kind)];
  return tileLayers(first as Uint8Array, rest).layers;
}

function keyOf(entry: AssetEntry, kind: TextureKind, list: AssetList, o: Options): string {
  return cacheKey({
    path: entry.path,
    kind,
    sources: sourcesOf(entry, kind, list).map((e) => e.url),
    encoders: ENCODERS,
    quality: o.enc.astcQuality,
    sizes: o.sizes,
    formats: o.formats,
  });
}

// The texture from the cache, or made and then cached.
async function textureOf(
  entry: AssetEntry,
  kind: TextureKind,
  list: AssetList,
  o: Options,
  pool: EncodePool,
): Promise<PhoneTexture | null> {
  if (!o.cache) return makeTexture(entry, kind, list, o, pool);
  const key = keyOf(entry, kind, list, o);
  const cached = o.cache.get(key, o.store);
  if (cached) {
    log(`${entry.path} (${kind}): made before (cache)`);
    return cached;
  }
  const made = await makeTexture(entry, kind, list, o, pool);
  if (made) o.cache.put(key, made);
  return made;
}

async function makeTexture(
  entry: AssetEntry,
  kind: TextureKind,
  list: AssetList,
  o: Options,
  pool: EncodePool,
): Promise<PhoneTexture | null> {
  const started = performance.now();
  const layers = layersOf(entry, kind, list, o);
  if (!layers[0]?.length) {
    log(`${entry.path} (${kind}): no level the pages load, left alone`);
    return null;
  }
  const plan = PLANS[kind];
  const formats = plan.formats.filter((f) => !o.formats || o.formats.includes(f));
  const made = await Promise.all(
    formats.map((format) => makeVariants(pool, layers, format, o.sizes, plan.rgbOnly)),
  );
  const texture: PhoneTexture = { path: entry.path, kind, variants: [] };
  const lines = [`${entry.path} (${kind}): ${Math.round(performance.now() - started)} ms`];
  for (const [f, format] of formats.entries())
    for (const [s, size] of o.sizes.entries()) {
      const one = made[f]?.[s];
      if (!one) {
        lines.push(`  ${format} ${size}: does not fit the format's blocks, left out`);
        continue;
      }
      texture.variants.push({ ...one.variant, ...(await put(o.store, one.file)) });
      lines.push(
        `  ${format} ${size}: ${one.variant.width} px, PSNR ${one.variant.psnr?.join(" ")}`,
      );
    }
  log(lines.join("\n"));
  return texture;
}

export async function run(args: string[]): Promise<void> {
  const o = options(args);
  const list = JSON.parse(readFileSync(o.list, "utf8")) as AssetList;
  const names = await o.names();
  const chosen = list.files.flatMap((entry) => {
    const kind = kindOf(entry.path, names);
    return kind && (!o.kinds || o.kinds.includes(kind)) ? [{ entry, kind }] : [];
  });
  const pool = new EncodePool(o.enc, o.jobs);
  const textures = await mapLimited(chosen, TEXTURES_AT_ONCE, ({ entry, kind }) =>
    textureOf(entry, kind, list, o, pool),
  ).finally(() => pool.close());
  const set: PhoneSet = {
    format: "bar-phone-textures",
    version: 1,
    encoders: ENCODERS,
    textures: {},
  };
  for (const [i, { entry }] of chosen.entries()) {
    const texture = textures[i];
    if (texture) set.textures[originalHash(entry.url)] = texture;
  }
  writeFileSync(o.out, `${JSON.stringify(set, null, 1)}\n`);
  log(`manifest: ${o.out} (${Object.keys(set.textures).length} textures)`);
}
