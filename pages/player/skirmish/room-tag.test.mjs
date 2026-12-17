import assert from "node:assert/strict";
import { test } from "node:test";
import { roomTag } from "./room-tag.mjs";

test("a room's tag is 16 hex digits, the same for the same room", async () => {
  const tag = await roomTag("k3q9x2");
  assert.match(tag, /^[0-9a-f]{16}$/);
  assert.equal(await roomTag("k3q9x2"), tag);
});

test("rooms have different tags, and a tag is not the id", async () => {
  assert.notEqual(await roomTag("k3q9x2"), await roomTag("k3q9x3"));
  assert.ok(!(await roomTag("abcdef0123456789")).includes("abcdef0123456789"));
});
