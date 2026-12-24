import assert from "node:assert/strict";
import { test } from "node:test";
import { Look } from "../../../renderer/ts/scene/dist/index.js";
import { presetFor } from "./page-shell.mjs";

const blasts = (address) => presetFor("ultra", new URLSearchParams(address)).blasts;

test("the address chooses the style of ultra's explosions", () => {
  assert.equal(blasts("explosions=dirt"), "dirt");
});

test("without a style, or with an unknown one, ultra keeps its own", () => {
  assert.equal(blasts(""), "together");
  assert.equal(blasts("explosions=confetti"), "together");
});

const look = (name, address) => presetFor(name, new URLSearchParams(address)).look ?? 0;

test("the address turns the new shots on at any level, and nothing else", () => {
  for (const name of ["low", "medium", "high"]) {
    assert.equal(look(name, "shots=new"), Look.shotShapes);
    assert.equal(look(name, ""), 0);
  }
  assert.equal(look("ultra", "shots=new"), look("ultra", ""));
});
