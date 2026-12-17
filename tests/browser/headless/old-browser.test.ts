// The note for a browser older than the site needs (pages/ui/old-browser.mjs) on a page that
// loads it first: shown when the browser lacks what the bundles use (here: Array's toSorted
// taken away before the page's scripts run), not otherwise.
import assert from "node:assert/strict";
import { test } from "node:test";
import { launchHeadless } from "../src/browser.ts";
import { startServer } from "../src/static-server.ts";

const REPO = new URL("../../../", import.meta.url).pathname;

async function noteOnEnginePage(old: boolean): Promise<string | null> {
  const server = await startServer(REPO, 0);
  const session = await launchHeadless();
  try {
    const { page } = session;
    if (old)
      await page.addInitScript(() => delete (Array.prototype as { toSorted?: unknown }).toSorted);
    await page.goto(`http://localhost:${server.port}/pages/player/viewer/index.html?replay=`);
    await page.waitForLoadState("load");
    await page.waitForTimeout(500);
    return await page.evaluate(() => document.getElementById("old-browser")?.textContent ?? null);
  } finally {
    await session.close();
    await server.close();
  }
}

test("a browser without what the bundles use is told so", async () => {
  assert.match((await noteOnEnginePage(true)) ?? "", /too old for this site/);
});

test("a recent browser is told nothing", async () => {
  assert.equal(await noteOnEnginePage(false), null);
});
