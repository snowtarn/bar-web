import assert from "node:assert/strict";
import { test } from "node:test";
import { Viewer } from "./viewer.ts";

// The keyboard feature asks the viewer which keys are the camera's (pages' engine-keys.mjs): a
// setter alone reads back as undefined, and every arrow then went to the engine instead.
// The usage statistics and the debug mode put their own onLost before the page's: a setter alone
// lost the page's, and with it the card that says so.
test("the camera's keys, edge scrolling and onLost read back as set", () => {
  for (const name of ["cameraKeys", "edgeScroll", "onLost"]) {
    const property = Object.getOwnPropertyDescriptor(Viewer.prototype, name);
    assert.equal(typeof property?.get, "function", name);
    assert.equal(typeof property?.set, "function", name);
  }
});
