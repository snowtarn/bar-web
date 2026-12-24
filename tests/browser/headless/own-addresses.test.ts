// The pages refuse addresses that are not the site's own (pages/shared/own-address.mjs), in a
// real browser: a hostile link's address is never fetched, imported, gone to or put in a
// link, and the page shows its "not one of this site's" card with the way back. A
// hostile origin answers anything (with CORS), so that a page that did ask would succeed.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { Page } from "playwright-core";
import { siteConfigText } from "../../../pages/shared/site-config.mjs";
import type { ListEntry } from "../../../tools/replay/src/index/list.ts";
import { writeLocalList } from "../../../tools/replay/src/index/local-list.ts";
import { launchHeadless } from "../src/browser.ts";
import { startServer } from "../src/static-server.ts";

const REPO = new URL("../../../", import.meta.url).pathname;
const PAGES = "pages";
const EVIL = "https://evil.example";
const NOT_HERE = "This replay is not here";
const REFUSED = "This link is not one of this site's";
const HOSTILE = "e".repeat(32); // a replay whose details file names a recording elsewhere

const entry = (id: string, fields: Record<string, unknown> = {}) => ({
  id,
  map: `Map ${id}`,
  date: "2026-12-01T00:00:00Z",
  durationS: 900,
  teams: [["alice"], ["bob"]],
  game: "BAR",
  enhanced: true,
  rec: `../recordings/${id}/e/k/`,
  details: `details/${id}.json`,
  interest: 1,
  ...fields,
});

// An index with one good entry and the hostile ones the review found.
const INDEX = {
  format: "bar-replay-index",
  version: 1,
  replays: [
    entry("good"),
    entry("script", { rec: "javascript:alert(document.domain)//" }),
    entry("elsewhere", { rec: `${EVIL}/recordings/x/` }),
    entry("thumb", { thumb: `${EVIL}/t.png` }),
    entry("malformed", { map: null }),
  ],
};

// The repository's pages and renderer bundles, with a site.json, a replay index and its list.
function makeSite(): string {
  const root = mkdtempSync(join(tmpdir(), "own-addresses-"));
  symlinkSync(join(REPO, "pages"), join(root, "pages"));
  symlinkSync(join(REPO, "renderer"), join(root, "renderer"));
  writeFileSync(join(root, "site.json"), siteConfigText({ home: `/${PAGES}/landing/` }));
  mkdirSync(join(root, "replays"));
  writeFileSync(join(root, "replays/index.json"), JSON.stringify(INDEX));
  const ahead = [{ kind: "recording", url: `${EVIL}/recordings/x/manifest.json`, bytes: 1 }];
  writeFileSync(join(root, `replays/${HOSTILE}.json`), JSON.stringify({ id: HOSTILE, ahead }));
  // the list as the writer makes it, the hostile and malformed entries in it on purpose
  const entries = INDEX.replays as unknown as ListEntry[];
  writeLocalList(join(root, "replays"), entries, "2026-12-01T00:00:00Z");
  return root;
}

interface Visit {
  page: Page;
  evil: string[]; // the hostile origin's requests
}

// Opens `path` on a served site; `body` runs once the page has set window.result.
async function visit(path: string, body: (visit: Visit) => Promise<void>): Promise<void> {
  const root = makeSite();
  const server = await startServer(root, 0);
  const session = await launchHeadless();
  const evil: string[] = [];
  try {
    const { page } = session;
    await page.route(`${EVIL}/**`, (route) => {
      evil.push(route.request().url());
      const headers = {
        "access-control-allow-origin": "*",
        "cross-origin-resource-policy": "cross-origin",
      };
      return route.fulfill({
        headers,
        contentType: "text/javascript",
        body: "globalThis.pwned = true;",
      });
    });
    await page.goto(`http://localhost:${server.port}/${path}`);
    await page.waitForFunction(() => (window as { result?: unknown }).result !== undefined);
    await body({ page, evil });
  } finally {
    await session.close();
    await server.close();
    rmSync(root, { recursive: true });
  }
}

const cardTitle = (page: Page) => page.locator(".problem-card h2").first().textContent();
const cardLinks = (page: Page) =>
  page.locator(".problem-card a").evaluateAll((links) => links.map((a) => a.getAttribute("href")));
const pwned = (page: Page) => page.evaluate(() => (globalThis as { pwned?: boolean }).pwned);
// The page's links, the footer's contact address (a mail link the page itself holds) left out.
const CONTACT = "mailto:hello@snowtarn.dev";
const hrefs = async (page: Page, links = "a[href]") =>
  (
    await page
      .locator(links)
      .evaluateAll((found) => found.map((a) => (a as HTMLAnchorElement).href))
  ).filter((href) => href !== CONTACT);

test("the landing page refuses watch=javascript: and puts no script link anywhere", async () => {
  const link = `${PAGES}/landing/index.html?watch=javascript:alert(document.domain)//`;
  await visit(link, async ({ page, evil }) => {
    assert.equal(await cardTitle(page), REFUSED);
    assert.deepEqual(await cardLinks(page), [`/${PAGES}/landing/index.html`]);
    assert.equal((await hrefs(page)).filter((h) => !h.startsWith("http")).length, 0);
    assert.deepEqual(evil, []);
  });
});

test("the landing page shows the good entry and leaves out the hostile and malformed ones", async () => {
  await visit(`${PAGES}/landing/index.html`, async ({ page, evil }) => {
    const shown = await page
      .locator(".card")
      .evaluateAll((cards) => cards.map((c) => (c as HTMLElement).dataset.id));
    assert.deepEqual(shown, ["good"]);
    const links = await hrefs(page, "a:not(#credits a)"); // the credits link out on purpose
    assert.ok(
      links.every((h) => h.startsWith("http://localhost:")),
      links.join(" "),
    );
    assert.deepEqual(evil, []);
  });
});

test("the watch page fetches nothing from a recording on another origin", async () => {
  const link = `${PAGES}/player/watch/index.html?replay=${HOSTILE}`;
  await visit(link, async ({ page, evil }) => {
    assert.equal(await cardTitle(page), NOT_HERE);
    assert.deepEqual(await cardLinks(page), [
      `http://localhost:${new URL(page.url()).port}/${PAGES}/landing/`,
    ]);
    assert.deepEqual(evil, []);
  });
});

test("the engine page imports no engine named by a manifest on another origin", async () => {
  const link = `${PAGES}/player/viewer/index.html?manifest=${EVIL}/m.json&replay=${"a".repeat(32)}`;
  await visit(link, async ({ page, evil }) => {
    assert.equal(await cardTitle(page), REFUSED);
    assert.equal(await pwned(page), undefined);
    assert.deepEqual(evil, []);
  });
});

test("the engine page fetches no replay index from another origin", async () => {
  const replay = `replay=${"a".repeat(32)}`;
  const link = `${PAGES}/player/viewer/index.html?${replay}&index=${EVIL}/e.json`;
  await visit(link, async ({ page, evil }) => {
    assert.equal(await cardTitle(page), REFUSED);
    assert.deepEqual(evil, []);
  });
});
