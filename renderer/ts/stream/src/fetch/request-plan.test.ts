import assert from "node:assert/strict";
import { test } from "node:test";
import { bufferManifest, main, WORLD, WORLD_BYTES } from "../testing/buffer-manifest.ts";
import { type PlanInput, plan } from "./request-plan.ts";

// A plan over three 8 s chunks, from before the first frame, with nothing held.
function planned(over: Partial<PlanInput> = {}) {
  return plan({
    manifest: bufferManifest([1000, 1000, 1000]),
    frame: -1,
    awaited: [],
    taken: () => false,
    budgetBytes: 1e9,
    urgentUntil: 239,
    aheadUntil: 1e9,
    readAhead: true,
    ...over,
  });
}

const names = (over: Partial<PlanInput>) => planned(over).map((w) => w.name);

test("what the decoder waits for comes first", () => {
  const start = "start.bin.br";
  assert.deepEqual(planned({ awaited: [start] })[0], { name: start, priority: "high" });
});

test("the next seconds are asked for at high priority, further chunks at low", () => {
  assert.deepEqual(planned({ urgentUntil: 240 }), [
    { name: WORLD, priority: "high" },
    { name: main(0), priority: "high" },
    { name: main(1), priority: "high" },
    { name: main(2), priority: "low" },
  ]);
});

test("a world file that chunks share comes once, before the first of them", () => {
  assert.deepEqual(names({ frame: 239 }), [WORLD, main(1), main(2)]);
});

test("files held or under way are not asked for", () => {
  assert.deepEqual(names({ taken: (n) => n === main(0) }), [WORLD, main(1), main(2)]);
});

test("without reading ahead only the awaited files are asked for", () => {
  assert.deepEqual(names({ readAhead: false, awaited: [main(2)] }), [main(2)]);
});

test("no more is asked for than fits the budget, however soon it is needed", () => {
  const twoChunks = WORLD_BYTES + 2500;
  assert.deepEqual(names({ budgetBytes: twoChunks, urgentUntil: 1e9 }), [WORLD, main(0), main(1)]);
});

test("what is held of the chunks that fit makes no room for further ones", () => {
  const budgetBytes = WORLD_BYTES + 2500;
  assert.deepEqual(names({ budgetBytes, taken: (n) => n !== main(1) }), [main(1)]);
});

test("the chunk at the play head is asked for even when it is over the budget", () => {
  assert.deepEqual(names({ budgetBytes: 1 }), [WORLD, main(0)]);
});
