import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { brotliDecompressSync } from "node:zlib";
import type { ReplayMessages } from "../../../../pages/player/data/replay-messages.mjs";
import { writeCursorTrack } from "./cursors.ts";

// Messages of two players: cursors [frame, player, x, z] and one move order.
function messages(cursors: number[][]): ReplayMessages {
  return {
    chat: [],
    cameras: [],
    cursors: cursors.flat(),
    commands: [{ frame: 2000, player: 1, command: 10, x: 64, z: 64 }],
    marks: [],
    lastFrame: 2500,
  };
}

test("the track is written as an index and Brotli parts with their sizes and hashes", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cursors-"));
  const index = await writeCursorTrack(
    messages([
      [10, 0, 100, 100],
      [2100, 1, 200, 300],
    ]),
    2500,
    dir,
  );
  const stored = JSON.parse(await readFile(join(dir, "cursors/index.json"), "utf8"));
  assert.deepEqual(stored, index);
  assert.deepEqual(
    [index.players, index.samples, index.clicks, index.parts.length],
    [[0, 1], 2, 1, 2],
  );
  const [first, second] = index.parts;
  assert.equal(second?.file, "cursors/0001.bin.br");
  assert.equal(second?.firstFrame, 1920);
  const bytes = await readFile(join(dir, second?.file ?? ""));
  assert.equal(bytes.length, second?.bytes);
  assert.equal(brotliDecompressSync(bytes)[0], 1); // the part's version
  assert.match(first?.sha256 ?? "", /^[0-9a-f]{64}$/);
});
