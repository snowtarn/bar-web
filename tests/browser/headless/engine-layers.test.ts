// The engine page's layers over the renderer's canvas: its own style places only that canvas,
// so the players' cursor layer (player/cursors/layer.mjs, put right after it) covers the screen
// as on the watch page rather than following it below the fold.
import assert from "node:assert/strict";
import { test } from "node:test";
import { launchHeadless } from "../src/browser.ts";
import { startServer } from "../src/static-server.ts";

const REPO = new URL("../../../", import.meta.url).pathname;

test("the engine page's cursor layer lies over the renderer's canvas", async () => {
  const server = await startServer(REPO, 0);
  const session = await launchHeadless();
  try {
    const { page } = session;
    await page.goto(`http://localhost:${server.port}/pages/player/viewer/index.html?replay=`);
    const place = await page.evaluate(() => {
      const layer = document.createElement("canvas");
      layer.className = "cursor-layer"; // as CursorLayer makes it
      document.querySelector("canvas")?.after(layer);
      const { top, left } = layer.getBoundingClientRect();
      return { position: getComputedStyle(layer).position, top, left };
    });
    assert.deepEqual(place, { position: "fixed", top: 0, left: 0 });
  } finally {
    await session.close();
    await server.close();
  }
});
