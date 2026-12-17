import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { tempDir } from "../common/testing.ts";
import { ENCODE_ENV, stepEnv, stepFailed, stepTimes } from "./steps.ts";

test("the encode step gets the allocator settings, on top of the environment", () => {
  assert.deepEqual(stepEnv("encode", { PATH: "/bin" }), { PATH: "/bin", ...ENCODE_ENV });
});

test("the other steps keep the environment as it is", () => {
  const env = { PATH: "/bin" };
  for (const step of ["record", "assets", "stats", "textures"])
    assert.equal(stepEnv(step, env), env);
});

test("a failed step's error names its error line and its log", () => {
  const work = tempDir();
  const log = join(work, "record.log");
  writeFileSync(
    log,
    "Error: not recording: no map\n    at precheck (record.ts:42:11)\n\nNode.js v26\n",
  );
  const error = stepFailed({ work, log: () => {}, ran: [] }, "record");
  assert.equal(error.message, `record failed: Error: not recording: no map (log: ${log})`);
});

test("the times of the steps a run ran, a failed one's too, none of a step it skipped", () => {
  const work = tempDir();
  writeFileSync(join(work, "record.time"), "103.66 2273948 205.28 54.15\n");
  writeFileSync(
    join(work, "encode.time"),
    "Command exited with non-zero status 1\n140.3 1024 100 8\n",
  );
  writeFileSync(join(work, "stats.time"), "9 9 9 9\n");
  const times = stepTimes({ work, log: () => {}, ran: ["record", "encode", "assets"] });
  assert.deepEqual(times, {
    record: { seconds: 103.66, peakBytes: 2273948 * 1024, cpuSeconds: 259.43 },
    encode: { seconds: 140.3, peakBytes: 1024 * 1024, cpuSeconds: 108 },
  });
});
