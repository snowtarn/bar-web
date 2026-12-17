import assert from "node:assert/strict";
import { test } from "node:test";
import { EXIT } from "./config.ts";
import { parseOptions } from "./options.ts";
import { defaultOutDir, runSuite } from "./run.ts";
import { closedPort } from "./testing.ts";

test("host Chrome not running makes the run pending", async () => {
  const options = parseOptions(["--cdp", `http://127.0.0.1:${await closedPort()}`]);
  assert.equal(await runSuite(options), EXIT.pending);
});

test("reports go to a dated directory under runs/", () => {
  process.env.BAR_WEB_ROOT = "/w";
  const out = defaultOutDir("host", new Date("2026-11-28T09:08:07.123Z"));
  assert.equal(out, "/w/runs/2026-11-28-browser-test/host-090807");
});
