import assert from "node:assert/strict";
import { test } from "node:test";
import { playGame } from "./game-job.mjs";

const GAME = { id: "a1", claim: "c1", file: "x.sdfz", map: "Some Map 1.2", mostBytes: 10 };

function played({ size = 5, ...options } = {}) {
  const steps = [];
  const work = {
    clearRecordings: async () => steps.push("clear"),
    recordGame: async ({ map, info }) => {
      steps.push(`record ${info.map.fileName}`);
      return { checksums: "0 aa\n", map };
    },
    encodeRecording: async ({ fileName }) => {
      steps.push(`encode ${fileName}`);
      return { blob: { size }, sha256: "ab" };
    },
    upload: async (_api, claim) => steps.push(`upload ${claim}`),
  };
  const stages = [];
  const run = playGame(
    {
      api: { replayFile: async () => new Blob() },
      game: GAME,
      engine: {},
      signal: new AbortController().signal,
      onProgress: ({ stage }) => stages.push(stage),
      ...options,
    },
    work,
  );
  return { run, steps, stages };
}

test("a game is recorded, encoded and sent, and its file deleted", async () => {
  const { run, steps, stages } = played();
  assert.deepEqual(Object.keys(await run), ["download", "record", "encode", "upload"]);
  assert.deepEqual(steps, ["clear", "record some_map_1.2", "encode x.sdfz", "upload c1", "clear"]);
  assert.deepEqual(stages, ["download", "upload"]);
});

test("a package larger than the site takes is not sent", async () => {
  const { run, steps } = played({ size: 11 });
  await assert.rejects(run, { reason: "encode" });
  assert.equal(steps.at(-1), "clear");
});

test("a replay file that does not come is a failed download", async () => {
  const replayFile = async () => {
    throw new TypeError("Failed to fetch");
  };
  await assert.rejects(played({ api: { replayFile } }).run, { reason: "download" });
});
