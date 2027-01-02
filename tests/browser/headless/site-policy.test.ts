// A built site under its own content security policy (site-policy.ts, delivered by its
// _headers as its host delivers them), in a real browser: each page loads its code,
// styles and workers with no violation, the Web Analytics beacon included where the site
// has it; an inline script and a script from another origin are refused, and the check's
// collector (policy-violations.ts) reports both. The site is served behind a login's
// stand-in (login-stand-in.ts), as the hosted site is: no page may ask its own origin for
// anything without the login's cookie. Pages that play a replay under the policy
// are checked by scripts/check-site.sh (--built, --engine-data, --hosted).
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import type { Page } from "playwright-core";
import { LIVE_CONTENT } from "../../../pages/shared/online-use.mjs";
import { buildSite } from "../../../pages/site/build-site.ts";
import { parseHeaders } from "../../../pages/site/site-headers.ts";
import { pagesLeftOut, SITE_PAGES } from "../../../pages/site/site-layout.ts";
import { BEACON } from "../../../pages/usage/web-analytics.mjs";
import { launchHeadless, type Session } from "../src/browser.ts";
import { PolicyViolations } from "../src/policy-violations.ts";
import { type StaticServer, startServer } from "../src/static-server.ts";

const REPO = new URL("../../../", import.meta.url).pathname;
const EVIL = "https://evil.example";
const TOKEN = "0123456789abcdef0123456789abcdef";
const SETTLE_MS = 1500;
const SIDE_BY_SIDE = { concurrency: 4 }; // a visit is mostly its settling
const LOGIN = { name: "session", value: "site-policy-login" };

let folder: string;
let server: StaticServer;
let session: Session;
let refused: string; // the requests the login's stand-in turned away

before(async () => {
  folder = mkdtempSync(join(tmpdir(), "site-policy-"));
  const site = join(folder, "site");
  await buildSite(REPO, site, {
    data: ["http://127.0.0.1:9/"],
    usage: { webAnalytics: TOKEN },
    feedback: "/feedback",
    online: true, // the online page's policy is checked too
  });
  writeNestedWorker(site);
  const siteHeaders = parseHeaders(readFileSync(join(site, "_headers"), "utf8"));
  refused = join(folder, "without-login.txt");
  writeFileSync(refused, "");
  const login = { cookie: `${LOGIN.name}=${LOGIN.value}`, refused };
  server = await startServer(site, 0, undefined, { isolation: false, siteHeaders, login });
  session = await launchHeadless();
});

after(async () => {
  await session?.close();
  await server?.close();
  rmSync(folder, { recursive: true, force: true });
});

interface Visit {
  page: Page;
  violations: PolicyViolations;
  beacon: string[]; // the beacon's requests that reached the network
}

// The beacon's two hosts answered as Cloudflare would; anything else elsewhere as a script.
async function routeElsewhere(page: Page, beacon: string[]) {
  await page.route(BEACON, (route) => {
    beacon.push(route.request().url());
    const report = 'fetch("https://cloudflareinsights.com/cdn-cgi/rum", {method: "POST"});';
    return route.fulfill({ contentType: "text/javascript", body: report });
  });
  await page.route("https://cloudflareinsights.com/**", (route) => {
    beacon.push(route.request().url());
    return route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*" } });
  });
  await page.route(`${EVIL}/**`, (route) =>
    route.fulfill({ contentType: "text/javascript", body: "globalThis.pwned = true;" }),
  );
}

// Opens `path` of the built site, settles, then runs `body`.
async function visit(path: string, body: (visit: Visit) => Promise<void>): Promise<void> {
  const page = await newVisitor();
  try {
    const beacon: string[] = [];
    await routeElsewhere(page, beacon);
    const violations = await PolicyViolations.watch(page);
    const origin = `http://127.0.0.1:${server.port}`;
    await page.context().addCookies([{ ...LOGIN, url: origin }]);
    const response = await page.goto(`${origin}${path}`);
    assert.equal(response?.status(), 200, path);
    await page.waitForTimeout(SETTLE_MS); // its scripts and workers started (the watch page retries)
    await body({ page, violations, beacon });
  } finally {
    await page.context().close();
  }
}

// A page with storage, cache and cookies of its own.
async function newVisitor(): Promise<Page> {
  const userAgent = await session.page.evaluate(() => navigator.userAgent);
  const context = await (session.browser as NonNullable<Session["browser"]>).newContext({
    userAgent,
  });
  return context.newPage();
}

// Waits for what is told a moment later: a violation, the beacon's report.
async function untilSeen(seen: string[], count: number): Promise<void> {
  for (let i = 0; i < 100 && seen.length < count; i++)
    await new Promise((resolve) => setTimeout(resolve, 100));
}

// Adds a script element to the page as an injection would; resolves once it had its chance.
function inject(page: Page, script: { src?: string; text?: string }) {
  return page.evaluate(
    ({ src, text }) =>
      new Promise<void>((resolve) => {
        const element = document.createElement("script");
        if (src) element.src = src;
        if (text) element.textContent = text;
        element.onerror = () => resolve();
        document.head.append(element);
        setTimeout(resolve, 500);
      }),
    script,
  );
}

// A short track played as BAR's music is (player/sound/music-player.mjs): its bytes as a blob:
// address on an audio element. Resolves with "loaded" or why not.
function playBlobTrack(page: Page): Promise<string> {
  return page.evaluate(
    () =>
      new Promise<string>((resolve) => {
        const rate = 8000;
        const samples = rate / 10;
        const wav = new DataView(new ArrayBuffer(44 + samples));
        const text = (at: number, value: string) => {
          for (let i = 0; i < value.length; i++) wav.setUint8(at + i, value.charCodeAt(i));
        };
        text(0, "RIFF");
        wav.setUint32(4, 36 + samples, true);
        text(8, "WAVEfmt ");
        wav.setUint32(16, 16, true);
        wav.setUint16(20, 1, true); // PCM
        wav.setUint16(22, 1, true); // mono
        wav.setUint32(24, rate, true);
        wav.setUint32(28, rate, true);
        wav.setUint16(32, 1, true);
        wav.setUint16(34, 8, true);
        text(36, "data");
        wav.setUint32(40, samples, true);
        const audio = new Audio();
        audio.onloadedmetadata = () => resolve("loaded");
        audio.onerror = () => resolve(`refused (${audio.error?.code})`);
        audio.src = URL.createObjectURL(new Blob([wav.buffer], { type: "audio/wav" }));
        setTimeout(() => resolve("no answer"), 3000);
      }),
  );
}

// A pool file of BAR's live content (bar-live), as the engine's fallback worker reads it.
const LIVE_FILE = `${LIVE_CONTENT}pool/05/3d32077aaaaaaaaaaaaaaaaaaaaaaaa.gz`;
const NESTED = "/code/player/replay/policy-nested.mjs";

// A worker beside the engine page's workers that starts another, which reads LIVE_FILE, as the
// simulation worker starts the fallback worker (player/replay/sim-worker.mjs): the inner one's
// answer ("read" or why not) comes back to the page.
function writeNestedWorker(site: string): void {
  const outer = `const inner = new Worker(new URL("./policy-inner.mjs", import.meta.url), { type: "module" });
inner.onmessage = (e) => postMessage(e.data);`;
  const inner = `fetch(${JSON.stringify(LIVE_FILE)}).then((r) => postMessage(r.ok ? "read" : "status " + r.status), (e) => postMessage("refused: " + e.message));`;
  writeFileSync(join(site, NESTED.slice(1)), outer);
  writeFileSync(join(site, "code/player/replay/policy-inner.mjs"), inner);
}

// The nested worker's answer on the page.
function readThroughNestedWorker(page: Page): Promise<string> {
  return page.evaluate(
    (address) =>
      new Promise<string>((resolve) => {
        const worker = new Worker(address, { type: "module" });
        worker.onmessage = (e) => resolve(String(e.data));
        worker.onerror = (e) => resolve(`worker failed: ${e.message}`);
        setTimeout(() => resolve("no answer"), 5000);
      }),
    NESTED,
  );
}

// The contribute page needs an engine: contribute.test.ts opens it, on a site of its own.
const LEFT_OUT = pagesLeftOut({ online: true });
const PAGES = Object.entries(SITE_PAGES).filter(([name]) => !LEFT_OUT.some((out) => out === name));

const pwned = (page: Page) => page.evaluate(() => (globalThis as { pwned?: boolean }).pwned);

describe("each page", SIDE_BY_SIDE, () => {
  for (const [, page] of PAGES)
    test(`the page at ${page.address} loads under its policy with no violation`, async () => {
      await visit(page.address, async ({ violations }) => {
        assert.deepEqual(violations.seen, []);
        assert.equal(readFileSync(refused, "utf8"), "", "asked without the login's cookie");
      });
    });
});

describe("what a page may load", SIDE_BY_SIDE, () => {
  test("the landing page loads the beacon, which reports, with no violation", async () => {
    await visit(SITE_PAGES.landing.address, async ({ violations, beacon }) => {
      await untilSeen(beacon, 2);
      assert.deepEqual(beacon, [BEACON, "https://cloudflareinsights.com/cdn-cgi/rum"]);
      assert.deepEqual(violations.seen, []);
    });
  });

  test("an injected inline script is refused and reported", async () => {
    await visit(SITE_PAGES.watch.address, async ({ page, violations }) => {
      await inject(page, { text: "globalThis.pwned = true;" });
      await untilSeen(violations.seen, 1);
      assert.equal(await pwned(page), undefined);
      assert.match(violations.seen.join("\n"), /script-src(-elem)? blocked inline code/);
    });
  });

  test("a script from another origin is refused and reported", async () => {
    await visit(SITE_PAGES.landing.address, async ({ page, violations }) => {
      await inject(page, { src: `${EVIL}/x.js` });
      await untilSeen(violations.seen, 1);
      assert.equal(await pwned(page), undefined);
      assert.match(
        violations.seen.join("\n"),
        /script-src(-elem)? blocked https:\/\/evil.example\/x.js/,
      );
    });
  });

  for (const page of [SITE_PAGES.watch, SITE_PAGES.engine, SITE_PAGES.skirmish])
    test(`BAR's music (a blob: track) plays on the page at ${page.address}`, async () => {
      await visit(page.address, async ({ page: tab, violations }) => {
        assert.equal(await playBlobTrack(tab), "loaded");
        assert.deepEqual(violations.seen, []);
      });
    });

  test("a page that plays no music loads no blob: track", async () => {
    await visit(SITE_PAGES.landing.address, async ({ page, violations }) => {
      assert.notEqual(await playBlobTrack(page), "loaded");
      await untilSeen(violations.seen, 1);
      assert.match(violations.seen.join("\n"), /(media|default)-src/);
    });
  });

  for (const page of [SITE_PAGES.engine, SITE_PAGES.skirmish])
    test(`a worker's worker on the page at ${page.address} reads BAR's live content`, async () => {
      await visit(page.address, async ({ page: tab, violations }) => {
        await tab
          .context()
          .route(`${LIVE_CONTENT}**`, (route) =>
            route.fulfill({ body: "x", headers: { "access-control-allow-origin": "*" } }),
          );
        assert.equal(await readThroughNestedWorker(tab), "read");
        assert.deepEqual(violations.seen, []);
      });
    });
});
