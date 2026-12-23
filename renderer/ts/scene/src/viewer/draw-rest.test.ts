import assert from "node:assert/strict";
import { test } from "node:test";
import { OrbitCamera } from "../camera/orbit-camera.ts";
import { AWAKE_MS, CameraWatch, DrawRest, REST_MS } from "./draw-rest.ts";

const PAUSED = true;
const FRAME_MS = 10;

// The frames drawn of a loop's, from `from` for `ms`.
function drawn(rest: DrawRest, from: number, ms: number, paused = PAUSED): number {
  let frames = 0;
  for (let now = from; now < from + ms; now += FRAME_MS) if (rest.due(now, paused)) frames++;
  return frames;
}

test("a running game draws every frame", () => {
  assert.equal(drawn(new DrawRest(), 0, 1000, !PAUSED), 100);
});

test("a paused game draws every frame for a while after a stir, then a few a second", () => {
  const rest = new DrawRest();
  rest.stir(0);
  assert.equal(drawn(rest, 0, AWAKE_MS), AWAKE_MS / FRAME_MS);
  assert.equal(drawn(rest, AWAKE_MS, 1000), 1000 / REST_MS);
});

test("a stir at rest is drawn with the next frame", () => {
  const rest = new DrawRest();
  assert.equal(rest.due(1000, PAUSED), true);
  assert.equal(rest.due(1010, PAUSED), false);
  rest.stir(1015);
  assert.equal(rest.due(1020, PAUSED), true);
});

test("the player's input stirs, until the listening ends", () => {
  for (const type of ["pointerdown", "pointermove", "pointerup", "wheel", "keydown", "keyup"]) {
    const rest = new DrawRest();
    const [target, listening] = [new EventTarget(), new AbortController()];
    rest.listen(target, listening.signal);
    const now = performance.now();
    rest.due(now, PAUSED);
    target.dispatchEvent(new Event(type));
    assert.equal(rest.due(now + 1, PAUSED), true, type);
    listening.abort();
    target.dispatchEvent(new Event(type));
    rest.due(now + 2 * AWAKE_MS, PAUSED);
    assert.equal(rest.due(now + 2 * AWAKE_MS + 1, PAUSED), false, `${type} after the end`);
  }
});

test("the camera's every move is seen once", () => {
  const camera = new OrbitCamera();
  const watch = new CameraWatch();
  watch.moved(camera);
  const moves: Record<string, () => void> = {
    pan: () => camera.pan(10, 0),
    turn: () => camera.rotate(0.1, 0),
    tilt: () => camera.rotate(0, 0.1),
    zoom: () => camera.zoom(0.9),
    "a place set": () => camera.target.set([1, 2, 3]),
    "the field of view": () => (camera.fovY = 1),
  };
  for (const [what, move] of Object.entries(moves)) {
    assert.equal(watch.moved(camera), false, `before ${what}`);
    move();
    assert.equal(watch.moved(camera), true, what);
  }
});
