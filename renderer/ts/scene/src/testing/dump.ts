// The conformance suite's dump (the 1v1 at frame 11,650: 128 units, 14
// projectiles) for tests of the frame builder, with no GPU and no browser.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { OrbitCamera } from "../camera/orbit-camera.ts";
import { FrameBuilder, type ViewSize } from "../frame/frame-builder.ts";
import { InterfaceReader } from "../reader/interface-reader.ts";

const DUMP = new URL("../../../../../tests/fixtures/conformance/cbb8.block.gz", import.meta.url);

export const SIZE: ViewSize = { width: 640, height: 360, pixelRatio: 1 };

/** A reader on the dump. */
export function dumpReader(): InterfaceReader {
  const bytes = gunzipSync(readFileSync(DUMP));
  return new InterfaceReader(bytes.buffer.slice(bytes.byteOffset), 0);
}

/** A builder on the dump, with room for `slots` units, features and projectiles to begin with. */
export function dumpBuilder(slots?: number): FrameBuilder {
  return new FrameBuilder(dumpReader(), slots);
}

/** A camera looking at the whole map, as the viewer starts. */
export function mapCamera(b: FrameBuilder): OrbitCamera {
  const camera = new OrbitCamera();
  const { width, height, squareSize } = b.heightmap;
  camera.fit(0, 0, (width - 1) * squareSize, (height - 1) * squareSize, 0);
  return camera;
}
