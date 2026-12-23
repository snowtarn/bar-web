// The note for a browser older than the site needs (pages/ui/old-browser.mjs) on a page that
// loads it first: shown when the browser lacks what the bundles use (here: Array's toSorted
// taken away before the page's scripts run), not otherwise. The script a site is built with also
// sends the visit's one usage event.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { SiteBundler } from "../../../pages/site/site-bundle.ts";
import { configBlock } from "../../../pages/site/site-hints.ts";
import { launchHeadless } from "../src/browser.ts";
import { EVENTS_PATH } from "../src/events-stand-in.ts";
import { startServer } from "../src/static-server.ts";
import { tempTree } from "../src/testing.ts";
import { batchesIn, namesOf, waitFor } from "./usage-events.ts";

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

// A folder with one built page: the site's configuration and the old browsers' script.
async function builtPage(): Promise<string> {
  const source = "pages/ui/old-browser.mjs";
  const bundler = new SiteBundler(REPO);
  const script = await bundler.script({ source, out: source });
  const config = JSON.stringify({ version: 2, home: "/", usage: { events: EVENTS_PATH } });
  const root = tempTree({
    "index.html": `<!doctype html><title>old</title>${configBlock(config)}
<script type="module" src="/${script}"></script>`,
  });
  mkdirSync(dirname(join(root, script)), { recursive: true });
  writeFileSync(join(root, script), bundler.files.get(script) as Uint8Array);
  return root;
}

test("a visit with an old browser reaches the statistics as one event", async () => {
  const root = await builtPage();
  const file = join(root, "events.jsonl");
  const server = await startServer(root, 0, undefined, { events: file });
  const session = await launchHeadless();
  try {
    const { page } = session;
    await page.addInitScript(() => delete (Array.prototype as { toSorted?: unknown }).toSorted);
    await page.goto(`http://localhost:${server.port}/index.html`);
    await waitFor(() => batchesIn(file).length > 0);
    assert.deepEqual(namesOf(batchesIn(file)), ["old_browser"]);
  } finally {
    await session.close();
    await server.close();
  }
});
