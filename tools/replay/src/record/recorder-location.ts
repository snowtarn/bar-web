// Where the recording engine is (record --recorder, or RECORDER): a build folder, a recorder
// release file (recorder-wasm64.tar.zst or .zip: VERSION and build/, scripts/pack-recorder.sh)
// or the address of one. A file is unpacked once into the workspace's cache, under its own
// hash; an address is downloaded once, beside it. All in Node: no tar, zstd or zip program.
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { zstdDecompressSync } from "node:zlib";
import { sha256Hex } from "../common/hash.ts";
import { untar } from "../common/untar.ts";
import { unzip } from "../common/unzip.ts";

export type Download = (url: string) => Promise<Uint8Array>;

const isAddress = (location: string) => /^https?:\/\//i.test(location);
const isRelease = (file: string) => /\.(tar\.zst|zip)$/i.test(file);

function unpack(bytes: Uint8Array, file: string, dir: string): void {
  if (/\.zip$/i.test(file)) unzip(bytes, dir);
  else untar(zstdDecompressSync(bytes), dir);
}

/** The build folder in `dir`: its build/ (an unpacked release) or itself. */
export function buildIn(dir: string): string {
  if (existsSync(join(dir, "build", "spring-headless.js"))) return join(dir, "build");
  if (existsSync(join(dir, "spring-headless.js"))) return dir;
  throw new Error(`no recorder in ${dir}: neither build/spring-headless.js nor spring-headless.js`);
}

/** `file` written whole: into a partial file first, renamed when complete. */
function writeWhole(file: string, bytes: Uint8Array): void {
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(`${file}.partial`, bytes);
  renameSync(`${file}.partial`, file);
}

/** The release file unpacked into `cache` (once: its folder is named by the file's hash). */
export function unpacked(file: string, cache: string): string {
  const bytes = readFileSync(file);
  const dir = join(cache, sha256Hex(bytes).slice(0, 16));
  if (existsSync(dir)) return dir;
  const partial = `${dir}.partial`;
  rmSync(partial, { recursive: true, force: true });
  unpack(bytes, file, partial);
  renameSync(partial, dir);
  return dir;
}

/** The release at `url`, downloaded into `cache` once. */
async function downloaded(url: string, cache: string, download: Download): Promise<string> {
  const file = join(cache, "downloads", basename(new URL(url).pathname) || "recorder.tar.zst");
  if (existsSync(file)) return file;
  process.stderr.write(`==> downloading ${url}\n`);
  writeWhole(file, await download(url));
  return file;
}

/** The build folder `location` names, unpacking or downloading into `cache` as needed. */
export async function recorderBuild(
  location: string,
  cache: string,
  download: Download,
): Promise<string> {
  const file = isAddress(location) ? await downloaded(location, cache, download) : location;
  if (!existsSync(file)) throw new Error(`no recorder at ${location}`);
  return isRelease(file) ? buildIn(unpacked(file, cache)) : buildIn(file);
}
