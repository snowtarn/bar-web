import assert from "node:assert/strict";
import { test } from "node:test";
import { parseTab } from "./tabs.ts";

test("a tab is a page, a delay and optionally the time after which it is killed", () => {
  assert.deepEqual(parseTab("pages/x.html?a=1&b=2@3!10.5"), {
    page: "pages/x.html?a=1&b=2",
    delayS: 3,
    killAfterS: 10.5,
  });
  assert.deepEqual(parseTab("p@0"), { page: "p", delayS: 0, killAfterS: undefined });
});

test("a tab without a delay is refused", () => {
  assert.throws(() => parseTab("pages/x.html"), /PAGE@DELAY_S/);
});
