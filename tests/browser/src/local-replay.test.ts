import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { recordedOf } from "../../../pages/shared/replay-lookup.mjs";
import { localDetails, writeLocalDetails } from "./local-replay.ts";
import { tempDir } from "./testing.ts";

const ID = "cbb8086b6cc2a20ac6cf46905768f95d";

test("the watch page reads the recording's folder from the details file", () => {
  assert.equal(recordedOf(localDetails(ID, "recordings/a/"))?.rec, "../recordings/a/");
  assert.equal(recordedOf(localDetails(ID, "/recording/x"))?.rec, "../recording/x/");
});

test("the details file is written under the site's replays folder", () => {
  const site = tempDir({});
  writeLocalDetails(site, ID, "recording/x");
  const written = JSON.parse(readFileSync(join(site, "replays", `${ID}.json`), "utf8"));
  assert.equal(written.id, ID);
});
