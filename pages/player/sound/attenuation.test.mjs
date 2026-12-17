import assert from "node:assert/strict";
import { test } from "node:test";
import { battleZoomScale, distanceGain, heightFactor, rolloffOf, varied } from "./attenuation.mjs";

test("full volume up to the reference distance, then OpenAL's inverse distance", () => {
  assert.equal(distanceGain(0, 5), 1);
  assert.equal(distanceGain(200, 5), 1);
  assert.equal(distanceGain(400, 5), 200 / (200 + 5 * 200));
});

test("a camera high above the ground lets sounds carry further", () => {
  assert.equal(heightFactor(300), 1);
  assert.equal(heightFactor(1200), 0.5);
  assert.equal(rolloffOf(1.4, 1200), 5 * 1.4 * 0.5);
});

test("BAR's battle volume falls as the camera zooms out, to 3 %", () => {
  assert.equal(battleZoomScale(0), 1);
  assert.equal(battleZoomScale(5000), 0.5);
  assert.equal(battleZoomScale(1e6), 0.03);
});

test("gain and pitch are drawn within base · (1 ± mod)", () => {
  assert.equal(
    varied(2, 0.5, () => 0),
    1,
  );
  assert.equal(
    varied(2, 0.5, () => 1),
    3,
  );
  assert.equal(
    varied(2, 0, () => 0),
    2,
  );
});
