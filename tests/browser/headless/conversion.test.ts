// A replay converted on demand, as a visitor meets it: the link pasted on the landing page, the
// button, the waiting page, and the replay that starts by itself. The site's Worker is a stand-in
// (its answers are bar-infra's workers/site/src/conversions.mjs), and the replay's data host is
// watched: it must not be asked for the replay before the Worker calls it ready.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { Page, Route } from "playwright-core";
import { siteConfigText } from "../../../pages/shared/site-config.mjs";
import { writeLocalList } from "../../../tools/replay/src/index/local-list.ts";
import { madeUpEntries } from "../../../tools/replay/src/index/made-up-entries.ts";
import { launchHeadless } from "../src/browser.ts";
import { writeLocalDetails } from "../src/local-replay.ts";
import { startServer } from "../src/static-server.ts";

const REPO = new URL("../../../", import.meta.url).pathname;
const ID = "cbb8086b6cc2a20ac6cf46905768f95d";
const LINK = `https://bar-rts.com/replays/${ID}`;
const MINUTE = 60_000;
const MAP = "Isidis <b>crack</b> 1.1"; // a name is text, whatever is in it

function makeSite(): string {
  const root = mkdtempSync(join(tmpdir(), "conversion-"));
  for (const folder of ["pages", "renderer"]) symlinkSync(join(REPO, folder), join(root, folder));
  const site = { home: "/pages/landing/index.html", conversions: "/api/conversions" };
  writeFileSync(join(root, "site.json"), siteConfigText(site));
  mkdirSync(join(root, "replays"));
  writeLocalList(join(root, "replays"), madeUpEntries(3), "2026-12-01T00:00:00Z");
  return root;
}

const waiting = () => ({
  ok: true,
  state: "waiting",
  requested: new Date().toISOString(),
  readyAt: new Date(Date.now() + 5.5 * MINUTE).toISOString(),
  map: MAP,
  teams: [["Amy"], ["Bo"]],
});

type Answer = Record<string, unknown>;

// The Worker's stand-in: what it knows of the replay, and its answer to a request.
class FakeWorker {
  state: Answer = { ok: true, state: "none" };
  toRequest: () => { status: number; answer: Answer } = () => {
    this.state = waiting();
    return { status: 202, answer: this.state };
  };

  async on(page: Page) {
    await page.route("**/api/conversions**", (route) => this.answer(route));
    // the watch page as the Worker serves it, marked while the replay is not published
    await page.route("**/player/watch/index.html*", async (route) => {
      const response = await route.fetch();
      const mark =
        this.state.state === "ready"
          ? ""
          : `<meta name="replay-state" content="${this.state.state}">`;
      const body = (await response.text()).replace(/<meta charset[^>]*>/, `$&${mark}`);
      await route.fulfill({ response, body });
    });
  }

  private answer(route: Route) {
    const asked = route.request().method() === "POST";
    if (asked) assert.deepEqual(route.request().postDataJSON(), { id: ID });
    const { status, answer } = asked ? this.toRequest() : { status: 200, answer: this.state };
    return route.fulfill({ status, json: answer });
  }
}

interface Visit {
  page: Page;
  root: string;
  worker: FakeWorker;
  asked: string[]; // the requests that name the replay at the data host
}

async function visit(body: (visit: Visit) => Promise<void>): Promise<void> {
  const root = makeSite();
  const server = await startServer(root, 0);
  const session = await launchHeadless();
  try {
    const { page } = session;
    const asked: string[] = [];
    page.on("request", (request) => {
      const { pathname, search } = new URL(request.url());
      if (/^\/(replays|recordings)\//.test(pathname) && pathname.includes(ID))
        asked.push(pathname + search);
    });
    const worker = new FakeWorker();
    await worker.on(page);
    await page.goto(`http://localhost:${server.port}/pages/landing/index.html`);
    await page.locator(".card").first().waitFor();
    await body({ page, root, worker, asked });
  } finally {
    await session.close();
    await server.close();
    rmSync(root, { recursive: true });
  }
}

// The waiting page asks at once when it is shown again.
const lookAgain = (page: Page) =>
  page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));

const convertIt = (page: Page) => page.getByRole("button", { name: "Submit it" });
const button = (page: Page) => page.getByRole("button", { name: "Submit this replay" });

test("a pasted replay is converted, waited for, and starts by itself", async () => {
  await visit(async ({ page, root, worker, asked }) => {
    await page.fill("#q", LINK);
    await button(page).click();
    await page.waitForURL("**/player/watch/**");

    await page.getByText("Ready in about 6 minutes").waitFor();
    assert.equal(await page.locator("h1").textContent(), MAP);
    assert.deepEqual(await page.locator(".load-lines div").allTextContents(), ["Amy", "Bo"]);
    assert.deepEqual(asked, []);

    writeLocalDetails(root, ID, `recordings/${ID}`);
    worker.state = { ok: true, state: "ready" };
    const manifest = page.waitForRequest(`**/recordings/${ID}/manifest.json`);
    await lookAgain(page);
    await manifest;
    assert.equal(asked[0], `/replays/${ID}.json?ready`);
    assert.equal(await page.locator(".wait-screen, .site-nav, .site-foot").count(), 0);
  });
});

test("a refusal says why, and nothing is waited for", async () => {
  await visit(async ({ page, worker, asked }) => {
    const answer = { ok: false, error: "queue_full" };
    worker.toRequest = () => ({ status: 429, answer });
    await page.fill("#q", LINK);
    await button(page).click();
    await page.getByText("Many replays are waiting already.").waitFor();
    assert.equal(await button(page).count(), 0);
    assert.deepEqual(asked, []);
  });
});

test("a conversion that is late leads to other replays, and one given up can be asked for again", async () => {
  await visit(async ({ page, worker }) => {
    const past = (minutes: number) => new Date(Date.now() - minutes * MINUTE).toISOString();
    worker.state = { ...waiting(), requested: past(60), readyAt: past(50) };
    await page.goto(new URL(`../player/watch/index.html?replay=${ID}`, page.url()).href);
    await page.getByText("This takes longer than expected").waitFor();
    const others = page.locator(".load-ways").getByRole("link", { name: "All replays" });
    assert.match((await others.getAttribute("href")) ?? "", /landing/);

    worker.state = { ok: true, state: "none" };
    await lookAgain(page);
    await page.getByText("This replay could not be prepared").waitFor();
    await convertIt(page).click();
    await page.getByText("Ready in about 6 minutes").waitFor();
  });
});

test("the link of a replay nobody asked for asks for it, and says why when it is not taken", async () => {
  await visit(async ({ page, worker }) => {
    const accept = worker.toRequest;
    const refuse = (error: string) => {
      worker.toRequest = () => ({ status: 429, answer: { ok: false, error } });
    };
    const watch = new URL(`../player/watch/index.html?replay=${ID}`, page.url()).href;
    await page.goto(watch);
    refuse("rate_limited");
    await convertIt(page).click();
    await page.getByText("Wait a minute, then try again.").waitFor();
    worker.toRequest = accept;
    await convertIt(page).click();
    await page.getByText("Ready in about 6 minutes").waitFor();
    assert.equal(page.url(), watch);

    worker.state = { ok: true, state: "none" };
    refuse("queue_full");
    await page.reload();
    await convertIt(page).click();
    await page.getByText("Many replays are waiting already.").waitFor();
    assert.equal(await convertIt(page).count(), 0);
  });
});

const failed = (reason: string) => ({ ok: true, state: "failed", reason });

test("a conversion that fails ends the wait with the reason", async () => {
  await visit(async ({ page, worker, asked }) => {
    await page.fill("#q", LINK);
    await button(page).click();
    await page.getByText("Ready in about 6 minutes").waitFor();
    worker.state = failed("desync");
    await lookAgain(page);
    await page.getByText("This game does not play back the way it was played").waitFor();
    assert.equal(await page.locator(".wait-screen").count(), 0);
    assert.equal(await convertIt(page).count(), 0);
    assert.deepEqual(asked, []);
  });
});

test("a replay that failed before is not offered again", async () => {
  await visit(async ({ page, worker }) => {
    worker.state = failed("failed");
    await page.fill("#q", LINK);
    await page.getByText("This replay could not be prepared.").waitFor();
    assert.equal(await button(page).count(), 0);
  });
});

const hint = (page: Page) => page.getByText("Paste any replay link from bar-rts.com");

test("the line under the search bar gives way to the answer to a link", async () => {
  await visit(async ({ page }) => {
    await hint(page).waitFor();
    await page.fill("#q", LINK);
    await hint(page).waitFor({ state: "hidden" });
    await button(page).waitFor();
  });
});

const openBox = async (page: Page) => {
  await page.getByRole("button", { name: "Submit a replay" }).click();
  return page.getByLabel("Paste a link from bar-rts.com");
};

test("a link submitted in the panel is asked for with one press", async () => {
  await visit(async ({ page, asked }) => {
    const field = await openBox(page);
    await field.fill(ID);
    await page.getByRole("button", { name: "Submit", exact: true }).click();
    await page.waitForURL("**/player/watch/**");
    await page.getByText("Ready in about 6 minutes").waitFor();
    assert.deepEqual(asked, []);
  });
});

test("the panel says why a link is not taken, and the next try replaces it", async () => {
  await visit(async ({ page, worker }) => {
    const answer = page.locator("#submit-panel").getByRole("status");
    const says = (text: string) => answer.getByText(text).waitFor();
    const field = await openBox(page);
    await field.fill("not a link");
    await field.press("Enter");
    await says("This link names no replay.");
    worker.toRequest = () => ({ status: 429, answer: { ok: false, error: "queue_full" } });
    await field.fill(LINK);
    await field.press("Enter");
    await says("Many replays are waiting already.");
    assert.equal(await answer.locator("p").count(), 1);
    worker.state = failed("desync");
    await field.press("Enter");
    await says("This game does not play back the way it was played");
  });
});

test("the panel offers a replay that is here already", async () => {
  await visit(async ({ page, root, worker }) => {
    writeLocalDetails(root, ID, `recordings/${ID}`);
    worker.state = { ok: true, state: "ready" };
    const field = await openBox(page);
    await field.fill(LINK);
    await field.press("Enter");
    await page.locator("#submit-panel").getByRole("link", { name: "Watch" }).waitFor();
  });
});

test("the panel takes the focus, and Escape gives it back", async () => {
  await visit(async ({ page }) => {
    const button = page.getByRole("button", { name: "Submit a replay" });
    const focused = (id: string) =>
      page.waitForFunction((i) => document.activeElement?.id === i, id);
    const field = await openBox(page);
    await focused("submit-link");
    assert.equal(await button.getAttribute("aria-expanded"), "true");
    await field.press("Escape");
    await focused("submit-toggle");
    assert.equal(await field.isVisible(), false);
    assert.equal(await button.getAttribute("aria-expanded"), "false");
  });
});

test("a site that converts nothing offers no submitting", async () => {
  await visit(async ({ page, root }) => {
    writeFileSync(join(root, "site.json"), siteConfigText({ home: "/pages/landing/index.html" }));
    await page.reload();
    await page.waitForFunction(() => "landing" in globalThis);
    assert.equal(await page.getByRole("button", { name: "Submit a replay" }).count(), 0);
    assert.equal(await hint(page).isVisible(), false);
  });
});
