import assert from "node:assert/strict";
import { test } from "node:test";
import { clearRecordings, newRecordingName } from "./recordings.mjs";

function storageOf(names, inUse) {
  const files = new Set(names);
  const root = {
    async *keys() {
      yield* files;
    },
    async removeEntry(name) {
      if (name === inUse) throw new Error("in use");
      files.delete(name);
    },
  };
  return { files, getDirectory: async () => root };
}

test("earlier recordings are deleted, the game's files and one still in use are not", async () => {
  const [old, used] = [newRecordingName(), newRecordingName()];
  const storage = storageOf([old, used, "content"], used);
  await clearRecordings(storage);
  assert.deepEqual([...storage.files], [used, "content"]);
});
