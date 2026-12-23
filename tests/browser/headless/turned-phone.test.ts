// A phone turned upright still has its wide canvases for a moment. A mobile browser then shrinks
// the page until the widest fits, the canvases are laid out for that size again, and the game
// stays zoomed out. The pages' viewport tag forbids it.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { launchHeadless } from "../src/browser.ts";

const PAGES = ["watch", "viewer", "skirmish", "spectate"];
const UPRIGHT = { width: 390, height: 844 };
const WIDE_CANVAS = '<canvas style="position: absolute; inset: 0; width: 844px; height: 390px">';

function viewportTag(page: string): string {
  const html = readFileSync(
    new URL(`../../../pages/player/${page}/index.html`, import.meta.url),
    "utf8",
  );
  return /<meta name="viewport"[^>]*>/.exec(html)?.[0] ?? "";
}

test("a canvas wider than an upright phone does not zoom the page out", async () => {
  const session = await launchHeadless();
  try {
    const context = await session.browser?.newContext({ viewport: UPRIGHT, isMobile: true });
    assert.ok(context);
    const page = await context.newPage();
    for (const name of PAGES) {
      await page.setContent(`<!doctype html>${viewportTag(name)}${WIDE_CANVAS}`);
      assert.equal(await page.evaluate(() => innerWidth), UPRIGHT.width, name);
    }
  } finally {
    await session.close();
  }
});
