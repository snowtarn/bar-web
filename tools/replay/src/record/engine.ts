// The engine that records: the wasm64 Node build with the recorder (WASM_BUILD_DIR, else the one
// kept for this repository's layout version in $BAR_WEB_ROOT/builds/i<layout version>/wasm64-node),
// run under Node by scripts/wasm-headless.sh. A replay recorded here is played by the same engine
// the site runs in a browser, so a recording that matches the replay's checksums also shows that
// the site's engine reproduces that game.
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { LAYOUT_VERSION } from "../../../../renderer/ts/scene/src/reader/render-interface.generated.ts";
import { barWebRoot, REPO } from "../common/workspace.ts";

export interface RecordingEngine {
  executable: string; // the wrapper that starts the engine under Node
  build: string; // the build's folder: it names the build
  versionFile: string; // the build's release version
  env: Record<string, string>;
}

/** The raw file's compression: the recorder's own gzip (Emscripten's file system cannot write
 * into a FIFO for another process to compress). */
export const RAW_EXTENSION = "gz";

export function wasmBuild(env = process.env): string {
  return env.WASM_BUILD_DIR ?? join(barWebRoot(env), "builds", `i${LAYOUT_VERSION}`, "wasm64-node");
}

export function recordingEngine(env = process.env): RecordingEngine {
  const build = wasmBuild(env);
  if (!existsSync(build)) throw new Error(`no wasm build at ${build} (WASM_BUILD_DIR)`);
  const real = realpathSync(build);
  return {
    executable: join(REPO, "scripts", "wasm-headless.sh"),
    build: real,
    versionFile: join(real, "VERSION"),
    env: { WASM_BUILD_DIR: real },
  };
}

/** The build's release version (its VERSION file). */
export function engineVersion(e: RecordingEngine): string {
  if (!existsSync(e.versionFile)) throw new Error(`no VERSION file at ${e.versionFile}`);
  return readFileSync(e.versionFile, "utf8").trim();
}
