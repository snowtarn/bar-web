// The engine that records: the wasm64 Node build with the recorder (WASM_BUILD_DIR, else the one
// kept for this repository's layout version in $BAR_WEB_ROOT/builds/i<layout version>/wasm64-node),
// run by this Node as scripts/wasm-headless.sh runs it, so that no shell is needed. A replay
// recorded here is played by the same engine the site runs in a browser, so a recording that
// matches the replay's checksums also shows that the site's engine reproduces that game.
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { LAYOUT_VERSION } from "../../../../renderer/ts/scene/src/reader/render-interface.generated.ts";
import { barWebRoot, REPO } from "../common/workspace.ts";

export interface RecordingEngine {
  command: string; // the program that runs the engine: this Node
  args: string[]; // its first arguments: the engine's script and the build's own arguments
  build: string; // the build's folder: it names the build
  versionFile: string; // the build's release version
}

/** The raw file's compression: the recorder's own gzip (Emscripten's file system cannot write
 * into a FIFO for another process to compress). */
export const RAW_EXTENSION = "gz";

export function wasmBuild(env = process.env): string {
  return env.WASM_BUILD_DIR ?? join(barWebRoot(env), "builds", `i${LAYOUT_VERSION}`, "wasm64-node");
}

/** The build at `build` run by this Node: the engine cannot find its own executable in wasm,
 * so the build is the isolation-mode data directory (base/ is found there), and a wasm build has
 * no real sockets, so the game is local only. */
export function engineAt(build: string): RecordingEngine {
  if (!existsSync(join(build, "spring-headless.js")))
    throw new Error(`no spring-headless.js in ${build} (WASM_BUILD_DIR)`);
  const real = realpathSync(build);
  return {
    command: process.execPath,
    args: [join(real, "spring-headless.js"), "--isolation-dir", real, "--only-local"],
    build: real,
    versionFile: join(real, "VERSION"),
  };
}

export function recordingEngine(env = process.env): RecordingEngine {
  const build = wasmBuild(env);
  if (!existsSync(build)) throw new Error(`no wasm build at ${build} (WASM_BUILD_DIR)`);
  return engineAt(build);
}

const SPLAT_CHECK = join(REPO, "engine", "wasm", "node", "splat-check.mjs");

interface SplatCheck {
  checkSplat: () => Promise<{ ok: boolean; value: number }>;
}

/** Fails on a Node whose V8 reads wrongly above 4 GiB in wasm64 (splat-check.mjs), which
 * would desync the simulation without a word. */
export async function requireSoundNode(): Promise<void> {
  const { checkSplat } = (await import(pathToFileURL(SPLAT_CHECK).href)) as SplatCheck;
  const { ok, value } = await checkSplat();
  if (!ok)
    throw new Error(
      `Node ${process.version} reads ${value} instead of 0.75 with v128.load32_splat above 4 GiB (a V8 bug that desyncs the engine): use Node 26 or newer`,
    );
}

/** The build's release version (its VERSION file). */
export function engineVersion(e: RecordingEngine): string {
  if (!existsSync(e.versionFile)) throw new Error(`no VERSION file at ${e.versionFile}`);
  return readFileSync(e.versionFile, "utf8").trim();
}
