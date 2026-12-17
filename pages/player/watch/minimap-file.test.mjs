import assert from "node:assert/strict";
import { test } from "node:test";
import { fetchMinimap, minimapLevels } from "./minimap-file.mjs";

test("nine levels from 1024 down to 4 px, as the SMF holds them", () => {
  const levels = minimapLevels(new Uint8Array(699_048));
  assert.equal(levels.length, 9);
  assert.deepEqual(
    levels.map((l) => [l.width, l.byteLength]),
    [
      [1024, 524_288],
      [512, 131_072],
      [256, 32_768],
      [128, 8_192],
      [64, 2_048],
      [32, 512],
      [16, 128],
      [8, 32],
      [4, 8],
    ],
  );
  assert.equal(levels[1].offset, 524_288);
  assert.equal(levels[0].bytesPerRow, 2048);
});

test("a file of the wrong size is refused", () => {
  assert.throws(() => minimapLevels(new Uint8Array(1000)), /ends at 1000 bytes/);
  assert.throws(() => minimapLevels(new Uint8Array(699_049)), /1 bytes too many/);
});

test("a missing file says which and why", async () => {
  const fetchFn = async () => ({ ok: false, status: 404 });
  await assert.rejects(fetchMinimap("/m.br", fetchFn), /minimap \(\/m.br\): HTTP 404/);
});
