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
const BUDGET = 200;
/** The same near a base, with bars and marks over 128 units and bars over 154 wrecks and rocks. */
const REPORTED_BUDGET = 500;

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
  const bytes = bytesPerCall(
    () => {
      now += 16;
      b.build(now, camera, SIZE);
    },
    FRAME_CALLS,
    BUDGET,
  );
  assert.ok(bytes < BUDGET, `${bytes} bytes per frame, budget ${BUDGET}`);
});

const LARGE: ViewSize = { width: 1280, height: 720, pixelRatio: 1 };
const PIXEL = { width: 1, height: 1, data: new Uint8Array(4) };

/** Looks at a base from near, every model loaded and its unit or wreck with what a page reports. */
function reported({ b, camera }: ReturnType<typeof builder>): void {
  b.build(0, camera, LARGE);
  for (const shapes of [b.shapes, b.featureShapes])
    for (let def = 0; def < shapes.count; def++) shapes.set(def, [0, 10, 0], 20, true);
  const units = [...b.mirror.ids.subarray(0, b.mirror.count)];
  const wrecks = [...b.liveFeatures.ids.subarray(0, b.liveFeatures.count)];
  const [x, y, z] = b.mirror.current.subarray((units[0] as number) * 4) as unknown as number[];
  camera.fit(x - 300, z - 300, x + 300, z + 300, y);
  b.icons.add("luaui/images/ranks/rank8.png", PIXEL);
  b.unitBars.set(units.map((id) => ({ id, bar: "shield", value: 0.5 })));
  b.frame.marks.set(units.map((id) => ({ id, mark: "rank", rank: 8 })));
  b.wreckBars.set(wrecks.map((id) => ({ id, bar: "reclaim", value: 0.5 })));
}

test("the bars and marks a page reports make no garbage per unit", () => {
  const { b, camera } = builder();
  reported({ b, camera });
  let now = 1000;
  const bytes = bytesPerCall(
    () => {
      now += 16;
      b.build(now, camera, LARGE);
    },
    FRAME_CALLS,
    REPORTED_BUDGET,
  );
  assert.ok(b.frame.marks.count > 5 && b.units.barCount > 40);
  assert.ok(bytes < REPORTED_BUDGET, `${bytes} bytes per frame, budget ${REPORTED_BUDGET}`);
});

test("the dump has builders at work, so the nano streams are built", () => {
  const { b, camera } = builder();
  b.build(1000, camera, SIZE);
  assert.equal(b.builders.count, 9);
});
