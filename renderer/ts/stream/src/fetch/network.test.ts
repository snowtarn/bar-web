// network.ts: reading a body whole still reports each piece as progress.
import assert from "node:assert/strict";
import { test } from "node:test";
import { collect } from "./network.ts";

function bodyOf(...pieces: number[][]): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      for (const p of pieces) controller.enqueue(new Uint8Array(p));
      controller.close();
    },
  });
}

test("collect joins the pieces of a body and reports progress for each", async () => {
  let progress = 0;
  const bytes = await collect(bodyOf([1, 2], [3], [4, 5]), () => progress++);
  assert.deepEqual([...bytes], [1, 2, 3, 4, 5]);
  assert.equal(progress, 3);
});

test("collect of a response without a body is empty", async () => {
  assert.equal((await collect(null, () => {})).length, 0);
});
