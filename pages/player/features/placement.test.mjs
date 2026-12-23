import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildable,
  extractorRequest,
  facingMark,
  footprintCorners,
  givenPlaces,
  givesLine,
  placementOf,
  placementRequest,
} from "./placement.mjs";

const at = (x, z, facing = 0, test = 3) => ({ x, y: 0, z, facing, test });

test("the request carries the building and the two ground points, rounded", () => {
  assert.equal(placementRequest(7, [10.4, 3, 20.6], [30, 5, 40]), "placement 7 10 21 30 40");
});

test("an answer is read as the building's places with their facing and test", () => {
  const text = JSON.stringify({
    def: 7,
    facing: 1,
    xsize: 4,
    zsize: 2,
    builds: [[96, 12, 64, 1, 0]],
  });
  assert.deepEqual(placementOf(text), {
    def: 7,
    snap: null,
    facing: 1,
    xsize: 4,
    zsize: 2,
    builds: [{ x: 96, y: 12, z: 64, facing: 1, test: 0 }],
  });
});

test("an extractor's answer says where the pointer's own place is, which it snapped from", () => {
  const text = JSON.stringify({
    def: 8,
    facing: 0,
    xsize: 2,
    zsize: 2,
    builds: [],
    snap: [1, 2, 3],
  });
  assert.deepEqual(placementOf(text).snap, [1, 2, 3]);
});

test("the extractor request carries the building and the ground point, rounded", () => {
  assert.equal(extractorRequest(8, [10.4, 3, 20.6]), "extractor 8 10 21");
});

test("a place the engine tests as blocked is not buildable; any other is", () => {
  assert.equal(buildable(at(0, 0, 0, 0)), false);
  assert.equal(buildable(at(0, 0, 0, 2)), true);
});

test("the footprint is half its size in squares of 8 around the place, turned with the facing", () => {
  assert.deepEqual(footprintCorners(at(96, 64), 4, 6), [
    [80, 40],
    [112, 40],
    [112, 88],
    [80, 88],
  ]);
  assert.deepEqual(footprintCorners(at(96, 64, 1), 4, 6)[0], [72, 48]);
});

test("the facing mark points out of the side the building faces", () => {
  // Facing south (+z) the tip is on the edge at z + 16; facing west (-x) at x - 16.
  assert.deepEqual(facingMark(at(0, 0), 4, 4)[1], [0, 16]);
  assert.deepEqual(facingMark(at(0, 0, 3), 4, 4)[1], [-16, 0]);
  const [left, , right] = facingMark(at(0, 0), 4, 4);
  assert.equal(left[1], right[1]);
});

test("the unit under the pointer goes with the request, none leaves it out", () => {
  assert.equal(placementRequest(7, [1, 0, 2], [3, 0, 4], 50), "placement 7 1 2 3 4 50");
  assert.equal(placementRequest(7, [1, 0, 2], [3, 0, 4]), "placement 7 1 2 3 4");
});

test("a line gives its blocked places too, a lone place only where it can be built", () => {
  const [free, blocked] = [{ test: 3 }, { test: 0 }];
  assert.deepEqual(givenPlaces([free, blocked]), [free, blocked]);
  assert.deepEqual(givenPlaces([blocked]), []);
  assert.deepEqual(givenPlaces([free]), [free]);
});

test("Shift with a drag gives a line, and with Ctrl a click does too", () => {
  assert.equal(givesLine({ shiftKey: true, ctrlKey: false }, true), true);
  assert.equal(givesLine({ shiftKey: true, ctrlKey: false }, false), false);
  assert.equal(givesLine({ shiftKey: true, ctrlKey: true }, false), true);
  assert.equal(givesLine({ shiftKey: false, ctrlKey: true }, true), false);
});
