// The content store (tools/replay/src/encode/asset-set.ts): files gzipped under
// their SHA-256, sha256/xx/<hash>.gz; originals also in BAR's pool (pool/xx/<md5>.gz).
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { gunzipSync, gzip } from "node:zlib";
import { sha256Hex } from "../common/hash.ts";

export interface Stored {
  url: string;
  /** As stored (gzip). */
  bytes: number;
}

/** The store url of `bytes`. */
export function storeUrl(bytes: Uint8Array): string {
  const hash = sha256Hex(bytes);
  return `sha256/${hash.slice(0, 2)}/${hash}.gz`;
}

const gzipAsync = promisify(gzip);
let partials = 0;

/**
 * Puts `bytes` into the store at `dir` (once); where and how large. It compresses off the
 * main thread and writes the file whole (a rename), so several puts may run at once.
 */
export async function put(dir: string, bytes: Uint8Array): Promise<Stored> {
  const url = storeUrl(bytes);
  const file = join(dir, url);
  if (!existsSync(file)) {
    const gzipped = await gzipAsync(bytes, { level: 9 });
    mkdirSync(dirname(file), { recursive: true });
    const partial = `${file}.${process.pid}.${++partials}.partial`;
    writeFileSync(partial, gzipped);
    renameSync(partial, file);
  }
  return { url, bytes: statSync(file).size };
}

/** An asset list entry's bytes: pool files from BAR's content folder, the rest from the store. */
export function readEntry(url: string, content: string, store: string): Uint8Array {
  const file = url.startsWith("pool/") ? join(content, url) : join(store, url);
  return gunzipSync(readFileSync(file));
}
