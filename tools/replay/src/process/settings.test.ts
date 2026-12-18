import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { tempDir } from "../common/testing.ts";
import { outputOf, readGiven, settingsOf } from "./settings.ts";

test("a path is a folder, s3:// a bucket with its prefix", () => {
  assert.deepEqual(outputOf("streams"), { kind: "folder", dir: resolve("streams") });
  assert.deepEqual(outputOf("s3://bucket/replays/", "https://r2.example"), {
    kind: "bucket",
    bucket: "bucket",
    prefix: "replays/",
    endpoint: "https://r2.example",
    region: "auto",
  });
  assert.equal((outputOf("s3://bucket", "https://r2.example") as { prefix: string }).prefix, "");
});

test("a bucket without its endpoint is refused", () => {
  assert.throws(() => outputOf("s3://bucket/x"), /needs --endpoint/);
});

test("the command line wins over the file, the file over the defaults", () => {
  const s = settingsOf(
    { recorder: "flag.zip" },
    { recorder: "file.zip", prDownloader: "pr.exe" },
    "/work",
  );
  assert.equal(s.recorder, "flag.zip");
  assert.equal(s.prDownloader, "pr.exe");
  assert.equal(s.root, resolve("/work"));
  assert.deepEqual(s.out, { kind: "folder", dir: join(resolve("/work"), "streams") });
});

test("a config file's unknown setting is refused, naming it", () => {
  const file = join(tempDir(), "settings.json");
  writeFileSync(file, JSON.stringify({ recorder: "r.zip", ouput: "x" }));
  assert.throws(() => readGiven(file), /unknown setting 'ouput'/);
  writeFileSync(file, JSON.stringify({ recorder: "r.zip", out: "x" }));
  assert.deepEqual(readGiven(file), { recorder: "r.zip", out: "x" });
});
