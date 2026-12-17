// What a drawn frame allocates in the frame builder (no GPU, no browser), on the
// conformance suite's dump (the 1v1 at frame 11,650: 128 units, 9 builders at
// work, 14 projectiles, 3 of them added for the projectile view). The frame
// builder is meant to make no garbage: the budget is lowered after each fix of
// an allocating item, so an item that starts to allocate again shows here.
// Bytes per build, measured as in testing/alloc-meter.ts (docs/renderer.md).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { OrbitCamera } from "../camera/orbit-camera.ts";
import { InterfaceReader } from "../reader/interface-reader.ts";
import { bytesPerCall, FRAME_CALLS } from "../testing/alloc-meter.ts";
import { FrameBuilder, type ViewSize } from "./frame-builder.ts";

const DUMP = new URL("../../../../../tests/fixtures/conformance/cbb8.block.gz", import.meta.url);
const SIZE: ViewSize = { width: 640, height: 360, pixelRatio: 1 };

/** Bytes per drawn frame the builder may allocate on the dump. */
const BUDGET = 320;

function builder(): { b: FrameBuilder; camera: OrbitCamera } {
  const bytes = gunzipSync(readFileSync(DUMP));
  const b = new FrameBuilder(new InterfaceReader(bytes.buffer.slice(bytes.byteOffset), 0));
  const camera = new OrbitCamera();
  const { width, height, squareSize } = b.heightmap;
  camera.fit(0, 0, (width - 1) * squareSize, (height - 1) * squareSize, 0);
  return { b, camera };
}

test("a drawn frame allocates no more than its budget", () => {
  const { b, camera } = builder();
  let now = 1000;
  const bytes = bytesPerCall(() => {
    now += 16;
    b.build(now, camera, SIZE);
  }, FRAME_CALLS);
  assert.ok(bytes < BUDGET, `${bytes} bytes per frame, budget ${BUDGET}`);
});

test("the dump has builders at work, so the nano streams are built", () => {
  const { b, camera } = builder();
  b.build(1000, camera, SIZE);
  assert.equal(b.builders.count, 9);
});
