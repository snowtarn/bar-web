// Makes a benchmark replay: the native engine plays the scenario and records it, with the logger's
// checksums of every frame beside it. Native, so that a wasm engine that plays the replay in sync
// is checked against another build of the engine, as with a replay of a real game.
//   <out>/benchmark-<name>.sdfz             the replay
//   <out>/benchmark-<name>.checksums.txt    every frame's checksum, a reference for `replay verify`
//   <out>/benchmark-<name>.index.json       an engine index with it alone (bench/index-file.ts)
//   <out>/run-<name>/                       the engine's run
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";
import { gunzipSync } from "node:zlib";
import { engineVersion } from "../../../../pages/player/data/demo.mjs";
import { checkMemory, runEngine } from "../record/run-engine.ts";
import { benchmarkIndex } from "./index-file.ts";
import { contentWithLogger, logFile, loggerFiles } from "./logger.ts";
import { type Scenario, scenarioScript } from "./scenario.ts";

export interface Making {
  name: string;
  scenario: Scenario;
  game: string;
  engine: string; // the native spring-headless
  content: string;
  out: string;
  speed: number;
}

/** The one replay the engine wrote. */
export function recordedDemo(writeDir: string): string {
  const demos = join(writeDir, "demos");
  const found = existsSync(demos) ? readdirSync(demos).filter((f) => f.endsWith(".sdfz")) : [];
  if (found.length !== 1) throw new Error(`${found.length} replays in ${demos}, expected one`);
  return join(demos, found[0] as string);
}

function writeIndex(replay: string, file: string, game: string): void {
  const demo = gunzipSync(readFileSync(replay));
  const index = benchmarkIndex(demo, basename(replay), { game, engine: engineVersion(demo) });
  writeFileSync(file, `${JSON.stringify(index, null, 1)}\n`);
}

/** Makes the replay; its path. */
export async function makeReplay(m: Making): Promise<string> {
  checkMemory(8);
  const run = join(m.out, `run-${m.name}`);
  const content = join(m.out, `run-${m.name}-content`);
  mkdirSync(m.out, { recursive: true });
  contentWithLogger(m.content, content, m.game);
  await runEngine({
    engine: m.engine,
    replay: `benchmark ${m.name}`,
    script: (port) => scenarioScript(m.scenario, m.game, port),
    files: loggerFiles(m.speed),
    out: run,
    content,
    settings: { RecordDemo: "1" },
  });
  const writeDir = join(run, "write-dir");
  const named = join(m.out, `benchmark-${m.name}`);
  const replay = `${named}.sdfz`;
  copyFileSync(recordedDemo(writeDir), replay);
  copyFileSync(logFile(writeDir, "checksums.txt"), `${named}.checksums.txt`);
  writeIndex(replay, `${named}.index.json`, m.game);
  return replay;
}
