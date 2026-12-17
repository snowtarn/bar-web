import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeLimit, limitText } from "./notice.mjs";

test("the decoder's limit is the speed played at when it is below the speed asked", () => {
  assert.equal(decodeLimit({ speedFactor: 0.55, wantedSpeed: 1, paused: false }), 0.55);
  assert.equal(decodeLimit({ speedFactor: 1, wantedSpeed: 1, paused: false }), null);
  assert.equal(decodeLimit({ speedFactor: 0, wantedSpeed: 1, paused: true }), null);
  assert.equal(limitText(0.55), "×0.55: this device cannot decode faster");
});
