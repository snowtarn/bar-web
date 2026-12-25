// Which of a game version's files skirmishes open: the engine under Node plays a few (setups.ts)
// as the page starts them, and every open of a pool file is noted (trace-opens.mjs). So the
// list is this version's own, whatever units, options or holiday hats it has. Textures are
// answered with the page's stand-ins: a texture is never in a pack, so the content folder need
// not have them.
import {
  existsSync,
  mkdirSync,
  readFileSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";
import { packagePath, poolPath } from "../../../../pages/player/data/rapid.mjs";
import { ARCHIVE_MTIME, packageCache } from "../../../../pages/player/replay/archive-cache.mjs";
import { luaUIReplacement } from "../../../../pages/player/replay/luaui-mode.mjs";
import { stubOfSize } from "../../../../pages/player/replay/luaui-stub.mjs";
import { isTexture } from "../../../../pages/player/replay/prefetch.mjs";
import { standIn } from "../../../../pages/player/replay/stand-in.mjs";
import { FIXED_SETUP, startScriptOf } from "../../../../pages/player/skirmish/setup.mjs";
import { REPO } from "../common/workspace.ts";
import type { RecordingEngine } from "../record/engine.ts";
import { runEngine } from "../record/run-engine.ts";
import type { GameFile, Opened } from "./groups.ts";
import { hasLegion, TRACE_SETUPS, type TraceSetup } from "./setups.ts";

export interface TraceRun {
  engine: RecordingEngine;
  content: string; // versions.gz, the package, its files but the textures, and the map
  package: string; // the game's package md5
  game: string; // its name
  files: GameFile[];
  frames: number;
  out: string; // new or empty
}

const TRACER = pathToFileURL(join(import.meta.dirname, "trace-opens.mjs")).href;
const SETTINGS = { WorkerThreadCount: "2", RenderInterfaceSkipLobby: "1" };

/** The start script of a traced skirmish, on a UDP port of its own. */
export function traceScript(game: string, setup: TraceSetup, port: number): string {
  const { name: _, ...sides } = setup;
  const script = startScriptOf({ ...FIXED_SETUP, ...sides, game });
  return script.replace(/hostport=\d+/, `hostport=${port}`);
}

const luaUI = luaUIReplacement("barui", SETTINGS, { autoReady: true, logger: true });

const textAt = (url: string | URL) => readFileSync(fileURLToPath(url), "utf8");
const LOGGER = pathToFileURL(join(REPO, "engine", "widgets", "sync_logger.lua"));

function luaUIFiles(frames: number): Record<string, string> {
  const files = luaUI.files.map((f) => [f.path, f.url ? textAt(f.url) : f.text]);
  return {
    ...Object.fromEntries(files),
    [luaUI.handler.path]: luaUI.handler.text,
    "LuaUI/Widgets/sync_logger.lua": textAt(LOGGER),
    "LuaUI/Config/replay_config.lua": `return { speed = 0, commands = { { frame = ${frames}, cmd = "quitforce" } } }\n`,
  };
}

// A texture's stand-in, the game's luaui.lua replaced as the page does, any other file as it is.
async function answerOf(file: GameFile): Promise<Uint8Array | null> {
  if (file.name.toLowerCase() === "luaui.lua")
    return gzipSync(stubOfSize(file.size, luaUI.entry) as string);
  const image = isTexture(file.name) ? standIn(file.name, file.size) : null;
  return image && new Uint8Array(await image.arrayBuffer());
}

/** The content folder the traced engine reads: links to `run.content`, the textures replaced. */
export async function traceContent(run: TraceRun, out: string): Promise<void> {
  mkdirSync(join(out, "packages"), { recursive: true });
  for (const dir of ["rapid", "maps"]) symlinkSync(join(run.content, dir), join(out, dir));
  const sdp = join(out, packagePath(run.package));
  writeFileSync(sdp, readFileSync(join(run.content, packagePath(run.package))));
  utimesSync(sdp, ARCHIVE_MTIME, ARCHIVE_MTIME);
  for (const file of new Map(run.files.map((f) => [f.md5, f])).values()) {
    const path = join(out, poolPath(file.md5));
    const stored = join(run.content, poolPath(file.md5));
    mkdirSync(dirname(path), { recursive: true });
    const answer = await answerOf(file);
    if (answer) writeFileSync(path, answer);
    else if (existsSync(stored)) symlinkSync(stored, path);
  }
}

// Without it the engine reads the whole game to checksum it, and every file counts as opened.
function archiveCacheOf(run: TraceRun, writeDir: string): string {
  const modinfo = run.files.find((f) => f.name.toLowerCase() === "modinfo.lua");
  if (!modinfo) throw new Error(`${run.game} has no modinfo.lua`);
  const text = gunzipSync(readFileSync(join(run.content, poolPath(modinfo.md5)))).toString("utf8");
  const cache = packageCache({ sdpName: `${run.package}.sdp`, modinfo: text });
  return cache.replaceAll("/write/packages/", `${join(writeDir, "packages")}/`);
}

const traceFile = (work: string, { name }: TraceSetup) => join(work, `${name}.opened.txt`);

const openedIn = (file: string) => readFileSync(file, "utf8").split("\n").filter(Boolean);

/** What the traced skirmishes of `work` opened, in those without Legion and in those with it. */
export function readOpened(work: string, setups = TRACE_SETUPS): Opened {
  const by = (legion: boolean) =>
    new Set(
      setups.filter((s) => hasLegion(s) === legion).flatMap((s) => openedIn(traceFile(work, s))),
    );
  return { skirmish: by(false), legion: by(true) };
}

async function play(run: TraceRun, setup: TraceSetup): Promise<void> {
  const out = join(run.out, setup.name);
  await runEngine({
    engine: run.engine.command,
    engineArgs: run.engine.args,
    replay: `the skirmish '${setup.name}'`,
    script: (port) => traceScript(run.game, setup, port),
    files: {
      ...luaUIFiles(run.frames),
      "cache/ArchiveCache22.lua": archiveCacheOf(run, join(out, "write-dir")),
    },
    out,
    content: join(run.out, "content"),
    settings: SETTINGS,
    env: { NODE_OPTIONS: `--import ${TRACER}`, TRACE_OPENS: traceFile(run.out, setup) },
  });
}

/** Plays the traced skirmishes one after the other; what they opened. */
export async function openedFiles(run: TraceRun): Promise<Opened> {
  await traceContent(run, join(run.out, "content"));
  for (const setup of TRACE_SETUPS) await play(run, setup);
  return readOpened(run.out);
}
