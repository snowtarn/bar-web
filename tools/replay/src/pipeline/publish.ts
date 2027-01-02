// One replay in, one published folder out (docs/pipeline.md), and the index of what the out
// root holds. Nothing is uploaded.
//
// Steps, each a command of this tool in a child process (steps.ts), in <out>/.work/<id>/<key>/:
//   record          the engine plays the replay, the recorder writes the raw recording
//   encode          the recording, one for every device
//   assets          the files the recording needs, by content hash (assets.json)
//   pack            the SHA-256 of the recording as one file (package/), to compare it by
//   stats           statistics and markers from the raw file, chat and cameras from the replay
//   early-textures  the phone textures of what the first frame uses, into the texture cache
//                   while the engine records (the textures step finds them there)
//   thumbnail       the map's minimap with the start positions
//   textures        the phone texture set (ASTC and ETC2 variants, phone-textures.json); made
//                   once per out root for what they are made from (<out>/.cache/phone-textures)
//   assemble        assets into <out>/content/, publish.json, the folder put in place
//   cursors         the players' cursors and clicks (cursors/), publish.json written again
//   index           <out>/replays/index.json and the lists, from every published folder
//
// record, encode, assets, stats and early-textures run at the same time: the readers follow the
// raw file as it is recorded, and what they made counts only once the checksums matched; then
// thumbnail and textures. With --low-memory each step runs alone, the readers once the raw file is
// complete, and early-textures is left out: the textures step makes them all. A finished replay
// (its publish.json is there) is skipped unless --force; its cursors are added if it has none, and
// the index is always made again. An out root holds one version (key) of a replay: assemble removes
// the replay's folders under other keys.
// With --package the recording was made elsewhere: `unpack` checks it and puts it in the place of
// record, encode and pack, and assets and stats read it instead of the raw file. Its folder is the
// same as one recorded here, but for the damage in stats.json (whole numbers).
// The same replay and options give the same bytes. One publish at a time per out root.
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { gzipSync } from "node:zlib";
import { ExitError } from "../common/exit-error.ts";
import { releaseLock, takeLock } from "../common/lock.ts";
import { extractedMap, filesUnder, mapArchive } from "../common/maps.ts";
import { barWebRoot, contentDir, resolveReplay } from "../common/workspace.ts";
import { checkRawFile } from "../encode/raw-file.ts";
import { replayIdentity } from "../encode/replay-identity.ts";
import { keyFor, keyName, keyPath } from "../publish/key.ts";
import { RAW_EXTENSION } from "../record/engine.ts";
import {
  compressorArgs,
  DRAFT_COMPRESSOR,
  engineThreadArgs,
  type PublishOptions,
  textureArgs,
} from "./options.ts";
import {
  marker,
  runInTurn,
  runStep,
  runTogether,
  type Step,
  type StepRun,
  stepDone,
  stepTime,
  stepTimes,
} from "./steps.ts";

export const STEPS = [
  "record",
  "encode",
  "pack",
  "unpack",
  "assets",
  "stats",
  "early-textures",
  "thumbnail",
  "textures",
  "assemble",
  "cursors",
  "index",
];

export interface Publish extends StepRun {
  o: PublishOptions;
  out: string;
  replay: string;
  id: string;
  map: string;
  keyName: string;
  keyDir: string;
  raw: string;
  stage: string; // the recording, staged
  content: string; // BAR's content folder
}

const log = (line: string) => process.stderr.write(`==> ${line}\n`);

/** The replay, its key and the run's paths. */
export function identify(o: PublishOptions): Publish {
  const out = resolve(o.out);
  const replay = resolveReplay(o.input);
  const identity = replayIdentity(replay);
  const key = keyFor(identity, o.draft ? DRAFT_COMPRESSOR : undefined);
  const work = join(out, ".work", identity.id, keyName(key));
  return {
    o,
    out,
    replay,
    id: identity.id,
    map: identity.map,
    keyName: keyName(key),
    keyDir: join(out, keyPath(key)),
    work,
    raw: o.raw ? resolve(o.raw) : join(work, `raw.${RAW_EXTENSION}`),
    stage: join(work, "stage"),
    content: contentDir(),
    log,
    ran: [],
  };
}

export const finished = (p: Publish) => existsSync(join(p.keyDir, "publish.json"));

const texturesMade = (p: Publish) => !p.o.noTextures;

/** The map's extracted files (once, in the cache). */
function mapDir(p: Publish): string {
  const archive = mapArchive(p.content, p.map);
  if (!archive)
    throw new Error(
      `map '${p.map}' is not in ${p.content}/maps (replay fetch fetches a replay's map)`,
    );
  return extractedMap(archive, barWebRoot());
}

const follow = (following: boolean) => (following ? ["--follow"] : []);

/** The folder of an earlier recording that failed goes; its engine's log stays as failed-engine.log. */
export function forgetEngineRun(work: string) {
  const engineLog = join(work, "record", "engine", "engine.log");
  if (existsSync(engineLog)) renameSync(engineLog, join(work, "failed-engine.log"));
  rmSync(join(work, "record"), { recursive: true, force: true });
}

async function record(p: Publish) {
  if (!stepDone(p, "record")) forgetEngineRun(p.work);
  return runStep(p, "record", [
    "record",
    "--work",
    join(p.work, "record"),
    "--raw-file",
    p.raw,
    ...engineThreadArgs(p.o),
    p.replay,
  ]);
}

async function encode(p: Publish, following: boolean) {
  if (!stepDone(p, "encode")) rmSync(p.stage, { recursive: true, force: true });
  return runStep(p, "encode", [
    "encode",
    p.raw,
    p.stage,
    "--replay",
    p.replay,
    "--threads",
    String(p.o.threads),
    "--stable-players",
    ...follow(following),
    ...compressorArgs(p.o),
  ]);
}

// assets.json into its own folder: the stage is written by encode at the same time.
async function assets(p: Publish, following: boolean) {
  if (!stepDone(p, "assets"))
    for (const dir of ["store", "assets"])
      rmSync(join(p.work, dir), { recursive: true, force: true });
  return runStep(p, "assets", [
    "assets",
    p.o.package ? p.stage : p.raw,
    join(p.work, "assets"),
    "--replay",
    p.replay,
    "--content",
    p.content,
    "--map",
    mapDir(p),
    "--store",
    join(p.work, "store"),
    "--early",
    join(p.work, "early-assets.json"),
    ...follow(following),
  ]);
}

async function stats(p: Publish, following: boolean) {
  if (!stepDone(p, "stats")) {
    rmSync(join(p.work, "stats"), { recursive: true, force: true });
    mkdirSync(join(p.work, "stats"), { recursive: true });
  }
  return runStep(p, "stats", [
    "stats",
    ...(p.o.package ? [p.stage] : ["--raw", p.raw]),
    "--replay",
    p.replay,
    "--out",
    join(p.work, "stats"),
    ...follow(following),
  ]);
}

// Before the stage gets anything that the encoder did not write. A raw file that was given has no
// checksums beside it.
async function pack(p: Publish) {
  if (p.o.raw) return;
  await runStep(p, "pack", [
    "pack",
    p.stage,
    packageHashFile(p),
    "--checksums",
    join(p.work, "record", "engine", "checksums.txt.gz"),
    "--hash",
  ]);
}

const packageHashFile = (p: Publish) => join(p.work, "package.sha256");

/** What the recording's package would be named by; null when it is not known. */
export const packageHash = (p: Publish): string | null =>
  existsSync(packageHashFile(p)) ? readFileSync(packageHashFile(p), "utf8").trim() : null;

async function unpack(p: Publish, file: string) {
  if (!stepDone(p, "unpack")) rmSync(p.stage, { recursive: true, force: true });
  await runStep(p, "unpack", ["unpack", file, p.stage, "--replay", p.replay]);
}

const textureCache = (p: Publish) => [
  "--cache",
  join(p.out, ".cache", "phone-textures"),
  "--cache-files",
  join(p.out, "content"),
];

/** Waits for the asset step's list of the first frame; false once that step ended without one. */
export async function earlyList(p: Publish): Promise<boolean> {
  const list = join(p.work, "early-assets.json");
  while (!existsSync(list)) {
    const over = [marker(p, "assets", "ended"), marker(p, "assets", "done"), `${p.raw}.failed`];
    if (over.some((f) => existsSync(f))) return false;
    await sleep(1000);
  }
  return true;
}

async function earlyTextures(p: Publish) {
  if (stepDone(p, "early-textures")) return runStep(p, "early-textures", []);
  if (!(await earlyList(p))) {
    log("the asset step ended without a list of the first frame: nothing made early");
    writeFileSync(marker(p, "early-textures", "done"), "");
    return;
  }
  return runStep(p, "early-textures", [
    "textures",
    "--list",
    join(p.work, "early-assets.json"),
    "--raw",
    p.raw,
    "--store",
    join(p.work, "store"),
    "--out",
    join(p.work, "early-textures.json"),
    ...textureCache(p),
    ...textureArgs(p.o),
  ]);
}

/** The steps that read the raw file: early-textures with them when the texture set is made and
 * steps run at the same time. */
export function readers(p: Publish, following: boolean): Step[] {
  const steps: Step[] = [
    ["encode", () => encode(p, following)],
    ["assets", () => assets(p, following)],
    ["stats", () => stats(p, following)],
  ];
  if (texturesMade(p) && !p.o.lowMemory) steps.push(["early-textures", () => earlyTextures(p)]);
  return steps;
}

const runSteps = (p: Publish, steps: Step[]) =>
  p.o.lowMemory ? runInTurn(steps) : runTogether(p, steps);

// A new asset step's list of the first frame is waited for, not an old one.
function forgetEarlyList(p: Publish) {
  if (stepDone(p, "assets")) return;
  rmSync(join(p.work, "early-assets.json"), { force: true });
  rmSync(marker(p, "assets", "ended"), { force: true });
}

/** Whether this run records: no raw file given, and none recorded and checked before. */
const mustRecord = (p: Publish) => !p.o.raw && !(stepDone(p, "record") && existsSync(p.raw));

/** The publish's error for a failed recording, with its exit code. */
export function nothingPublished(error: Error): Error {
  const message = `record failed: nothing is published (${error.message})`;
  return error instanceof ExitError ? new ExitError(message, error.code) : new Error(message);
}

// Nothing of an earlier recording counts for a new one.
function forgetRecording(p: Publish) {
  for (const s of ["record", "encode", "pack", "assets", "stats", "early-textures"])
    rmSync(marker(p, s, "done"), { force: true });
  for (const f of [p.raw, `${p.raw}.complete`, `${p.raw}.failed`]) rmSync(f, { force: true });
}

// Records, and encodes and lists the assets from the raw file as it grows; a failed recording
// marks the raw file failed, which ends its readers.
async function recordAndRead(p: Publish) {
  forgetEarlyList(p);
  // The readers' failure is held until the recording ended, as they may fail before it does.
  const reading = runTogether(p, readers(p, true)).then(
    () => null,
    (error: unknown) => error,
  );
  try {
    await record(p);
  } catch (error) {
    writeFileSync(`${p.raw}.failed`, "");
    await reading;
    throw nothingPublished(error as Error);
  }
  const failed = await reading;
  if (failed) throw failed;
}

const recordAlone = (p: Publish) =>
  record(p).catch((error: Error) => {
    throw nothingPublished(error);
  });

async function readRawFile(p: Publish) {
  if (mustRecord(p)) {
    forgetRecording(p);
    if (!p.o.lowMemory) return recordAndRead(p);
    await recordAlone(p);
  }
  if (p.o.raw) {
    await checkRawFile(p.raw);
    log(`record: using ${p.raw}`);
  }
  forgetEarlyList(p);
  await runSteps(p, readers(p, false));
}

// A recording made elsewhere is read one step after the other, as with --low-memory: nobody waits
// for it.
async function readPackage(p: Publish, file: string) {
  await unpack(p, file);
  await assets(p, false);
  await stats(p, false);
}

async function readRecording(p: Publish) {
  if (p.o.package) return readPackage(p, p.o.package);
  await readRawFile(p);
  await pack(p);
}

// The asset list and the statistics join the recording once it is made.
function placeSideFiles(p: Publish) {
  const copy = (from: string, name: string) =>
    writeFileSync(join(p.stage, name), readFileSync(join(p.work, from, name)));
  copy("assets", "assets.json");
  copy("stats", "stats.json");
  copy("stats", "cameras.json");
}

// The map's SMF file that the asset list names, in the extracted map.
function smfOf(p: Publish): string {
  const list = JSON.parse(readFileSync(join(p.stage, "assets.json"), "utf8")) as { map: string };
  const dir = mapDir(p);
  const wanted = list.map.toLowerCase();
  const found = filesUnder(dir).find((f) => `/${f.toLowerCase()}`.endsWith(`/${wanted}`));
  if (!found) throw new Error(`the map's file ${list.map} is not in the extracted map`);
  return join(dir, found);
}

async function thumbnail(p: Publish) {
  return runStep(p, "thumbnail", [
    "thumbnail",
    p.stage,
    "--smf",
    smfOf(p),
    "--out",
    join(p.stage, "thumbnail.png"),
  ]);
}

async function textures(p: Publish) {
  return runStep(p, "textures", [
    "textures",
    "--recording",
    p.stage,
    "--store",
    join(p.work, "store"),
    ...textureCache(p),
    ...textureArgs(p.o),
  ]);
}

async function sideFiles(p: Publish) {
  if (texturesMade(p))
    return runSteps(p, [
      ["thumbnail", () => thumbnail(p)],
      ["textures", () => textures(p)],
    ]);
  log("textures: SKIPPED (--no-textures); the folder gets an empty phone-textures.json");
  await thumbnail(p);
}

async function assemble(p: Publish) {
  if (!stepDone(p, "assemble") && finished(p)) rmSync(p.keyDir, { recursive: true });
  return runStep(p, "assemble", [
    "assemble",
    p.stage,
    "--root",
    p.out,
    "--replay",
    p.replay,
    "--pool",
    p.content,
    "--store",
    join(p.work, "store"),
    ...(p.o.noGround ? ["--no-ground"] : []),
  ]);
}

// The cursors of a folder that has none (also one published before they were made).
async function cursors(p: Publish) {
  if (existsSync(join(p.keyDir, "cursors", "index.json"))) return;
  rmSync(marker(p, "cursors", "done"), { force: true });
  await runStep(p, "cursors", ["cursors", p.keyDir, "--replay", p.replay]);
}

/** The newest game among the published folders: the index's time, so that it is reproducible. */
export function newestGame(out: string): string {
  const recordings = join(out, "recordings");
  const manifests = existsSync(recordings)
    ? readdirSync(recordings, { recursive: true, encoding: "utf8" }).filter(
        (f) => f.split("/").length === 4 && f.endsWith("/publish.json"),
      )
    : [];
  const dates = manifests.map(
    (f) =>
      (JSON.parse(readFileSync(join(recordings, f), "utf8")) as { summary: { date: string } })
        .summary.date,
  );
  return dates.sort().at(-1) ?? new Date().toISOString();
}

// Cheap and always made again, so the index is current whenever a publish ends.
async function index(p: Publish) {
  rmSync(marker(p, "index", "done"), { force: true });
  return runStep(p, "index", [
    "index",
    p.out,
    "--content",
    join(p.out, "content"),
    "--generated",
    newestGame(p.out),
  ]);
}

function prepareForce(p: Publish) {
  if (!p.o.force) return;
  for (const s of STEPS)
    if (!(s === "record" && existsSync(p.raw))) rmSync(marker(p, s, "done"), { force: true });
  rmSync(p.stage, { recursive: true, force: true });
}

// The work files go; the engine's log stays (the exporter's and recorder's times per frame).
function cleanUp(p: Publish) {
  if (!p.o.raw && !p.o.keepRaw)
    for (const f of [p.raw, `${p.raw}.complete`, `${p.raw}.failed`]) rmSync(f, { force: true });
  const engineLog = join(p.work, "record", "engine", "engine.log");
  if (existsSync(engineLog))
    writeFileSync(join(p.work, "record", "engine.log.gz"), gzipSync(readFileSync(engineLog)));
  for (const f of [
    "stage",
    "store",
    "assets",
    "stats",
    "record/engine",
    "early-assets.json",
    "early-textures.json",
  ])
    rmSync(join(p.work, f), { recursive: true, force: true });
}

/** Per-step wall time, peak memory and CPU time, then the published sizes. */
export function report(p: Publish): string {
  const row = (cells: string[]) =>
    `${(cells[0] as string).padEnd(12)} ${cells
      .slice(1)
      .map((c) => c.padStart(10))
      .join(" ")}`;
  const lines = [row(["step", "seconds", "peak_MiB", "cpu_s"])];
  for (const s of STEPS) {
    const time = stepTime(p, s);
    if (!time) continue;
    const mib = String(Math.floor(time.peakBytes / 2 ** 20));
    lines.push(row([s, time.seconds.toFixed(2), mib, time.cpuSeconds.toFixed(2)]));
  }
  const t = (
    JSON.parse(readFileSync(join(p.keyDir, "publish.json"), "utf8")) as {
      totals: { files: number; bytes: number; content: { files: number; bytes: number } };
    }
  ).totals;
  lines.push(
    `files ${t.files}, ${t.bytes} bytes; content ${t.content.files} files, ${t.content.bytes} bytes`,
  );
  return `${lines.join("\n")}\n`;
}

async function publishSteps(p: Publish) {
  if (finished(p) && !p.o.force) {
    log(`${p.id} is published as ${p.keyName}: skipped (--force makes it again)`);
    cleanUp(p);
    await cursors(p);
    await index(p);
    return;
  }
  prepareForce(p);
  await readRecording(p);
  placeSideFiles(p);
  await sideFiles(p);
  await assemble(p);
  await cursors(p);
  cleanUp(p);
  await index(p);
  const text = report(p);
  writeFileSync(join(p.work, "report.txt"), text);
  process.stdout.write(text);
}

/** The last line of a publish's output, also of a failed one, for the job: the steps it ran and
 * their times, and the recording's package by its SHA-256. */
export const timesLine = (p: Publish) =>
  `${JSON.stringify({ steps: stepTimes(p), package: packageHash(p) })}\n`;

/** Publishes, holding the out root's lock. */
export async function publish(p: Publish): Promise<void> {
  mkdirSync(p.work, { recursive: true });
  const lock = join(p.out, ".publish.lock");
  if (!takeLock(lock)) throw new Error(`another publish is running on ${p.out}`);
  try {
    await publishSteps(p);
  } finally {
    process.stdout.write(timesLine(p));
    releaseLock(lock);
  }
}
