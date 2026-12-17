import assert from "node:assert/strict";
import { test } from "node:test";
import { deadline, deadlineError } from "./deadline.mjs";

test("the deadline reports the run's status at the time it passes", async () => {
  const run = { status: "starting" };
  const late = deadline(0, run);
  run.status = "download: 10 files";
  assert.deepEqual(await late, { error: deadlineError(0, "download: 10 files") });
});

test("without a limit the deadline never passes", async () => {
  const never = deadline(null, { status: "x" });
  const first = await Promise.race([never, Promise.resolve("other")]);
  assert.equal(first, "other");
});
