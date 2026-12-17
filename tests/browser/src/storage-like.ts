// What a storage or CDN in front of the site would do, for measuring
// what a visitor downloads: text compressed with Brotli, cache headers that let
// a browser keep what it fetched ahead, a link of limited speed shared by all
// answers (with a fixed delay per answer), and a log of every answer.
import { createHash } from "node:crypto";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { Transform } from "node:stream";
import { setTimeout as sleep } from "node:timers/promises";
import { brotliCompress, constants } from "node:zlib";

const COMPRESSIBLE = new Set([
  ".html",
  ".js",
  ".mjs",
  ".css",
  ".json",
  ".svg",
  ".wgsl",
  ".webmanifest",
  ".wasm",
]);
const KEPT_FOR = "public, max-age=3600";
const NO_CACHE = "no-cache";
const KEPT_FOR_GOOD = "public, max-age=31536000, immutable";

// The replay lists' heads change (asked again, as the index); their pages never do.
const LIST_HEAD = /\/replays\/(engine-)?list\.json$/;
const LIST_PAGE = /\/replays\/pages\/[^/]+\.json$/;

export function compressible(path: string): boolean {
  return COMPRESSIBLE.has(extname(path).toLowerCase());
}

// Cache-Control for a file that is not precompressed (those stay immutable):
// pages, the index and the replay lists' heads are asked again on every visit, the lists'
// pages kept for good (as the bucket serves them), the rest kept an hour.
export function storageCacheControl(path: string): string {
  if (extname(path).toLowerCase() === ".html" || path.endsWith("/index.json")) return NO_CACHE;
  if (LIST_HEAD.test(path)) return NO_CACHE;
  if (LIST_PAGE.test(path)) return KEPT_FOR_GOOD;
  return KEPT_FOR;
}

// Whether an Accept-Encoding header allows `encoding` (a listed coding with q above 0;
// "*" counts unless the coding is listed itself).
export function acceptsEncoding(acceptEncoding: string | undefined, encoding: string): boolean {
  let star = false;
  for (const part of (acceptEncoding ?? "").split(",")) {
    const [name, ...params] = part.trim().toLowerCase().split(";");
    const q = params.map((p) => /^\s*q\s*=\s*([\d.]+)\s*$/.exec(p)?.[1]).find((v) => v);
    const allowed = q === undefined || Number(q) > 0;
    if (name === encoding) return allowed;
    if (name === "*") star = allowed;
  }
  return star;
}

export function acceptsBrotli(acceptEncoding: string | undefined): boolean {
  return acceptsEncoding(acceptEncoding, "br");
}

function compressBuffer(input: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    brotliCompress(input, { params: { [constants.BROTLI_PARAM_QUALITY]: 9 } }, (error, out) =>
      error ? reject(error) : resolve(out),
    ),
  );
}

const compressed = new Map<string, { mtimeMs: number; bytes: Buffer }>();

// Where the compressed files are kept between runs (the engine's wasm takes seconds).
const KEPT_DIR = join(tmpdir(), "bar-web-brotli");

async function keptPath(path: string, mtimeMs: number, size: number): Promise<string> {
  const key = createHash("sha256").update(`${path}\0${mtimeMs}\0${size}`).digest("hex");
  await mkdir(KEPT_DIR, { recursive: true });
  return join(KEPT_DIR, `${key}.br`);
}

// The file compressed with Brotli 9, made once per version of the file.
export async function brotliOf(path: string): Promise<Buffer> {
  const { mtimeMs, size } = await stat(path);
  const kept = compressed.get(path);
  if (kept && kept.mtimeMs === mtimeMs) return kept.bytes;
  const onDisk = await keptPath(path, mtimeMs, size);
  const bytes = await readFile(onDisk).catch(async () => {
    const made = await compressBuffer(await readFile(path));
    await writeFile(onDisk, made);
    return made;
  });
  compressed.set(path, { mtimeMs, bytes });
  return bytes;
}

const PIECE_BYTES = 16 * 1024;

// One link of `bytesPerSecond` shared by every answer: each piece of every body
// takes its turn on the link in the order it asks; every answer first waits
// `latencyMs` (the round trip before its first byte).
export class Throttle {
  readonly bytesPerSecond: number;
  readonly latencyMs: number;
  private free = 0; // when the link is free again (ms)

  constructor(bytesPerSecond: number, latencyMs: number) {
    this.bytesPerSecond = bytesPerSecond;
    this.latencyMs = latencyMs;
  }

  // How long to wait (ms) until `bytes` asked for at `now` have gone through.
  reserve(bytes: number, now: number): number {
    this.free = Math.max(now, this.free) + (bytes * 1000) / this.bytesPerSecond;
    return this.free - now;
  }

  // A stream that lets its bytes through at the link's speed.
  transform(): Transform {
    const throttle = this;
    return new Transform({
      async transform(chunk: Buffer, _encoding, done) {
        try {
          for (let at = 0; at < chunk.length; at += PIECE_BYTES) {
            const piece = chunk.subarray(at, at + PIECE_BYTES);
            await sleep(throttle.reserve(piece.length, performance.now()));
            this.push(piece);
          }
          done();
        } catch (error) {
          done(error as Error);
        }
      },
    });
  }
}

// One answer of the server.
export interface Served {
  path: string; // the request's path and query
  status: number;
  bytes: number; // of the body as sent (compressed when it was)
  start: number; // ms since the epoch: request received
  end: number; // ms since the epoch: body sent
}
