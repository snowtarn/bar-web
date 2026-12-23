import assert from "node:assert/strict";
import { test } from "node:test";
import { FORM_STEP, groundForm } from "./ground-form.ts";

const POINTS = 41;

// The form of a map whose height at the grid's point (x, z) is `heightAt`, read back by point.
function formOf(heightAt: (x: number, z: number) => number) {
  const side = (POINTS - 1) * FORM_STEP + 1;
  const heights = Float32Array.from({ length: side * side }, (_, i) =>
    heightAt((i % side) / FORM_STEP, Math.floor(i / side) / FORM_STEP),
  );
  const form = groundForm({ heights, width: side, height: side, squareSize: 8 });
  const read = (x: number, z: number) => {
    const at = 2 * (z * form.width + x);
    return { open: form.texels[at] as number, ridge: form.texels[at + 1] as number };
  };
  return { ...form, read };
}

test("flat ground sees the whole sky and is neither ridge nor hollow", () => {
  const { width, read } = formOf(() => 100);
  assert.equal(width, POINTS);
  assert.deepEqual(read(20, 20), { open: 255, ridge: 128 });
});

test("the foot of a cliff sees less of the sky, the ground far from it all of it", () => {
  const { read } = formOf((x) => (x > 20 ? 300 : 0));
  assert.ok(read(18, 20).open < 180);
  assert.equal(read(38, 20).open, 255);
});

test("a cliff's top edge is a ridge, its foot a hollow", () => {
  const { read } = formOf((x) => (x > 20 ? 300 : 0));
  assert.ok(read(22, 20).ridge > 160);
  assert.ok(read(19, 20).ridge < 96);
});
