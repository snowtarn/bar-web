import assert from "node:assert/strict";
import { test } from "node:test";
import { createReadTrace } from "./read-trace.mjs";

test("reads are counted per file and per stretch of the engine's start", () => {
  const trace = createReadTrace();
  const a = { name: "a" };
  const b = { name: "b" };
  trace.read(a, 10, 1);
  trace.setStep("engine-archive");
  trace.read(a, 5, 2);
  trace.read(b, 7, 3);
  trace.setStep("engine-game");
  trace.read(a, 1, 4);
  trace.setStep("start");
  trace.read(a, 2, 5);
  const rows = trace.rows(
    (n) => n.name,
    () => 100,
  );
  assert.deepEqual(rows[0], {
    path: "a",
    size: 100,
    bytes: 18,
    calls: 4,
    first: 1,
    last: 5,
    bytesIn: { boot: 10, archive: 5, load: 1, play: 2 },
  });
  assert.equal(rows[1].bytesIn.archive, 7);
});

test("a step that is not one of the stretches leaves the stretch as it was", () => {
  const trace = createReadTrace();
  trace.setStep("engine-archive");
  trace.setStep("verify-files");
  trace.read({}, 1, 0);
  assert.deepEqual(
    trace.rows(
      () => "x",
      () => 1,
    )[0].bytesIn,
    { archive: 1 },
  );
});
