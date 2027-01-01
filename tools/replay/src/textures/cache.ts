// Phone textures made before, by what they were made from: most
// replays of a game version share its unit textures, so a texture whose
// sources, kind and encoder settings were encoded once is not encoded again.
// An entry is the texture's manifest record (its variants' urls and sizes),
// kept as <dir>/<key>.json; the variants' files themselves are content files
// (by hash) and are found in the folders given (a published content folder),
// so the cache holds no second copy of them. A hit whose files are gone is a
// miss: the texture is made again.
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { PhoneTexture, TextureKind } from "../../../../renderer/ts/assets/src/index.ts";
import { copyFileSync } from "../common/copy-file.ts";
import { sha256Hex } from "../common/hash.ts";

// One more whenever the made bytes change for the same key (kinds.ts plans, variants.ts, KTX2 writing).
export const CACHE_VERSION = 1;

/** What a texture's variants depend on. */
export interface KeyInput {
  path: string;
  kind: TextureKind;
  /** The source files' content urls (pool md5 or sha256), in the order they are read. */
  sources: string[];
  encoders: Record<string, string>;
  quality: string;
  sizes: string[];
  formats: string[] | null;
}

export function cacheKey(input: KeyInput): string {
  const named = { version: CACHE_VERSION, ...input };
  return sha256Hex(JSON.stringify(named));
}

export class TextureCache {
  private readonly dir: string;
  private readonly fileDirs: string[];

  /** `dir`: the entries; `fileDirs`: where earlier variants' files are (content folders). */
  constructor(dir: string, fileDirs: string[]) {
    this.dir = dir;
    this.fileDirs = fileDirs;
  }

  /** The texture made earlier under `key`, its files put into `store`; null if there is none. */
  get(key: string, store: string): PhoneTexture | null {
    const entry = this.entryPath(key);
    if (!existsSync(entry)) return null;
    const texture = JSON.parse(readFileSync(entry, "utf8")) as PhoneTexture;
    const found = texture.variants.map((v) => this.fileOf(v.url, v.bytes, store));
    if (found.some((f) => f === null)) return null;
    for (const [i, v] of texture.variants.entries())
      copyInto(found[i] as string, join(store, v.url));
    return texture;
  }

  put(key: string, texture: PhoneTexture): void {
    const entry = this.entryPath(key);
    mkdirSync(dirname(entry), { recursive: true });
    const partial = `${entry}.${process.pid}.partial`; // several out roots may share the cache
    writeFileSync(partial, `${JSON.stringify(texture)}\n`);
    renameSync(partial, entry);
  }

  private entryPath(key: string): string {
    return join(this.dir, key.slice(0, 2), `${key}.json`);
  }

  // A variant's file of the expected size in the store or a file folder.
  private fileOf(url: string, bytes: number, store: string): string | null {
    for (const dir of [store, ...this.fileDirs]) {
      const file = join(dir, url);
      if (existsSync(file) && statSync(file).size === bytes) return file;
    }
    return null;
  }
}

function copyInto(from: string, to: string): void {
  if (from === to || existsSync(to)) return;
  mkdirSync(dirname(to), { recursive: true });
  copyFileSync(from, to);
}
