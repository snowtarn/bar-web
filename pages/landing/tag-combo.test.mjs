import assert from "node:assert/strict";
import { test } from "node:test";
import { listHeight, moveLit, offeredTags } from "./tag-combo.mjs";

const CHOICES = ["t3", "1v1", "8v8", "long-game", "supreme-isthmus", "isthmus-cup"];

test("offeredTags offers everything for empty text, without the tags picked", () => {
  assert.deepEqual(offeredTags(CHOICES, ["t3", "1v1"], ""), CHOICES.slice(2));
});

test("offeredTags matches inside names, names that start with the text first", () => {
  assert.deepEqual(offeredTags(CHOICES, [], "isthmus"), ["isthmus-cup", "supreme-isthmus"]);
});

test("offeredTags ignores case and surrounding blanks, and keeps to the limit", () => {
  assert.deepEqual(offeredTags(CHOICES, [], " T3 "), ["t3"]);
  assert.equal(offeredTags(CHOICES, [], "", 2).length, 2);
});

test("offeredTags finds a tag by the label it shows", () => {
  assert.deepEqual(offeredTags(CHOICES, [], "tier"), ["t3"]);
});

test("moveLit wraps around and starts at an end", () => {
  assert.equal(moveLit(-1, 1, 3), 0);
  assert.equal(moveLit(-1, -1, 3), 2);
  assert.equal(moveLit(2, 1, 3), 0);
  assert.equal(moveLit(0, -1, 3), 2);
  assert.equal(moveLit(-1, 1, 0), -1);
});

test("listHeight fills the room below the list, and keeps a few lines where there is none", () => {
  assert.equal(listHeight(300, 500), 194);
  assert.equal(listHeight(450, 500), 96);
});
