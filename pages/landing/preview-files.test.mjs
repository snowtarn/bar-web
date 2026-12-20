import assert from "node:assert/strict";
import { test } from "node:test";
import { PREVIEW_BYTES, previewFiles } from "./preview-files.mjs";

const LIST = {
  files: [
    { path: "unittextures/arm_color.dds", url: "pool/0e/ed.gz", bytes: 4_051_132, group: "models" },
    { path: "unittextures/xmasball.dds", url: "pool/38/ba.gz", bytes: 120, group: "models" },
    { path: "objects3d/armpw.s3o", url: "pool/ab/cd.gz", bytes: 30_000, group: "models" },
  ],
};

test("a replay's previews are named from its asset list, in its content store", () => {
  assert.deepEqual(previewFiles(LIST, "https://data.example/content/"), [
    { url: "https://data.example/content/preview/512/pool/0e/ed.gz", bytes: PREVIEW_BYTES },
  ]);
});
