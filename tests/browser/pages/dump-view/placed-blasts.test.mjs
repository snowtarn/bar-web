import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { InterfaceReader } from "../../../../renderer/ts/scene/dist/index.js";
import { EventCopy } from "../../../../renderer/ts/scene/src/reader/shot-copies.ts";
import { parseAges, parseBlast, writeExplosion } from "./placed-blasts.mjs";

const FIXTURE = new URL("../../../fixtures/render-interface/v13-block.bin", import.meta.url);

function events(reader) {
  const copy = new EventCopy(1024);
  reader.readEvents(copy);
  return copy;
}

test("reads a blast and the ages", () => {
  assert.deepEqual(parseBlast("bomb:10:20:5"), { weapon: "bomb", x: 10, z: 20, after: 5 });
  assert.throws(() => parseBlast("bomb:10"), /not WEAPON:X:Z/);
  assert.deepEqual(parseAges("0,1,15"), [0, 1, 15]);
});

test("an explosion written into a block is the latest event read from it", () => {
  const { buffer } = Uint8Array.from(readFileSync(FIXTURE));
  const reader = new InterfaceReader(buffer, 0);
  const before = events(reader).count;
  writeExplosion(buffer, { id: 7, kind: 1, areaOfEffect: 60 }, { x: 10, z: 20 }, 5, 99);
  const { words, floats, count } = events(new InterfaceReader(buffer, 0));
  const last = (count - 1) * (words.length / 1024);
  assert.equal(count, before + 1);
  assert.equal(words[last], 99);
  assert.equal(words[last + 1], 1 | (1 << 8) | (7 << 16));
  assert.deepEqual([...floats.subarray(last + 2, last + 5)], [10, 5, 20]);
});
