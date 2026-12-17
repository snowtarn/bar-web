import assert from "node:assert/strict";
import { test } from "node:test";
import type { TextureData } from "../../../scene/dist/index.js";
import { withoutBgra } from "./bgra.ts";

const texture = (format: GPUTextureFormat, bytes: number[]): TextureData => ({
  format,
  levels: [{ width: 1, height: 1, data: Uint8Array.from(bytes), bytesPerRow: 4, rowsPerImage: 1 }],
});

test("a BGRA texture becomes RGBA with red and blue swapped", () => {
  const rgba = withoutBgra(texture("bgra8unorm", [10, 20, 30, 40]));
  assert.equal(rgba.format, "rgba8unorm");
  assert.deepEqual([...(rgba.levels[0]?.data ?? [])], [30, 20, 10, 40]);
});

test("the BGRA texture's own bytes are left as they are", () => {
  const bgra = texture("bgra8unorm", [10, 20, 30, 40]);
  withoutBgra(bgra);
  assert.deepEqual([...(bgra.levels[0]?.data ?? [])], [10, 20, 30, 40]);
});

test("another format is taken as it is", () => {
  const rgba = texture("rgba8unorm", [1, 2, 3, 4]);
  assert.equal(withoutBgra(rgba), rgba);
});
