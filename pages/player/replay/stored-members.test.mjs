import assert from "node:assert/strict";
import { test } from "node:test";
import { storedMembers } from "./stored-members.mjs";

const model = { md5: "a1", path: "pool/a1/x.gz" };
const known = new Map([[model.md5, model]]);

test("a bundle's members the engine may open are its known entries", () => {
  const bundle = {
    bundle: {
      members: [
        ["a1", 0, 10],
        ["b2", 10, 5],
      ],
    },
  };
  assert.deepEqual(storedMembers(bundle, known), [model]);
});

test("a bundle of files the engine does not open gives none", () => {
  assert.deepEqual(storedMembers({ bundle: { members: [["c3", 0, 1]] } }, known), []);
});
