import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { SchemaWriter } from "../../../../renderer/ts/stream/src/format7/columns.ts";
import { FIXTURE } from "../../../../renderer/ts/stream/src/testing/recording.ts";
import { tempDir } from "../common/testing.ts";
import { startFile } from "../encode/format7/start-columns.ts";
import { fakeIndex } from "../testing/recordings.ts";
import { blockNames, recordingNames } from "./names.ts";

test("a recording's start names the ground's textures", () => {
  const dir = join(tempDir(), "recording");
  mkdirSync(dir);
  const schema = new SchemaWriter();
  const file = startFile(FIXTURE, schema);
  const start = { file: "start.bin", bytes: file.length, unpacked: file.length, sha256: "" };
  writeFileSync(join(dir, start.file), file);
  const index = { ...fakeIndex(), start, columns: schema.columns };
  writeFileSync(join(dir, "manifest.json"), JSON.stringify(index));
  assert.notEqual(blockNames(FIXTURE).mapFile, "");
  assert.deepEqual(recordingNames(dir), blockNames(FIXTURE));
});
