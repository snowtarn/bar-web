// An out root's files where they are served from: a local folder (an out root, or the
// bucket's layout in a folder) or an S3-compatible bucket (Cloudflare R2) with the keys from
// the environment (common/s3.ts). A file is read as a browser gets it (its Content-Encoding,
// named by its extension, undone) and written as stored, with the headers the hosting serves
// it with (the bucket's; docs/site.md): .br and .zst files with their Content-Encoding, files
// that never change cached for a year, the others for a minute.
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { brotliDecompressSync, zstdDecompressSync } from "node:zlib";
import {
  getObject,
  hasObject,
  type ObjectHeaders,
  putObject,
  type S3Bucket,
  type S3Keys,
} from "../common/s3.ts";

export const IMMUTABLE = "public, max-age=31536000, immutable";
export const SHORT = "public, max-age=60, stale-while-revalidate=600";

export interface Store {
  readonly name: string;
  /** The file at `path` (relative to the root) as served; null if there is none. */
  read(path: string): Promise<Uint8Array | null>;
  has(path: string): Promise<boolean>;
  /** Writes the stored bytes; `lasting`: the file never changes. */
  write(path: string, bytes: Uint8Array, lasting: boolean): Promise<void>;
}

/** The bytes of a file stored at `path`, its encoding (by its extension) undone. */
export function decoded(path: string, stored: Uint8Array): Uint8Array {
  if (path.endsWith(".br")) return new Uint8Array(brotliDecompressSync(stored));
  if (path.endsWith(".zst")) return new Uint8Array(zstdDecompressSync(stored));
  return stored;
}

/** The headers the hosting serves the file at `path` with. */
export function headersOf(path: string, lasting: boolean): ObjectHeaders {
  const encoding = path.endsWith(".br") ? "br" : path.endsWith(".zst") ? "zstd" : null;
  const plain = encoding ? path.slice(0, path.lastIndexOf(".")) : path;
  const contentType = plain.endsWith(".json") ? "application/json" : "application/octet-stream";
  const cacheControl = lasting ? IMMUTABLE : SHORT;
  if (!encoding) return { contentType, cacheControl };
  return { contentType, contentEncoding: encoding, cacheControl: `${cacheControl}, no-transform` };
}

export class FolderStore implements Store {
  readonly name: string;
  private readonly root: string;

  constructor(root: string) {
    this.root = root;
    this.name = root;
  }

  async read(path: string): Promise<Uint8Array | null> {
    const file = join(this.root, path);
    return existsSync(file) ? decoded(path, new Uint8Array(await readFile(file))) : null;
  }

  async has(path: string): Promise<boolean> {
    return existsSync(join(this.root, path));
  }

  // Whole or not at all: written beside, then renamed.
  async write(path: string, bytes: Uint8Array): Promise<void> {
    const file = join(this.root, path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(`${file}.partial`, bytes);
    await rename(`${file}.partial`, file);
  }
}

export class BucketStore implements Store {
  readonly name: string;
  private readonly bucket: S3Bucket & { prefix: string };
  private readonly keys: S3Keys;

  constructor(bucket: S3Bucket & { prefix: string }, keys: S3Keys) {
    this.bucket = bucket;
    this.keys = keys;
    this.name = `s3://${bucket.bucket}/${bucket.prefix}`;
  }

  async read(path: string): Promise<Uint8Array | null> {
    const found = await getObject(this.bucket, this.keys, this.bucket.prefix + path);
    if (!found) return null;
    return found.encoded ? found.bytes : decoded(path, found.bytes);
  }

  has(path: string): Promise<boolean> {
    return hasObject(this.bucket, this.keys, this.bucket.prefix + path);
  }

  write(path: string, bytes: Uint8Array, lasting: boolean): Promise<void> {
    const key = this.bucket.prefix + path;
    return putObject(this.bucket, this.keys, key, bytes, headersOf(path, lasting));
  }
}

/** A store that reads from `inner` and only says what it would write. */
export class DryRun implements Store {
  readonly name: string;
  private readonly inner: Store;
  private readonly say: (line: string) => void;

  constructor(inner: Store, say: (line: string) => void) {
    this.inner = inner;
    this.say = say;
    this.name = `${inner.name} (dry run)`;
  }

  read(path: string): Promise<Uint8Array | null> {
    return this.inner.read(path);
  }

  has(path: string): Promise<boolean> {
    return this.inner.has(path);
  }

  async write(path: string, bytes: Uint8Array): Promise<void> {
    this.say(`would write ${path} (${bytes.length} bytes)`);
  }
}
