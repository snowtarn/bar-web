// The skirmish in a frame of another origin's page (docs/embedding.md), as a built site serves it:
// the picture, the press, the new tab where the browser cannot, and the link that stays.
//   EMBED_SKIRMISH_SITE=http://127.0.0.1:PORT   a served site with an engine: a game is played too
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import type { Frame, Page } from "playwright-core";
import { PARTS, TOPICS } from "../../../pages/player/embed-skirmish/protocol.mjs";
import { buildSite } from "../../../pages/site/build-site.ts";
import { parseHeaders } from "../../../pages/site/site-headers.ts";
import { launchHeadless, type Session } from "../src/browser.ts";
import { PolicyViolations } from "../src/policy-violations.ts";
import { STAYS, seenLink } from "../src/seen-link.ts";
import { type StaticServer, startServer } from "../src/static-server.ts";

const REPO = new URL("../../../", import.meta.url).pathname;
const ANY_PICTURE = join(REPO, "pages/player/embed-skirmish/picture.jpg");
const WITH_ENGINE = process.env.EMBED_SKIRMISH_SITE;
const PATIENCE = { timeout: 30_000 };
const GAME_PATIENCE = { timeout: 300_000 }; // drawn in software, files from afar
const DESKTOP = { viewport: { width: 1000, height: 640 } };
const PHONE = { viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true };
const ISOLATED = {
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-embedder-policy": "require-corp",
};
// As a browser without the policy of the frame's own (Firefox, Safari).
const OLDER_BROWSER = { args: ["--disable-features=DocumentIsolationPolicy"] };

let folder: string;
let data: StaticServer;
let site: StaticServer;
let session: Session;
let older: Session;

before(async () => {
  folder = mkdtempSync(join(tmpdir(), "embedded-skirmish-"));
  const out = join(folder, "site");
  const store = join(folder, "data");
  mkdirSync(join(store, "replays/thumbs"), { recursive: true });
  copyFileSync(ANY_PICTURE, join(store, "replays/thumbs/pinewood-derby-v1.jpg"));
  const cors: string[] = []; // the site's origin, once it has one
  data = await startServer(store, 0, undefined, { isolation: false, cors });
  await buildSite(REPO, out, { data: [`http://127.0.0.1:${data.port}/`] });
  const siteHeaders = parseHeaders(readFileSync(join(out, "_headers"), "utf8"));
  site = await startServer(out, 0, undefined, { isolation: false, siteHeaders });
  cors.push(ownSite());
  session = await launchHeadless();
  older = await launchHeadless(OLDER_BROWSER);
});

after(async () => {
  await session?.close();
  await older?.close();
  await site?.close();
  await data?.close();
  rmSync(folder, { recursive: true, force: true });
});

const ownSite = () => `http://127.0.0.1:${site.port}`;

const bareFrame = (from: string) =>
  `<iframe src="${from}/embed/skirmish" allow="cross-origin-isolated; fullscreen; autoplay"></iframe>`;

const withHelper = (from: string, options: object) => `<script type="module">
  import { mountSkirmish } from "${from}/embed/embed.mjs";
  window.heard = [];
  const hear = (message) => heard.push(message);
  const names = ["ready", "opened", "started", "ended", "error", "time", "economy", "view"];
  const on = Object.fromEntries(names.map((name) => [name, hear]));
  window.game = mountSkirmish(document.body, { ...${JSON.stringify(options)}, on });
</script>`;

const outerPage = (body: string) => `<!doctype html>
<style>body { margin: 0; height: 100vh } iframe { width: 100%; height: 100%; border: 0 }</style>
<body>${body}</body>`;

async function serveOuter(body: string, headers: Record<string, string>) {
  const server = createServer((_, response) =>
    response.writeHead(200, { "content-type": "text/html", ...headers }).end(outerPage(body)),
  );
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { address: `http://localhost:${port}/`, close: () => server.close() };
}

interface Visit {
  page: Page;
  game: Frame;
  asked: string[]; // the addresses the frame asked for
}

interface Setting {
  options?: object | null; // the helper's, null for an iframe alone
  headers?: Record<string, string>;
  device?: object;
  browser?: Session;
  from?: string;
}

/** Opens a page of another origin with the skirmish and waits for the picture. */
async function visit(setting: Setting, body: (visit: Visit) => Promise<void>) {
  const { options = {}, headers = {}, device = DESKTOP, browser = session } = setting;
  const from = setting.from ?? ownSite();
  const outer = await serveOuter(options ? withHelper(from, options) : bareFrame(from), headers);
  const context = await (browser.browser as NonNullable<Session["browser"]>).newContext(device);
  const page = await context.newPage();
  const asked: string[] = [];
  page.on("request", (request) => asked.push(request.url()));
  try {
    await page.goto(outer.address);
    const game = (await (await page.waitForSelector("iframe")).contentFrame()) as Frame;
    await game.waitForSelector(".first-picture", PATIENCE);
    await body({ page, game, asked });
  } finally {
    await context.close();
    outer.close();
  }
}

const send = (page: Page, type: string, fields: object = {}) =>
  page.evaluate(([t, f]) => (globalThis as any).game.send(t, f), [type, fields] as const);

const untilHeard = (page: Page, type: string, patience = PATIENCE) =>
  page
    .waitForFunction(
      (t) => (globalThis as any).heard.find((m: any) => m.type === t),
      type,
      patience,
    )
    .then((found) => found.jsonValue());

const PLAY = ".first-picture .button";
const heavy = (asked: string[]) =>
  asked.filter((url) => /\/(engine|content|replays)\/|embed-skirmish\/game/.test(url));

for (const [name, headers] of [
  ["without", {}],
  ["with", ISOLATED],
] as const)
  test(`an iframe alone, ${name} the outer page's headers: the picture, then the setup`, async () => {
    await visit({ options: null, headers }, async ({ page, game, asked }) => {
      const violations = await PolicyViolations.watch(page);
      assert.equal(await game.evaluate(() => crossOriginIsolated), true);
      assert.match(await game.innerText(".first-picture"), /About 100 MB to download/);
      assert.deepEqual(heavy(asked), [], "nothing of the game before the press");
      await game.click(PLAY);
      await game.waitForSelector(".setup-card", PATIENCE);
      assert.equal(await game.locator(".first-picture").count(), 0);
      assert.deepEqual(await seenLink(game), STAYS);
      assert.deepEqual(violations.seen, []);
    });
  });

test("without isolation the press opens the site's own page in a new tab", async () => {
  await visit({ options: { map: "hooked" }, browser: older }, async ({ page, game, asked }) => {
    assert.partialDeepStrictEqual(await untilHeard(page, "ready"), { newTab: true });
    await game.waitForSelector(`${PLAY}[href$="/play?map=hooked"]`, PATIENCE);
    assert.equal(await game.getAttribute(PLAY, "target"), "_blank");
    await page.context().route("**/play?*", (route) => route.fulfill({ body: "the site" }));
    const [tab] = await Promise.all([page.waitForEvent("popup"), game.click(PLAY)]);
    await tab.waitForURL("https://bar.snowtarn.dev/play?map=hooked");
    await send(page, "start");
    assert.partialDeepStrictEqual(await untilHeard(page, "error"), { kind: "here" });
    assert.deepEqual(heavy(asked), []);
    assert.deepEqual(await seenLink(game), STAYS);
  });
});

test("the outer page's headers serve a browser without the frame's own isolation", async () => {
  await visit({ headers: ISOLATED, browser: older }, async ({ page, game }) => {
    assert.partialDeepStrictEqual(await untilHeard(page, "ready"), { newTab: false });
    assert.equal(await game.evaluate(() => crossOriginIsolated), true);
  });
});

test("a game the page chose is named, and starts without the setup", async () => {
  const options = { map: "hooked", players: "1v1", difficulty: "hard" };
  await visit({ options }, async ({ page, game }) => {
    await game.waitForSelector("text=1v1 on Hooked, hard AI", PATIENCE);
    await send(page, "start");
    await untilHeard(page, "error"); // this site has no engine
    assert.equal(await game.locator(".setup-card").count(), 0);
  });
});

test("a game that nobody can play is refused, and the visitor sets one up", async () => {
  await visit({ options: { map: "moon" } }, async ({ page, game }) => {
    const { kind, text } = (await untilHeard(page, "error")) as Record<string, string>;
    assert.deepEqual({ kind, text }, { kind: "message", text: 'map: "moon" is not known' });
    await game.click(PLAY);
    await game.waitForSelector(".setup-card", PATIENCE);
  });
});

// Every message that could touch what is seen.
const TOUCHING: [string, object][] = [
  ...PARTS.map((part): [string, object] => ["off", { parts: [part] }]),
  ["off", { parts: ["all"] }],
  ["off", { parts: ["credit", ".credit-link", "link"] }],
  ["state", { topics: [...TOPICS] }],
  ["pause", {}],
  ["speed", { speed: 5 }],
  ["camera", { x: 0, z: 0, distance: 1 }],
  ["quality", { quality: "low" }],
  ["play", {}],
  ["off", { parts: [] }],
];

async function linkStays({ page, game }: Visit) {
  for (const [type, fields] of TOUCHING) {
    await send(page, type, fields);
    await game.waitForTimeout(60);
    assert.deepEqual(await seenLink(game), STAYS, `${type} ${JSON.stringify(fields)}`);
  }
}

for (const [name, device] of [
  ["desktop", DESKTOP],
  ["phone", PHONE],
] as const)
  test(`the link back stays whatever the page says, on a ${name}`, async () => {
    await visit({ device }, async (visited) => {
      await linkStays(visited);
      await visited.game.click(PLAY);
      await visited.game.waitForSelector(".setup-card", PATIENCE);
      await linkStays(visited);
    });
  });

test("a game runs, and obeys the page around", { skip: !WITH_ENGINE }, async () => {
  const options = { map: "pinewood", players: "1v1", difficulty: "beginner" };
  await visit({ options, from: WITH_ENGINE }, async (visited) => {
    const { page, game } = visited;
    await game.click(PLAY);
    await untilHeard(page, "opened", GAME_PATIENCE);
    // for a moment there are two: the early start's and the game's that follows it
    await game.locator('button:text-is("Ready")').first().click(GAME_PATIENCE);
    await untilHeard(page, "started", GAME_PATIENCE);
    await linkStays(visited);
    await send(page, "state", { topics: [...TOPICS] });
    for (const topic of TOPICS) await untilHeard(page, topic, GAME_PATIENCE);
    await send(page, "pause");
    await page.waitForFunction(
      () => (globalThis as any).heard.findLast((m: any) => m.type === "time").paused,
      undefined,
      GAME_PATIENCE,
    );
  });
});
