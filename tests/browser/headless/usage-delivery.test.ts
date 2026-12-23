// Usage statistics' delivery in a real browser: a batch each minute while something happens,
// closing the tab still delivers the last batch, and batches a page could not send are sent again by the next page load.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { Page } from "playwright-core";
import type { Session } from "../src/browser.ts";
import { launchHeadless } from "../src/browser.ts";
import { EVENTS_PATH } from "../src/events-stand-in.ts";
import { startServer } from "../src/static-server.ts";
import { batchesIn, namesOf, waitFor } from "./usage-events.ts";

const REPO = new URL("../../../", import.meta.url).pathname;

const PAGE = `<!doctype html><title>usage</title>
<script type="module">
  import { startUsage } from "/pages/usage/index.mjs";
  const events = new URLSearchParams(location.search).get("events") ?? "${EVENTS_PATH}";
  const site = Promise.resolve({ version: 1, usage: { events } });
  const usage = startUsage("landing", { site });
  usage.ready.then(() => (window.ready = true));
</script>`;

// A site with the pages and one test page; its events go to `events.jsonl`.
async function site() {
  const root = mkdtempSync(join(tmpdir(), "usage-site-"));
  symlinkSync(join(REPO, "pages"), join(root, "pages"));
  writeFileSync(join(root, "index.html"), PAGE);
  const file = join(root, "events.jsonl");
  const server = await startServer(root, 0, undefined, { events: file });
  const received = () => batchesIn(file);
  const close = async () => {
    await server.close();
    rmSync(root, { recursive: true }); // the symlink goes, not what it points to
  };
  return { origin: `http://localhost:${server.port}`, received, close };
}

// An address where nothing answers: a request to it fails as a network error.
const UNREACHABLE = "http://127.0.0.1:9/events";

async function opened(page: Page, origin: string, events?: string): Promise<void> {
  await page.goto(`${origin}/index.html${events ? `?events=${encodeURIComponent(events)}` : ""}`);
  await page.waitForFunction(() => (window as { ready?: boolean }).ready);
}

// A context of its own, whose pages share their storage.
async function newContext(session: Session) {
  if (!session.browser) throw new Error("no browser");
  return session.browser.newContext();
}

test("a page left open sends a batch each minute, with what happened in it", async () => {
  const { origin, received, close } = await site();
  const session = await launchHeadless();
  try {
    const page = await (await newContext(session)).newPage();
    await page.clock.install(); // the page's minutes pass at once, its requests are real
    await opened(page, origin);
    assert.deepEqual(received(), [], "nothing is sent before the minute");
    for (const minute of [1, 2]) {
      await page.clock.runFor(60_000);
      await waitFor(() => received().length === minute);
    }
    const [first, second, ...more] = received();
    assert.deepEqual(namesOf([first, second]), ["start", "entry", "perf", "perf"]);
    assert.deepEqual([first?.context.seq, second?.context.seq], [0, 1]);
    assert.equal(second?.session, first?.session);
    assert.deepEqual(more, []);
  } finally {
    await session.close();
    await close();
  }
});

test("closing the tab delivers its last batch", async () => {
  const { origin, received, close } = await site();
  const session = await launchHeadless();
  try {
    const page = await (await newContext(session)).newPage();
    await opened(page, origin);
    await page.close({ runBeforeUnload: true });
    await waitFor(() => namesOf(received()).includes("leave"));
    assert.deepEqual(namesOf(received()).slice(0, 3), ["start", "entry", "leave"]);
    assert.deepEqual(
      received().map((b) => b.context.seq),
      [0],
    );
  } finally {
    await session.close();
    await close();
  }
});

test("a batch that could not be sent is sent again by the next page load", async () => {
  const { origin, received, close } = await site();
  const session = await launchHeadless();
  try {
    const context = await newContext(session);
    const first = await context.newPage();
    await opened(first, origin, UNREACHABLE); // neither the request nor its beacon arrives
    await first.close({ runBeforeUnload: true });
    await new Promise((resolve) => setTimeout(resolve, 1000));
    assert.deepEqual(received(), [], "nothing went through while the endpoint was unreachable");
    const second = await context.newPage();
    await opened(second, origin);
    await waitFor(() => received().length > 0);
    const [batch] = received();
    assert.equal(batch.context.seq, 0);
    assert.deepEqual(namesOf([batch]).slice(0, 3), ["start", "entry", "leave"], "the first page's");
  } finally {
    await session.close();
    await close();
  }
});
