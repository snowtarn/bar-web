// The watched wait (src/page-watch.ts) on real pages: one that crashes, one that stands still,
// one that is slow but moves, one whose server dies.
import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { launchHeadless, type Session } from "../src/browser.ts";
import { PageWatch } from "../src/page-watch.ts";
import { type PageReport, runPage } from "../src/run-page.ts";
import { tempDir } from "../src/testing.ts";

const STILL_MS = 2500;
const LIMIT_MS = 60_000;

const PAGES: Record<string, string> = {
  // counts its seconds, as a loading screen does, and logs them
  "/still": `<div id="status"></div><script>
    const line = document.getElementById("status");
    console.log("step: starting");
    let s = 0;
    setInterval(() => {
      line.textContent = "loading for " + ++s + ".0 s";
      console.log("loading for " + s + ".0 s");
    }, 200);
  </script>`,
  // a game frame a second for twice the still time
  "/slow": `<script>
    const units = { frame: 0 };
    window.ui = { viewer: { units } };
    setInterval(() => { if (++units.frame === 5) window.result = { frames: 5 }; }, 1000);
  </script>`,
  "/busy": `<script>onload = () => setTimeout(() => { for (;;); }, 100);</script>`,
};

let session: Session;
let server: Server;
let origin = "";
let out = "";

before(async () => {
  session = await launchHeadless();
});
after(() => session.close());

beforeEach(async () => {
  out = tempDir();
  server = createServer((req, res) => {
    res.setHeader("content-type", "text/html");
    res.end(PAGES[req.url ?? ""] ?? "");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(() => {
  stopServer();
  rmSync(out, { recursive: true, force: true });
});

function stopServer(): void {
  server.close();
  server.closeAllConnections();
}

const newTab = () => (session.browser as NonNullable<Session["browser"]>).newPage();

// Runs a page in a tab of its own; `meanwhile` happens once it has loaded.
async function run(
  path: string,
  { stillMs = STILL_MS, meanwhile = () => {} }: { stillMs?: number; meanwhile?: Meanwhile } = {},
): Promise<PageReport> {
  const page = await newTab();
  page.once("load", () => meanwhile(page));
  const report = await runPage(page, {
    url: `${origin}${path}`,
    timeoutMs: LIMIT_MS,
    stillMs,
    servers: [origin],
    failedPath: join(out, "failed"),
  });
  await page.close();
  return report;
}
type Meanwhile = (page: Session["page"]) => unknown;

const kept = () => JSON.parse(readFileSync(join(out, "failed.json"), "utf8"));

test("a page that crashes ends the wait at once", async () => {
  const crash: Meanwhile = async (page) => {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Page.crash").catch(() => {});
  };
  const report = await run("/still", { stillMs: LIMIT_MS, meanwhile: crash });
  assert.match(report.failure ?? "", /crashed/);
  assert.ok(report.durationMs < 10_000, `${report.durationMs} ms`);
  assert.match(kept().picture, /^none: .*crashed/);
});

test("a page that only counts its seconds is given up, its picture and console kept", async () => {
  const report = await run("/still");
  assert.match(report.failure ?? "", /^nothing moved for \d s; last moved at \d s: /);
  assert.match(kept().text, /^loading for \d+\.0 s$/);
  assert.equal(kept().console[0], "[log] step: starting");
  assert.ok(existsSync(join(out, "failed.png")));
});

test("a page that is slow but moves reports", async () => {
  const report = await run("/slow");
  assert.equal(report.failure, undefined);
  assert.deepEqual(report.result, { frames: 5 });
  assert.ok(report.durationMs > STILL_MS);
  assert.ok(!existsSync(join(out, "failed.json")));
});

test("a server that dies ends the wait at once", async () => {
  const report = await run("/still", { stillMs: LIMIT_MS, meanwhile: stopServer });
  assert.equal(report.failure, `the server at ${origin} is gone`);
  assert.ok(report.durationMs < 10_000, `${report.durationMs} ms`);
});

test("a page that never answers is given up, and that is said", async () => {
  const page = await newTab();
  await page.goto(`${origin}/busy`);
  const watch = new PageWatch(page, { stillMs: STILL_MS, answerMs: 1000 });
  await assert.rejects(watch.run(new Promise(() => {}), LIMIT_MS), /^Error: nothing moved for/);
  await watch.keep(out, "failed", "it stood still");
  watch.stop();
  await page.close();
  assert.match(kept().picture, /^none: .*Timeout/);
  assert.equal(kept().text, "none: the page does not answer");
});
