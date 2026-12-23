import assert from "node:assert/strict";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { minimalReplay } from "../common/testing.ts";
import { benchmarkIndex } from "./index-file.ts";

test("the index names the replay by its id, with its game, engine and map", () => {
  const id = "ab".repeat(16);
  const demo = gunzipSync(minimalReplay({ id }));
  const { replays } = benchmarkIndex(demo, "b.sdfz", { game: "Game 1", engine: "2026.09.03" });
  assert.equal(replays.length, 1);
  assert.partialDeepStrictEqual(replays[0], {
    id,
    gameVersion: "Game 1",
    engine: "2026.09.03",
    demo: "demos/b.sdfz",
    mapFile: "starwatcher_1.0",
    playable: true,
  });
});
