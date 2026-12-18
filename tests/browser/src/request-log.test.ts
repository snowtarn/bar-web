import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { requestLogger } from "./request-log.ts";

const served = { path: "/a", status: 200, bytes: 3, start: 1100, end: 1250 };

function logged(origin?: number) {
  const file = join(mkdtempSync(join(tmpdir(), "request-log-")), "log.jsonl");
  requestLogger(file, origin)?.(served as never);
  return JSON.parse(readFileSync(file, "utf8"));
}

test("times count from the origin given", () => {
  assert.deepEqual(logged(1000), { ...served, start: 100, end: 250 });
});

test("an origin of 0 keeps the wall-clock times", () => {
  assert.deepEqual(logged(0), served);
});
