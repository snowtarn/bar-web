import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { DESYNC_CODE, ExitError } from "../common/exit-error.ts";
import { tempDir } from "../common/testing.ts";
import { nothingPublished } from "./publish.ts";
import { ENCODE_ENV, launcher, stepEnv, stepFailed, stepTimes } from "./steps.ts";

test("the encode step gets the allocator settings, on top of the environment", () => {
  assert.deepEqual(stepEnv("encode", { PATH: "/bin" }), { PATH: "/bin", ...ENCODE_ENV });
});

test("the other steps keep the environment as it is", () => {
  const env = { PATH: "/bin" };
  for (const step of ["record", "assets", "stats", "textures"])
    assert.equal(stepEnv(step, env), env);
});

test("the engine goes before the other steps, by nice alone", () => {
  const priority = (step: string) => {
    const words = launcher({ work: "", log: () => {}, ran: [] }, step);
    return words.slice(0, words.indexOf("/usr/bin/time"));
  };
  assert.deepEqual(priority("record"), ["nice", "-n", "15"]);
  assert.deepEqual(priority("encode"), ["nice", "-n", "19"]);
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

test("a step that was killed without a word is named with its exit code", () => {
  const work = tempDir();
  writeFileSync(join(work, "assemble.log"), "");
  const error = stepFailed({ work, log: () => {}, ran: [] }, "assemble", 159);
  assert.match(error.message, /^assemble failed: no output, exit code 159 \(log: /);
});

test("a replay that plays back differently keeps its exit code up to the publish", () => {
  const work = tempDir();
  writeFileSync(join(work, "record.log"), "error: the replay's checksums do not match\n");
  const step = { work, log: () => {}, ran: [] };
  const codeOf = (error: Error) => (error instanceof ExitError ? error.code : null);
  assert.equal(codeOf(nothingPublished(stepFailed(step, "record", DESYNC_CODE))), DESYNC_CODE);
  assert.equal(codeOf(nothingPublished(stepFailed(step, "record", 137))), null);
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
