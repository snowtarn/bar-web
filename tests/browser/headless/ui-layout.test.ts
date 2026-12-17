// The interface's layout rules in a real browser on the demo page.
import assert from "node:assert/strict";
import { test } from "node:test";
import { withDemo } from "./ui-demo.ts";

test("a hidden players overview is not shown, handle and all", async () => {
  await withDemo(async (page) => {
    const display = () =>
      page.locator("#players").evaluate((view) => getComputedStyle(view).display);
    assert.notEqual(await display(), "none");
    await page.locator("#players").evaluate((view) => {
      (view as HTMLElement).hidden = true;
    });
    assert.equal(await display(), "none");
  });
});
