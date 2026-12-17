import assert from "node:assert/strict";
import { test } from "node:test";
import { heightAt } from "./heights.ts";

test("the ground's height is the nearest heightmap vertex's", () => {
  const map = { heights: Float32Array.from([1, 2, 3, 4]), width: 2, height: 2, squareSize: 8 };
  assert.equal(heightAt(map, 7, 1), 2);
  assert.equal(heightAt(map, 100, 100), 4);
});
