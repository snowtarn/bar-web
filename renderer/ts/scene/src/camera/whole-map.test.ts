import assert from "node:assert/strict";
import { test } from "node:test";
import { OrbitCamera } from "./orbit-camera.ts";
import { WholeMap } from "./whole-map.ts";

const MAP = { width: 7168, height: 7168 };
const UPRIGHT = 390 / 844;

function fitted() {
  const camera = new OrbitCamera();
  const wholeMap = new WholeMap();
  wholeMap.fit(camera, MAP, UPRIGHT);
  return { camera, wholeMap };
}

test("a camera left alone still shows the whole map, also once it has settled on the ground", () => {
  const { camera, wholeMap } = fitted();
  camera.settle(() => 120);
  assert.equal(wholeMap.shownBy(camera), true);
});

test("a camera somebody moved, zoomed or turned does not", () => {
  const moves: ((camera: OrbitCamera) => void)[] = [
    (camera) => camera.pan(10, 0),
    (camera) => camera.zoom(0.5),
    (camera) => camera.rotate(0.1, 0),
  ];
  for (const move of moves) {
    const { camera, wholeMap } = fitted();
    move(camera);
    assert.equal(wholeMap.shownBy(camera), false);
  }
});
