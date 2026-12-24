import assert from "node:assert/strict";
import { test } from "node:test";
import { presetFor } from "./page-shell.mjs";

const blasts = (address) => presetFor("ultra", new URLSearchParams(address)).blasts;

test("the address chooses the style of ultra's explosions", () => {
  assert.equal(blasts("explosions=dirt"), "dirt");
});

test("without a style, or with an unknown one, ultra keeps its own", () => {
  assert.equal(blasts(""), "together");
  assert.equal(blasts("explosions=confetti"), "together");
});
