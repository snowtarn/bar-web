// The engine's browser build as it is stored and published (scripts/package-engine.sh): one
// folder named by the engine version, the render interface's live version (the engine page's
// handshake with the engine: interface/src/definition/version.ts) and a hash of the
// contents, so that a different build never takes an existing name. Every file is stored
// Brotli-compressed as <path>.br (a browser decodes it as it arrives: Content-Encoding br);
// the engine's own images are small stand-ins (lean-content.ts); manifest.json, written last, is the engine page's manifest (scripts/browser-replay.sh
// writes the same shape for a local site) with the addresses relative to itself, plus the
// package's id, the wasm's address and the SHA-256 of every stored file's decoded bytes.
// A package may carry the 32-bit build (wasm32, for browsers without 64-bit memory) beside the
// wasm64 one: its script and wasm under wasm32/, named by the manifest's `wasm32`; the mounts
// (the engine's data, cont/) are the same for both.
// A package that carries the 32-bit build (the site's: Safari runs it) is refused when either
// script still holds Emscripten's clock_time_get: that import makes JavaScript BigInts on every
// clock read, which Safari does not collect in time beside the engine's shared memory
// (engine/recoil/wasm/ClockNow.cpp wraps the clock away; docs/safari.md). A wasm64-only package (a local
// check's, from a kept build that may predate the wrapper) is not.
// Usage: node site/engine-package.ts --build DIR --wasm FILE --script FILE --cont DIR
//          --settings FILE --widget FILE --interface N --out DIR
//          [--wasm32 FILE --script32 FILE]   prints the package's folder
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { parseArgs } from "node:util";
import { brotliCompressSync, constants } from "node:zlib";
import { leanFile } from "./lean-content.ts";

export const ENGINE_SCRIPT = "spring-headless.js";
export const ENGINE_WASM = "spring-headless.wasm";
// The folder of the 32-bit build's script and wasm in a package.
export const WASM32_DIR = "wasm32";
export const WIDGET = "widget/sync_logger.lua";
export const MANIFEST = "manifest.json";
// The manifest's format, part of the package's name: a new format never meets an old name.
export const FORMAT = "bar-engine-package 1";
const STORED_SUFFIX = ".br";

// Where the engine finds the game (the write directory's links), as for a local site.
const LINKS = {
  pool: "/content/pool",
  packages: "/content/packages",
  maps: "/content/maps",
  rapid: "/content/rapid",
};
// The block cache a local site gets by default (browser-replay.sh --block-cache 128). A 128 KiB
// block of a pack still brings a small file's neighbours, without a whole MiB read for each
// small file. On a desktop it loads as fast as 1 MiB blocks and reads a quarter of the bytes.
const BLOCK_CACHE = { blockSize: 128 * 1024, maxBlocks: 512 };

// The inputs: a web build (WASM_ENV=web scripts/build-wasm.sh) and what goes with it.
export interface PackageInput {
  build: string; // the build directory: base/, AI/, VERSION
  wasm: string; // the engine's wasm (stripped of its debug sections)
  script: string; // the engine's JavaScript
  cont: string; // the engine source tree's cont/
  settings: string; // springsettings.cfg with its paths moved to the mounts
  widget: string; // the logger widget (engine/widgets/sync_logger.lua)
  interfaceVersion: number;
  wasm32?: { wasm: string; script: string }; // the 32-bit build of the same engine, if any
}

// One file of the package: its path in the package (without the stored suffix) and its source.
export interface PackageFile {
  path: string;
  source: string;
}

export interface StoredFile {
  path: string;
  size: number;
  sha256: string;
}

// Every regular file under `dir` (following links), as paths relative to it, sorted.
export function filesUnder(dir: string, keep: (path: string) => boolean = () => true): string[] {
  const out: string[] = [];
  const walk = (at: string) => {
    for (const name of readdirSync(at)) {
      const path = join(at, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (keep(relative(dir, path))) out.push(relative(dir, path));
    }
  };
  walk(dir);
  return out.sort();
}

// The files a page needs besides the game: the engine itself, its data directory (the
// mount /engine: base archives, the AI's Lua files, the settings), cont/ (the mount /cont)
// and the logger widget.
export function packageFiles(input: PackageInput): PackageFile[] {
  const under = (prefix: string, dir: string, keep?: (p: string) => boolean) =>
    filesUnder(dir, keep).map((p) => ({ path: `${prefix}/${p}`, source: join(dir, p) }));
  const wasm32 = input.wasm32
    ? [
        { path: `${WASM32_DIR}/${ENGINE_SCRIPT}`, source: input.wasm32.script },
        { path: `${WASM32_DIR}/${ENGINE_WASM}`, source: input.wasm32.wasm },
      ]
    : [];
  return [
    { path: ENGINE_SCRIPT, source: input.script },
    { path: ENGINE_WASM, source: input.wasm },
    ...wasm32,
    ...under("engine/base", join(input.build, "base")),
    ...under("engine/AI", join(input.build, "AI"), (p) => p.endsWith(".lua")),
    { path: "engine/springsettings.cfg", source: input.settings },
    ...under("cont", input.cont),
    { path: WIDGET, source: input.widget },
  ];
}

// The engine imports that make JavaScript BigInts on hot paths (64-bit arguments or results), by
// the name Emscripten gives the import's function in the script.
export const HOT_BIGINT_IMPORTS = ["clock_time_get"];

// The hot BigInt imports the engine script `script` holds.
export function hotBigIntImports(script: string): string[] {
  return HOT_BIGINT_IMPORTS.filter((name) => script.includes(`function _${name}(`));
}

// Throws when an engine script among `files` holds a hot BigInt import.
function refuseHotBigInts(files: { path: string; bytes: Uint8Array }[]) {
  for (const f of files.filter((f) => f.path.endsWith(ENGINE_SCRIPT))) {
    const found = hotBigIntImports(Buffer.from(f.bytes).toString("utf8"));
    if (found.length > 0)
      throw new Error(
        `${f.path} imports ${found.join(", ")}, which makes BigInts on every call (engine/recoil/wasm/ClockNow.cpp)`,
      );
  }
}

export const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

// The package's name: the engine version, the live version and a hash of the
// manifest's format and what the package holds.
// The id hashes the whole manifest: its files and the settings the page reads from it, so
// a changed setting makes a new package instead of one that is never published over.
export function packageId(engineVersion: string, interfaceVersion: number, manifest: object) {
  const hash = sha256(Buffer.from(JSON.stringify(manifest))).slice(0, 12);
  return `${engineVersion}-i${interfaceVersion}-${hash}`;
}

export const storedPath = (path: string) => `${path}${STORED_SUFFIX}`;

// The files of one mount, as the page's manifest lists them (the stamp is the hash).
function mountFiles(files: StoredFile[], prefix: string) {
  return files
    .filter((f) => f.path.startsWith(`${prefix}/`))
    .map((f) => ({
      path: f.path.slice(prefix.length + 1),
      url: storedPath(f.path),
      size: f.size,
      stamp: f.sha256,
    }));
}

// The 32-bit build's script and wasm, where the package has them.
function wasm32Of(files: StoredFile[]) {
  const engine = `${WASM32_DIR}/${ENGINE_SCRIPT}`;
  if (!files.some((f) => f.path === engine)) return {};
  return {
    wasm32: { engine: storedPath(engine), wasm: storedPath(`${WASM32_DIR}/${ENGINE_WASM}`) },
  };
}

export function packageManifest(
  engineVersion: string,
  interfaceVersion: number,
  files: StoredFile[],
) {
  const manifest = {
    format: FORMAT,
    engineVersion,
    interface: interfaceVersion,
    engine: storedPath(ENGINE_SCRIPT),
    wasm: storedPath(ENGINE_WASM),
    ...wasm32Of(files),
    dataDir: "/engine",
    mounts: { "/engine": mountFiles(files, "engine"), "/cont": mountFiles(files, "cont") },
    links: LINKS,
    widget: storedPath(WIDGET),
    speed: 0,
    settings: {},
    blockCache: BLOCK_CACHE,
    files: Object.fromEntries(files.map((f) => [storedPath(f.path), f.sha256])),
  };
  const { format, ...rest } = manifest;
  return { format, id: packageId(engineVersion, interfaceVersion, manifest), ...rest };
}

export type EngineManifest = ReturnType<typeof packageManifest>;

function compressed(bytes: Uint8Array): Uint8Array {
  return brotliCompressSync(bytes, {
    params: {
      [constants.BROTLI_PARAM_QUALITY]: 11,
      [constants.BROTLI_PARAM_LGWIN]: 24,
      [constants.BROTLI_PARAM_SIZE_HINT]: bytes.length,
    },
  });
}

// Whether `dir` holds a complete package with exactly this manifest (it is written last): the
// same contents packaged again are that package.
function packaged(dir: string, manifest: EngineManifest): boolean {
  const file = join(dir, MANIFEST);
  return existsSync(file) && readFileSync(file, "utf8") === `${JSON.stringify(manifest)}\n`;
}

// Writes the package under `out` (its folder must not exist yet, unless it holds this very
// package, which is kept); returns its manifest.
export function writePackage(input: PackageInput, engineVersion: string, out: string) {
  const files = packageFiles(input).map((f) => ({
    ...f,
    bytes: leanFile(f.path, readFileSync(f.source)),
  }));
  if (input.wasm32) refuseHotBigInts(files);
  const stored = files.map((f) => ({
    path: f.path,
    size: f.bytes.length,
    sha256: sha256(f.bytes),
  }));
  const manifest = packageManifest(engineVersion, input.interfaceVersion, stored);
  const dir = join(out, manifest.id);
  if (packaged(dir, manifest)) return manifest;
  mkdirSync(dir, { recursive: false });
  for (const f of files) {
    const target = join(dir, storedPath(f.path));
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, compressed(f.bytes));
  }
  writeFileSync(join(dir, MANIFEST), `${JSON.stringify(manifest)}\n`);
  return manifest;
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: Object.fromEntries(
      [
        "build",
        "wasm",
        "script",
        "cont",
        "settings",
        "widget",
        "interface",
        "out",
        "wasm32",
        "script32",
      ].map((k) => [k, { type: "string" as const }]),
    ),
  });
  const { build, wasm, script, cont, settings, widget, out } = values;
  const interfaceVersion = Number(values.interface);
  const { wasm32, script32 } = values;
  if (
    !build ||
    !wasm ||
    !script ||
    !cont ||
    !settings ||
    !widget ||
    !out ||
    !interfaceVersion ||
    !wasm32 !== !script32
  )
    throw new Error(
      "usage: engine-package.ts --build DIR --wasm FILE --script FILE --cont DIR --settings FILE --widget FILE --interface N --out DIR [--wasm32 FILE --script32 FILE]",
    );
  const engineVersion = readFileSync(join(build, "VERSION"), "utf8").trim();
  mkdirSync(out, { recursive: true });
  const input = {
    ...{ build, wasm, script, cont, settings, widget, interfaceVersion },
    ...(wasm32 && script32 ? { wasm32: { wasm: wasm32, script: script32 } } : {}),
  };
  const manifest = writePackage(input, engineVersion, out);
  console.log(join(out, manifest.id));
}
