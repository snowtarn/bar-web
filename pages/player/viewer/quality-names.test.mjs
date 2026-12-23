import assert from "node:assert/strict";
import { test } from "node:test";
import { qualityNames } from "./page-shell.mjs";

test("ultra is offered only where WebGPU draws", () => {
  assert.deepEqual(qualityNames("webgpu"), ["low", "medium", "high", "ultra"]);
  assert.deepEqual(qualityNames("webgl2"), ["low", "medium", "high"]);
});
