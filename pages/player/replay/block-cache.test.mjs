import assert from "node:assert/strict";
import { test } from "node:test";
import { createBlockCache } from "./block-cache.mjs";

const FILE = Uint8Array.from({ length: 10 }, (_, i) => i);

function reader(cache) {
  const fetched = [];
  const fetchBlock = (start, end) => {
    fetched.push([start, end]);
    return FILE.slice(start, end);
  };
  const read = (position, length) => {
    const buffer = new Uint8Array(length);
    const n = cache.read("f", FILE.length, fetchBlock, buffer, 0, length, position);
    return [...buffer.subarray(0, n)];
  };
  return { read, fetched };
}

test("reads across blocks and stops at the end of the file", () => {
  const { read } = reader(createBlockCache({ blockSize: 4 }));
  assert.deepEqual(read(2, 5), [2, 3, 4, 5, 6]);
  assert.deepEqual(read(8, 5), [8, 9]);
  assert.deepEqual(read(12, 5), []);
});

test("a block is fetched once while it stays cached", () => {
  const { read, fetched } = reader(createBlockCache({ blockSize: 4 }));
  read(0, 2);
  read(2, 2);
  assert.deepEqual(fetched, [[0, 4]]);
});

test("the least recently used block is evicted", () => {
  const { read, fetched } = reader(createBlockCache({ blockSize: 4, maxBlocks: 2 }));
  read(0, 1); // block 0
  read(4, 1); // block 1
  read(0, 1); // block 0 again: now block 1 is the oldest
  read(8, 1); // block 2 evicts block 1
  read(0, 1);
  read(4, 1);
  assert.deepEqual(fetched, [
    [0, 4],
    [4, 8],
    [8, 12],
    [4, 8],
  ]);
});
