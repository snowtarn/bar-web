// The contribute page of a built site in a real browser: a game goes from its claim to the storage,
// encoded in the tab, and one that is stopped in the middle goes back. The site's calls and the
// engine are stand-ins (contribute-stand-in.ts, recorder-stand-in.mjs).
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import type { Page } from "playwright-core";
import { readHead } from "../../../pages/player/data/recording-package.mjs";
import { launchHeadless, type Session } from "../src/browser.ts";
import { type ContributeSite, contributeSite } from "../src/contribute-site.ts";
import { PolicyViolations } from "../src/policy-violations.ts";

let site: ContributeSite;
let session: Session;

before(async () => {
  site = await contributeSite(20);
  session = await launchHeadless();
});

after(async () => {
  await session?.close();
  await site?.close();
});

beforeEach(() => {
  site.standIn.calls.length = 0;
  site.standIn.refuseClaims = null;
  site.playTo(39);
});

interface Visit {
  page: Page;
  violations: PolicyViolations;
}

// The page opened by a new visitor, in tabs of one browser.
async function visiting(body: (visit: Visit) => Promise<void>): Promise<void> {
  const context = await (session.browser as NonNullable<Session["browser"]>).newContext();
  try {
    const page = await context.newPage();
    const violations = await PolicyViolations.watch(page);
    await opened(page);
    await body({ page, violations });
  } finally {
    await context.close();
  }
}

async function opened(page: Page): Promise<void> {
  await page.goto(site.address);
  await page.locator("#toggle:enabled").waitFor();
}

const start = (page: Page) => page.getByRole("button", { name: "Start" }).click();
const stop = (page: Page) => page.getByRole("button", { name: "Stop" }).click();
const says = (page: Page, text: string) => page.getByText(text).waitFor();

async function called(call: string): Promise<void> {
  for (let i = 0; i < 200 && !site.standIn.calls.includes(call); i++)
    await new Promise((resolve) => setTimeout(resolve, 50));
  assert.ok(site.standIn.calls.includes(call), `no ${call} in ${site.standIn.calls}`);
}

const storedFiles = (page: Page) =>
  page.evaluate(async () => {
    const root = (await navigator.storage.getDirectory()) as unknown as {
      keys(): AsyncIterable<string>;
    };
    const names: string[] = [];
    for await (const name of root.keys()) names.push(name);
    return names;
  });

test("a game is claimed, recorded, encoded in the tab, sent and told finished", async () => {
  await visiting(async ({ page, violations }) => {
    await start(page);
    await says(page, "This browser has finished 1 game.");
    await stop(page);
    assert.deepEqual(site.standIn.calls.slice(0, 4), ["join", "claim", "link", "finish done"]);
    assert.match(String(site.standIn.claimed[0]?.version), /^2026\.09\.03\/i\d+-f\d+-full-\w{8}$/);
    const files = readHead(site.standIn.recordings[0] as Buffer).map(({ path }) => path);
    assert.ok(files.includes("checksums.txt") && files.includes("manifest.json"));
    assert.deepEqual(violations.seen, []);
  });
});

test("nothing starts by itself", async () => {
  await visiting(async ({ page }) => {
    await page.waitForTimeout(500);
    assert.deepEqual(site.standIn.calls, []);
  });
});

test("a stop in the middle gives the game back and keeps no recording", async () => {
  site.playTo(20);
  await visiting(async ({ page }) => {
    await start(page);
    await says(page, "Recording, 51%");
    await stop(page);
    await called("return");
    await page.getByRole("button", { name: "Start" }).waitFor();
    assert.deepEqual(site.standIn.calls, ["join", "claim", "return"]);
    assert.deepEqual(
      (await storedFiles(page)).filter((name) => name.startsWith("contribute-")),
      [],
    );
  });
});

test("a closed tab gives the game back", async () => {
  site.playTo(20);
  await visiting(async ({ page }) => {
    await start(page);
    await says(page, "Recording, 51%");
    await page.close({ runBeforeUnload: true });
    await called("return");
  });
});

test("a second tab is turned away while the first is at work", async () => {
  site.playTo(20);
  await visiting(async ({ page }) => {
    await start(page);
    await says(page, "Recording, 51%");
    const other = await page.context().newPage();
    await opened(other);
    await start(other);
    await says(other, "Another tab is already at work");
  });
});

test("a browser whose recordings differ is told so and stops", async () => {
  site.standIn.refuseClaims = { status: 403, error: "blocked" };
  await visiting(async ({ page }) => {
    await start(page);
    await says(page, "This browser makes another recording than ours");
    assert.equal(await page.getByRole("button", { name: "Start" }).count(), 0);
  });
});

test("a phone is told that it needs a computer", async () => {
  const browser = session.browser as NonNullable<Session["browser"]>;
  const context = await browser.newContext({ isMobile: true, hasTouch: true });
  const page = await context.newPage();
  await page.goto(site.address);
  await says(page, "This needs a computer");
  assert.equal(await page.locator("#toggle:visible").count(), 0);
  await context.close();
});
