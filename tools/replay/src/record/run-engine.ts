// Plays one replay to its end with a spring-headless (or anything that takes its arguments after
// its own first ones, such as Node with the wasm build's script), in a write-dir of its own that links to the shared content
// (pool, packages, maps, rapid). <out> ends up with:
//   write-dir/       the engine's write-dir (springsettings.cfg, LuaUI, cache)
//   startscript.txt  the start script: the replay's (a local host on a free UDP port), or the
//                    run's own (`script`), for a game rather than a replay
//   engine.log       its output; exit.txt, time.txt (wall seconds)
// The engine's archive cache (the archives' checksums: a warm one saves reading the game's and
// the map's archives) can be kept across runs in a folder of its own, with the paths under the
// write-dir written as @WRITE_DIR@.
import { spawn } from "node:child_process";
import { createSocket } from "node:dgram";
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { freemem } from "node:os";
import { basename, dirname, join } from "node:path";

const CONTENT = ["pool", "packages", "maps", "rapid"];
const PLACEHOLDER = "@WRITE_DIR@";
const FIRST_PORT = 28452;

export interface EngineRun {
  engine: string; // the executable
  engineArgs?: string[]; // its first arguments, before the engine's own
  replay: string; // its file; for a game of its own (`script`), a name for the log
  script?: (port: number) => string; // the start script; default: the replay's
  files?: Record<string, string>; // files of the write-dir by path, such as widgets
  out: string; // new or empty
  content: string; // the shared content folder
  settings: Record<string, string>; // springsettings.cfg
  archiveCache?: string;
  env?: Record<string, string>;
}

/** Fails unless `minGb` GB are available (the system's free memory: MemAvailable on Linux), as
 * one engine run needs. */
export function checkMemory(minGb: number, freeBytes = freemem()): void {
  const free = Math.floor(freeBytes / 2 ** 30);
  if (free < minGb) throw new Error(`only ${free} GB available, need ${minGb} GB (MIN_FREE_GB)`);
}

function portIsFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = createSocket("udp4");
    socket.once("error", () => resolve(false));
    socket.bind(port, () => socket.close(() => resolve(true)));
  });
}

/** The first free UDP port from the engine's usual one up. */
export async function freeUdpPort(): Promise<number> {
  let port = FIRST_PORT;
  while (!(await portIsFree(port))) port++;
  return port;
}

export function startScript(replay: string, port: number): string {
  return `[GAME]\n{\n\tDemoFile=${replay};\n\tHostIP=127.0.0.1;\n\tHostPort=${port};\n\tIsHost=1;\n\tMyPlayerName=viewer;\n}\n`;
}

function prepareWriteDir(run: EngineRun, writeDir: string): void {
  mkdirSync(join(writeDir, "LuaUI", "Widgets"), { recursive: true });
  mkdirSync(join(writeDir, "LuaUI", "Config"), { recursive: true });
  for (const item of CONTENT) {
    const target = join(run.content, item);
    if (!existsSync(target)) throw new Error(`missing ${target}; fetch the replay (replay fetch)`);
    symlinkSync(target, join(writeDir, item), "junction"); // a junction on Windows: no rights needed
  }
  const settings = Object.entries(run.settings).map(([k, v]) => `${k} = ${v}\n`);
  writeFileSync(join(writeDir, "springsettings.cfg"), settings.join(""));
  for (const [path, text] of Object.entries(run.files ?? {})) {
    mkdirSync(dirname(join(writeDir, path)), { recursive: true });
    writeFileSync(join(writeDir, path), text);
  }
}

const cacheFiles = (dir: string) =>
  existsSync(dir) ? readdirSync(dir).filter((f) => /^ArchiveCache.*\.lua$/.test(f)) : [];

/** The kept archive cache into the run's write-dir, its paths made the run's. */
export function seedArchiveCache(cache: string, writeDir: string): void {
  mkdirSync(cache, { recursive: true });
  mkdirSync(join(writeDir, "cache"), { recursive: true });
  for (const f of cacheFiles(cache)) {
    const text = readFileSync(join(cache, f), "utf8").replaceAll(PLACEHOLDER, writeDir);
    writeFileSync(join(writeDir, "cache", f), text);
  }
}

/** The run's archive cache back into the kept one (each file replaced in one rename). */
export function keepArchiveCache(cache: string, writeDir: string): void {
  for (const f of cacheFiles(join(writeDir, "cache"))) {
    const text = readFileSync(join(writeDir, "cache", f), "utf8").replaceAll(writeDir, PLACEHOLDER);
    writeFileSync(join(cache, `${f}.${process.pid}`), text);
    renameSync(join(cache, `${f}.${process.pid}`), join(cache, f));
  }
}

function engineProcess(run: EngineRun, writeDir: string, script: string, log: number) {
  const args = [...(run.engineArgs ?? []), "--isolation", "--write-dir", writeDir, script];
  const child = spawn(run.engine, args, {
    stdio: ["ignore", log, log],
    env: { ...process.env, ...run.env },
  });
  return new Promise<number>((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code, signal) => resolve(code ?? (signal ? 128 : 1)));
  });
}

/** Plays the replay; fails, naming the engine's log, unless the engine exits with 0. */
export async function runEngine(run: EngineRun): Promise<void> {
  if (existsSync(run.out) && readdirSync(run.out).length > 0)
    throw new Error(`not empty: ${run.out}`);
  const writeDir = join(run.out, "write-dir");
  prepareWriteDir(run, writeDir);
  if (run.archiveCache) seedArchiveCache(run.archiveCache, writeDir);
  const script = join(run.out, "startscript.txt");
  const port = await freeUdpPort();
  writeFileSync(script, run.script?.(port) ?? startScript(run.replay, port));
  process.stderr.write(`==> playing ${basename(run.replay)} with ${run.engine}\n`);
  const started = performance.now();
  const log = openSync(join(run.out, "engine.log"), "w");
  const code = await engineProcess(run, writeDir, script, log).finally(() => closeSync(log));
  writeFileSync(join(run.out, "time.txt"), `${Math.round((performance.now() - started) / 1000)}\n`);
  writeFileSync(join(run.out, "exit.txt"), `${code}\n`);
  if (run.archiveCache) keepArchiveCache(run.archiveCache, writeDir);
  if (code !== 0) throw new Error(`the engine exited with ${code}: ${join(run.out, "engine.log")}`);
}
