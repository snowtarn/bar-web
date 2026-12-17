// The files a recording lists in its assets.json, put into the shared content
// folder (`<out root>/content/`): copied once by their names (a pool file's MD5,
// a derived file's SHA-256), never changed afterwards.
import { copyFile, mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { Manifest } from "../../../../renderer/ts/stream/src/format/manifest.ts";
import { sha256Hex } from "../common/hash.ts";
import type { AssetSet } from "../encode/asset-set.ts";
import { type FileEntry, fileEntry } from "./files.ts";

export interface ContentEntry extends FileEntry {
  group: string;
}

export interface ContentSources {
  pool: string; // BAR's content directory, which holds pool/xx/<md5>.gz
  store: string; // the derived files by hash, which holds sha256/xx/<hash>.gz
}

const json = (value: unknown) => `${JSON.stringify(value, null, 1)}\n`;

export async function readAssets(dir: string): Promise<AssetSet> {
  return JSON.parse(await readFile(join(dir, "assets.json"), "utf8")) as AssetSet;
}

/** The asset set without the groups left out (the map's ground, for a folder made with --no-ground). */
export function withoutGroups(set: AssetSet, groups: string[]): AssetSet {
  return { ...set, files: set.files.filter((f) => !groups.includes(f.group)) };
}

/** Writes `set` as the recording's assets.json and names it in the recording's manifest. */
export async function attachAssets(dir: string, set: AssetSet): Promise<void> {
  const bytes = new TextEncoder().encode(json(set));
  await writeFile(join(dir, "assets.json"), bytes);
  const path = join(dir, "manifest.json");
  const manifest = JSON.parse(await readFile(path, "utf8")) as Manifest;
  manifest.assets = {
    file: "assets.json",
    bytes: bytes.length,
    sha256: sha256Hex(bytes),
  };
  await writeFile(path, json(manifest));
}

async function sizeOf(path: string): Promise<number | null> {
  return stat(path).then(
    (s) => s.size,
    () => null,
  );
}

/** Copies one file to `to` unless it is there (then its size must agree); true if it copied. */
export async function putOnce(from: string, to: string): Promise<boolean> {
  const wanted = await sizeOf(from);
  if (wanted === null) throw new Error(`missing content file ${from}`);
  const have = await sizeOf(to);
  if (have !== null) {
    if (have !== wanted) throw new Error(`${to} is ${have} bytes, its source ${from} ${wanted}`);
    return false;
  }
  await mkdir(dirname(to), { recursive: true });
  const partial = `${to}.partial`;
  await copyFile(from, partial);
  await rename(partial, to);
  return true;
}

/** Puts every file of `set` under `<root>/content/`; returns their entries and how many were new. */
export async function publishContent(
  set: AssetSet,
  from: ContentSources,
  root: string,
): Promise<{ entries: ContentEntry[]; added: ContentEntry[] }> {
  const entries: ContentEntry[] = [];
  const added: ContentEntry[] = [];
  const contentDir = join(root, "content");
  for (const file of set.files) {
    const source = file.url.startsWith("pool/") ? from.pool : from.store;
    const isNew = await putOnce(join(source, file.url), join(contentDir, file.url));
    const entry = { ...(await fileEntry(contentDir, file.url)), group: file.group };
    entries.push(entry);
    if (isNew) added.push(entry);
  }
  return { entries, added };
}
