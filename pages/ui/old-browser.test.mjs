import assert from "node:assert/strict";
import { test } from "node:test";
import { advice, tooOld } from "./old-browser.mjs";

// A scope with what Node has, less `missing` (a path such as "Array.prototype.toSorted").
function scopeWithout(missing) {
  const scope = { structuredClone, Object, Array: { prototype: { ...Array.prototype } } };
  scope.Array.prototype.findLast = Array.prototype.findLast;
  scope.Array.prototype.toSorted = Array.prototype.toSorted;
  if (missing === "structuredClone") delete scope.structuredClone;
  if (missing === "Array.prototype.toSorted") delete scope.Array.prototype.toSorted;
  return scope;
}

test("a browser with ES2023's library is not too old", () => {
  assert.equal(tooOld(scopeWithout(null)), false);
});

test("a browser that lacks any of what the bundles use is too old", () => {
  assert.equal(tooOld(scopeWithout("structuredClone")), true);
  assert.equal(tooOld(scopeWithout("Array.prototype.toSorted")), true);
});

const CHROME_94 =
  "Mozilla/5.0 (Linux; Android 10; ELE-L29) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/94.0.4606.85 Mobile Safari/537.36";
const MAC_SAFARI =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.6 Safari/605.1.15";
const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 15_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.6 Mobile/15E148 Safari/604.1";

test("an old Chrome is asked to update, or to use a recent Chrome or Firefox", () => {
  assert.match(advice(CHROME_94, 5), /update your browser, or use a recent version of Chrome/);
});

test("a Mac's Safari may also be swapped for Chrome or Firefox", () => {
  assert.match(advice(MAC_SAFARI, 0), /update Safari, or use a recent version of Chrome/);
});

test("an iPhone or iPad, a Mac by its agent but with touch, is only asked to update Safari", () => {
  assert.match(advice(IPHONE, 5), /Please update Safari\.$/);
  assert.match(advice(MAC_SAFARI, 5), /Please update Safari\.$/);
  assert.doesNotMatch(advice(IPHONE, 5), /Chrome/);
});
