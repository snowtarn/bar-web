import assert from "node:assert/strict";
import { test } from "node:test";
import { lightLook } from "../../../scene/dist/effects/light-looks.js";
import { LARGE_BLAST_FRAMES } from "./large-blast.ts";

const weapon = {
  present: true,
  harmless: false,
  nuclear: false,
  kind: 1,
  colour: [1, 1, 1],
  size: 5,
  thickness: 1,
  areaOfEffect: 1280,
  range: 1000,
  name: "",
};

test("a large blast is kept for as long as its light burns", () => {
  for (const given of [
    { nuclear: true },
    { name: "juno_pulse" },
    { name: "advancedfusionexplosion" },
  ]) {
    const look = lightLook({ ...weapon, ...given } as unknown as Parameters<typeof lightLook>[0]);
    assert.ok(look.blast && look.blast.life <= LARGE_BLAST_FRAMES, JSON.stringify(given));
  }
});
