import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { tempDir } from "../common/testing.ts";
import { rootOfConfig } from "./cli/bucket-root.ts";
import { indexedRecordings, recordingsOf } from "./indexed-recordings.ts";
import { FolderStore } from "./store.ts";

test("every recording the replay index lists", async () => {
  const root = tempDir();
  mkdirSync(join(root, "replays"));
  const index = { replays: [{ rec: "../recordings/aa/e/k/" }] };
  writeFileSync(join(root, "replays", "index.json"), JSON.stringify(index));
  assert.deepEqual(await indexedRecordings(new FolderStore(root)), ["recordings/aa/e/k"]);
});

test("a replay's recordings are picked by its id; an id without one is an error", () => {
  const all = ["recordings/aa/e/k1", "recordings/aa/e/k2", "recordings/bb/e/k"];
  assert.deepEqual(recordingsOf(all, ["aa"]), ["recordings/aa/e/k1", "recordings/aa/e/k2"]);
  assert.throws(() => recordingsOf(all, ["cc"]), /replay cc/);
});

test("the jobs' upload file names the bucket as a root", () => {
  const where = rootOfConfig({ endpoint: "https://a.r2", bucket: "data", prefix: "" });
  assert.deepEqual(where, { root: "s3://data/", endpoint: "https://a.r2", region: "auto" });
});
