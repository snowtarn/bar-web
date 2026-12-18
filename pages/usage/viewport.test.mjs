import assert from "node:assert/strict";
import { test } from "node:test";
import { viewportOf, widthClass } from "./viewport.mjs";

test("a viewport taller than wide is portrait, otherwise landscape", () => {
  assert.equal(viewportOf({ innerWidth: 390, innerHeight: 844 }).orientation, "portrait");
  assert.equal(viewportOf({ innerWidth: 844, innerHeight: 390 }).orientation, "landscape");
  assert.equal(viewportOf({ innerWidth: 800, innerHeight: 800 }).orientation, "landscape");
});

test("the width's class follows Material's breakpoints", () => {
  assert.equal(widthClass(390), "compact");
  assert.equal(widthClass(600), "medium");
  assert.equal(widthClass(839), "medium");
  assert.equal(widthClass(840), "expanded");
});
