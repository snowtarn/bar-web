// What a drawn frame allocates in the frame builder when its projectiles
// are drawn as their weapon's model: the conformance suite's dump (the 1v1 at
// frame 11,652, with a rocket, a missile and a starburst rocket added) with
// every projectile model loaded as a stand-in. Its own
// file, so its own process: V8's optimisation of the builder after another
// builder's 1.6 million frames in the same process is not the page's.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { OrbitCamera } from "../camera/orbit-camera.ts";
import { FrameBuilder, type ViewSize } from "../frame/frame-builder.ts";
import type { ModelMesh } from "../models/model-mesh.ts";
import { InterfaceReader } from "../reader/interface-reader.ts";
import { bytesPerCall, FRAME_CALLS } from "../testing/alloc-meter.ts";

const DUMP = new URL("../../../../../tests/fixtures/conformance/cbb8.block.gz", import.meta.url);
const SIZE: ViewSize = { width: 640, height: 360, pixelRatio: 1 };

/** The frame builder's budget (frame-allocation.test.ts). */
const BUDGET = 320;

// A one-piece model of radius 4.
const SHELL: ModelMesh = {
  vertices: new Float32Array(0),
  indices: new Uint16Array(0),
  bounds: { min: [-4, -4, -4], max: [4, 4, 4], centre: [0, 0, 0], radius: 4 },
  parents: Int32Array.of(-1),
  offsets: new Float32Array(3),
  pieceNames: [""],
  drawRadius: 4,
};

test("with its projectiles drawn as models, a drawn frame allocates no more than its budget", () => {
  const { b, camera } = builder();
  b.build(1000, camera, SIZE); // reads the weapon table
  b.projectileModels.weapons.names.forEach((_, model) => {
    b.addModel(b.projectileModels.keyOf(model), SHELL);
  });
  b.projectileModels.minPixels = 0;
  let now = 1000;
  const bytes = bytesPerCall(
    () => {
      now += 16;
      b.build(now, camera, SIZE);
    },
    FRAME_CALLS,
    BUDGET,
  );
  assert.ok(b.projectileModels.modelCount > 0, "no projectile drawn as a model");
  assert.ok(bytes < BUDGET, `${bytes} bytes per frame, budget ${BUDGET}`);
});

function builder(): { b: FrameBuilder; camera: OrbitCamera } {
  const bytes = gunzipSync(readFileSync(DUMP));
  const b = new FrameBuilder(new InterfaceReader(bytes.buffer.slice(bytes.byteOffset), 0));
  const camera = new OrbitCamera();
  const { width, height, squareSize } = b.heightmap;
  camera.fit(0, 0, (width - 1) * squareSize, (height - 1) * squareSize, 0);
  return { b, camera };
}
