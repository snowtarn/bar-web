import assert from "node:assert/strict";
import { test } from "node:test";
import { OrbitCamera } from "../camera/orbit-camera.ts";
import { FrameOrderWorld } from "./order-world.ts";

const [WIDTH, HEIGHT] = [800, 400];

// Only the camera's part of the world is used here.
function seenBy(camera: OrbitCamera): FrameOrderWorld {
  const none = {} as never;
  const world = new FrameOrderWorld(none, none, none, () => false);
  camera.viewProjection(world.viewProjection, WIDTH / HEIGHT);
  world.pixelsPerUnit = HEIGHT / 2 / Math.tan(camera.fovY / 2);
  return world;
}

function pixelOf(m: Float32Array, p: Float32Array): [number, number] {
  const row = (r: number) =>
    (m[r] as number) * (p[0] as number) +
    (m[r + 4] as number) * (p[1] as number) +
    (m[r + 8] as number) * (p[2] as number) +
    (m[r + 12] as number);
  return [((row(0) / row(3) + 1) * WIDTH) / 2, ((1 - row(1) / row(3)) * HEIGHT) / 2];
}

test("a point is moved by as many pixels down as to the right, however the camera looks", () => {
  const camera = new OrbitCamera();
  Object.assign(camera, { yaw: 0.7, pitch: 0.6, distance: 900 });
  const world = seenBy(camera);
  const p = Float32Array.of(120, 30, -80, 16);
  const [x, y] = pixelOf(world.viewProjection, p);
  world.moveOnScreen(p);
  const [movedX, movedY] = pixelOf(world.viewProjection, p);
  assert.ok(Math.abs(movedX - x - 16) < 0.01, `${movedX - x} px right`);
  assert.ok(Math.abs(movedY - y - 16) < 0.01, `${movedY - y} px down`);
});
