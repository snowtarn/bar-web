import assert from "node:assert/strict";
import { test } from "node:test";
import type { BlastCause } from "./blast-causes.ts";
import { BLAST_STYLES, type BlastStyleName } from "./blast-styles.ts";
import { Shape } from "./particle-systems.ts";

const has = (style: BlastStyleName, cause: BlastCause, shape: number): boolean =>
  BLAST_STYLES[style][cause].systems.some((s) => s.shape === shape);

const HITS: BlastCause[] = ["shell", "bullet", "beam", "missile", "smallMissile", "large"];

test("only deaths burn where wreckage is drawn", () => {
  for (const style of ["wreckage", "together"] as const) {
    assert.ok(HITS.every((cause) => !has(style, cause, Shape.billow)));
    for (const cause of ["smallDeath", "death", "largeDeath"] as const)
      assert.ok(has(style, cause, Shape.billow) && has(style, cause, Shape.chip));
  }
});

test("by weapon, shells throw dirt, lasers and missiles none", () => {
  assert.ok(has("weapon", "shell", Shape.jet));
  assert.ok(!has("weapon", "beam", Shape.jet) && !has("weapon", "missile", Shape.jet));
});

test("together, only large explosions have a shock wave", () => {
  assert.ok(has("together", "large", Shape.wave) && has("together", "largeDeath", Shape.wave));
  assert.ok(!has("together", "shell", Shape.wave) && !has("together", "death", Shape.wave));
});
