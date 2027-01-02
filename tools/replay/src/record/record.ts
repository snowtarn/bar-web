// Records a replay's render stream: the engine plays it at uncapped speed with the recorder on,
// writing the raw recording, and the run's checksums are checked against the replay's own.
//
// The raw file is gzip, compressed by the recorder itself. Once it is whole, <raw>.complete is
// created (before the checksums are checked); <raw>.failed if the run failed, so that readers
// following the file as it grows (encode --follow) stop.
//
// The recorder writes the checksums itself, sets the speed and quits 300 frames after the
// game's end (engine/recoil/recorder/RecorderHook.cpp; a replay's last recorded checksum is 100 to 150
// frames after it; on a busy machine the engine may quit before them, see againstDemo), so LuaUI
// (BAR's widgets) is off: it would double a recording's time.
import { existsSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { DESYNC_CODE, ExitError } from "../common/exit-error.ts";
import { sha256Hex } from "../common/hash.ts";
import { checkRawFile } from "../encode/raw-file.ts";
import { replayIdentity } from "../encode/replay-identity.ts";
import { againstDemo, type Desync, expectedOf, gameEnd, readChecksums } from "./checksums.ts";
import { engineVersion, type RecordingEngine, requireSoundNode } from "./engine.ts";
import { problems } from "./precheck.ts";
import { checkMemory, runEngine } from "./run-engine.ts";

export interface Recording {
  replay: string;
  work: string; // the engine's run, its checksums and the verdict
  raw: string; // the raw recording (.gz)
  engine: RecordingEngine;
  content: string;
  root: string; // the workspace, for the kept archive cache
  threads?: number | null; // the engine's, its main thread among them; default: by the CPUs
  pieceDump?: string; // frames at which the engine logs its piece transforms (RecorderPieceDump.h)
}

const log = (line: string) => process.stderr.write(`==> ${line}\n`);

/** Fails, before the long run, for a replay the build or the local content cannot reproduce. */
export function precheck(r: Pick<Recording, "replay" | "engine" | "content">): void {
  const demo = gunzipSync(readFileSync(r.replay));
  const found = problems(demo, r.content, engineVersion(r.engine));
  for (const p of found) process.stderr.write(`cannot reproduce ${r.replay}: ${p}\n`);
  if (found.length > 0) throw new Error(`not recording: ${found.join("; ")}`);
}

/** The engine's settings for recording into `sink`. */
export function settings(r: Recording, sink: string): Record<string, string> {
  return {
    RenderInterfaceLuaUI: "0",
    BarRecordSpeed: "1000",
    BarRecordQuitFrames: "300",
    BarChecksumFile: join(r.work, "checksums.txt"),
    UseLuaMemPools: "0",
    TextureMemPoolSize: "0",
    VFSCacheArchiveFiles: "0",
    BarRecordFile: sink,
    ...(r.threads ? { WorkerThreadCount: String(r.threads) } : {}),
    ...(r.pieceDump ? { BarRecordPieceDump: r.pieceDump } : {}),
  };
}

/** The engine's archive cache, kept per engine build (`build`: RecordingEngine's; every build
 * starts from the same Node, and two builds sharing a cache find each other's base content:
 * "duplicate base content detected"). */
export function archiveCache(root: string, build: string): string {
  const key = sha256Hex(`${build}\n`).slice(0, 16);
  return join(root, "cache", "archive-cache", key);
}

// The recorder's checksums gzipped beside the engine's log, where the checks read them.
function placeChecksums(r: Recording): void {
  const written = join(r.work, "checksums.txt");
  if (!existsSync(written)) return;
  writeFileSync(join(r.work, "engine", "checksums.txt.gz"), gzipSync(readFileSync(written)));
  rmSync(written);
}

async function play(r: Recording, sink: string): Promise<void> {
  await runEngine({
    engine: r.engine.command,
    engineArgs: r.engine.args,
    replay: r.replay,
    out: join(r.work, "engine"),
    content: r.content,
    settings: settings(r, sink),
    archiveCache: archiveCache(r.root, r.engine.build),
  }).finally(() => placeChecksums(r));
}

// What a later look at the desync starts from: <work>/desync.json.
function writeDesync(r: Recording, desync: Desync): void {
  const { engineVersion: engine, gameVersion: game, map } = replayIdentity(r.replay);
  writeFileSync(
    join(r.work, "desync.json"),
    `${JSON.stringify({ ...desync, engine, game, map })}\n`,
  );
}

function verify(r: Recording): void {
  const run = join(r.work, "engine");
  const verdict = againstDemo(
    readChecksums(join(run, "checksums.txt.gz")),
    expectedOf(r.replay),
    gameEnd(run),
  );
  writeFileSync(join(r.work, "verify.txt"), `${verdict.lines.join("\n")}\n`);
  if (verdict.desync) writeDesync(r, verdict.desync);
  for (const line of verdict.lines) process.stderr.write(`${line}\n`);
  if (!verdict.ok)
    throw new ExitError("the replay's checksums do not match: no recording written", DESYNC_CODE);
}

async function playAndCheck(r: Recording): Promise<void> {
  await play(r, r.raw);
  if (!existsSync(r.raw) || statSync(r.raw).size === 0)
    throw new Error(`the engine wrote no recording (is the recorder linked? ${r.work}/engine)`);
  writeFileSync(`${r.raw}.complete`, "");
  verify(r);
  await checkRawFile(r.raw);
}

/** Records; the raw file and its markers as above. */
export async function record(r: Recording, minFreeGb = 8): Promise<void> {
  precheck(r);
  await requireSoundNode();
  checkMemory(minFreeGb);
  for (const f of [r.raw, `${r.raw}.complete`, `${r.raw}.failed`]) rmSync(f, { force: true });
  log(`recording ${r.replay}`);
  try {
    await playAndCheck(r);
  } catch (error) {
    writeFileSync(`${r.raw}.failed`, "");
    throw error;
  }
  log(`done: ${r.raw}`);
}
