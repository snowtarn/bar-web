// The engine index of one benchmark replay (index/engine-index.ts), so that the engine page plays
// it from its link, as it plays a mirrored replay: /replays/engine/<id>?index=<the file's address>.
import { expectedFromDemo } from "../../../../pages/player/data/demo.mjs";
import { archiveStem, gameId } from "../../../../pages/player/data/replay-info.mjs";
import { buildEngineIndex, type EngineIndex } from "../index/engine-index.ts";
import { demoTimes, isoDate } from "../publish/demo-header.ts";
import { BENCHMARK_MAP } from "./scenario.ts";

const FRAMES_PER_SECOND = 30;

/** The index naming the unpacked replay `demo`, kept as demos/<fileName> in the content folder. */
export function benchmarkIndex(
  demo: Uint8Array,
  fileName: string,
  versions: { game: string; engine: string },
): EngineIndex {
  const date = isoDate(demoTimes(demo).unixTime);
  const { lastFrame } = expectedFromDemo(demo, fileName);
  const replay = {
    ...versions,
    id: gameId(demo),
    date,
    uploaded: date,
    map: BENCHMARK_MAP,
    mapFile: archiveStem(BENCHMARK_MAP),
    durationS: Math.round(lastFrame / FRAMES_PER_SECOND), // the header has none: the game was quit
    teams: [["Benchmark"], ["Null"]],
    demo: `demos/${fileName}`,
    bytes: demo.length,
  };
  return buildEngineIndex([replay], () => ({ playable: true }));
}
