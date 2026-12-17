import assert from "node:assert/strict";
import { test } from "node:test";
import { restartText } from "./restart-notice.mjs";

test("the notice says that going back restarts from the beginning, and to which time", () => {
  const text = restartText(1830);
  assert.match(text, /^Going back to 1:01 restarts the replay from the beginning/);
  assert.match(text, /cannot rewind/);
});
