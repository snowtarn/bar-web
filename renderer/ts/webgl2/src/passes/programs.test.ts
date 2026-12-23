import assert from "node:assert/strict";
import { test } from "node:test";
import { PROGRAMS } from "./programs.ts";

const place = (name: keyof typeof PROGRAMS) => Object.keys(PROGRAMS).indexOf(name);

test("icons and the minimap are drawn with before the models and the effects", () => {
  for (const name of ["icons", "minimapMap", "minimapDots"] as const) {
    assert.ok(place(name) < place("units"), name);
  }
});
