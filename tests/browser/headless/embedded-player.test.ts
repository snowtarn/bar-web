// The player in a frame of another origin's page (docs/embedding.md), as a built site serves it:
// the documentation's two examples, a recording that plays to its end, and the link that stays.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import type { Frame, Page } from "playwright-core";
import { PARTS, TOPICS } from "../../../pages/player/embed/protocol.mjs";
import { buildSite } from "../../../pages/site/build-site.ts";
import { parseHeaders } from "../../../pages/site/site-headers.ts";
import { CREDIT_HREF } from "../../../pages/ui/credit-link.mjs";
import { launchHeadless, type Session } from "../src/browser.ts";
import { type ExampleServer, type Recording, serveExamples } from "../src/embed-example.ts";
import { PolicyViolations } from "../src/policy-violations.ts";
import { smallGame } from "../src/small-game.ts";
import { type StaticServer, startServer } from "../src/static-server.ts";

const REPO = new URL("../../../", import.meta.url).pathname;
const SECONDS = 8;
const PATIENCE = { timeout: 60_000 };
const DESKTOP = { width: 1000, height: 640 };
const PHONE = { viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true };

let folder: string;
let data: StaticServer;
let site: StaticServer;
let session: Session;
let files: Map<string, Uint8Array>;

before(async () => {
  folder = mkdtempSync(join(tmpdir(), "embedded-player-"));
  const out = join(folder, "site");
  const store = join(folder, "data"); // none of the game's files: each is asked of the page
  mkdirSync(store);
  data = await startServer(store, 0, undefined, { isolation: false, cors: ["*"] });
  await buildSite(REPO, out, { data: [`http://127.0.0.1:${data.port}/`] });
  const siteHeaders = parseHeaders(readFileSync(join(out, "_headers"), "utf8"));
  site = await startServer(out, 0, undefined, { isolation: false, siteHeaders });
  session = await launchHeadless();
  files = smallGame(SECONDS);
});

after(async () => {
  await session?.close();
  await site?.close();
  await data?.close();
  rmSync(folder, { recursive: true, force: true });
});

const ours: Recording = async (name) => files.get(name) ?? null;

interface Visit {
  page: Page;
  player: Frame;
  server: ExampleServer;
}

/** Opens the example `name` and waits for the player's interface. */
async function visit(
  name: string,
  body: (visit: Visit) => Promise<void>,
  { recording = ours, device = { viewport: DESKTOP } as object } = {},
) {
  const server = await serveExamples(`http://127.0.0.1:${site.port}`, recording);
  const context = await (session.browser as NonNullable<Session["browser"]>).newContext(device);
  await context.addInitScript(collectMessages);
  const page = await context.newPage();
  page.on("pageerror", (error) => console.error(`page: ${error.message}`));
  page.on("console", (m) => process.env.LOG && console.log(`${m.type()}: ${m.text()}`));
  try {
    await page.goto(`${server.origin}/${name}`);
    const frame = await (await page.waitForSelector("iframe")).contentFrame();
    await body({ page, player: frame as Frame, server });
  } finally {
    await context.close();
    server.close();
  }
}

const shown = (player: Frame) => player.waitForSelector("#bar .time", PATIENCE);
const send = (page: Page, type: string, fields: object = {}) =>
  page.evaluate(([t, f]) => (globalThis as any).player.send(t, f), [type, fields] as const);

// In the page around: collects all that the player says, for untilHeard.
function collectMessages() {
  const all: { type: string }[] = [];
  Object.assign(globalThis, { heard: all });
  addEventListener("message", ({ data }) => all.push(data));
}
const untilHeard = (page: Page, type: string, where = "true") =>
  page
    .waitForFunction(
      ([t, w]) =>
        (globalThis as any).heard.findLast(
          (m: any) => m.type === t && new Function("m", `return ${w}`)(m),
        ),
      [type, where] as const,
      PATIENCE,
    )
    .then((found) => found.jsonValue());

test("a page draws its own resource bars from what the player tells it", async () => {
  await visit("bars", async ({ page, player, server }) => {
    const violations = await PolicyViolations.watch(page);
    await shown(player);
    await page.waitForFunction(() => /Player\d.*metal/.test(document.body.innerText), PATIENCE);
    assert.match(await page.innerText("#metal"), /\d+ \/ \d+ +[+−][\d.]+/);
    assert.match(await page.innerText("#share"), /\d+% : \d+%/);
    assert.equal(await player.isVisible("#resources"), false, "the player's own are off");
    assert.ok(server.asked.includes("manifest.json"));
    assert.deepEqual(violations.seen, []);
  });
});

test("the recording plays to its end, and a seek goes back", async () => {
  await visit("bars", async ({ page, player }) => {
    await shown(player);
    await send(page, "state", { topics: [...TOPICS] });
    await send(page, "speed", { speed: 4 });
    await untilHeard(page, "ended");
    await player.waitForSelector(".replay-end", PATIENCE);
    await send(page, "seek", { seconds: 2 });
    const time = await untilHeard(page, "time", "!m.ended && m.seconds < 3");
    assert.equal((time as { length: number }).length, 7.97); // from the first frame to the last
  });
});

test("a page's marks and button, and what the player says of a press", async () => {
  await visit("events", async ({ page, player }) => {
    await shown(player);
    await send(page, "pause");
    await player.waitForSelector("#bar .marker.own", PATIENCE);
    assert.equal(await player.locator("#bar .marker.own").count(), 3);
    await player.click("#bar button.extra");
    await page.waitForSelector("#list", PATIENCE); // shown by the button
    await player.click('#bar .marker.own[title^="Second factory"]');
    await page.waitForSelector('#list .pressed[data-id="factory"]', PATIENCE);
    await player.click("#bar .gear");
    await player.click('#bar-menu button:text-is("Buildings")');
    await player.waitForFunction(() => document.querySelectorAll(".marker.own").length === 2);
  });
});

test("a page's markers stand in the picture for their time", async () => {
  await visit("events", async ({ page, player }) => {
    await shown(player);
    await send(page, "pause");
    await send(page, "off", { parts: ["minimap", "players"] });
    await send(page, "markers", {
      markers: [
        { id: "place", label: "<b>Here</b>", x: 4000, z: 4000, from: 3, to: 5, radius: 800 },
        { id: "unit", label: "Commander", unit: 10 },
        { id: "gone", label: "Nobody", unit: 31_000 },
      ],
    });
    const labels = player.locator(".world-marker:visible");
    await send(page, "seek", { seconds: 1 });
    await untilHeard(page, "time", "!m.seeking && m.seconds === 1");
    await player.waitForSelector(".world-marker:visible", PATIENCE);
    assert.deepEqual(await labels.allTextContents(), ["Commander"]);
    await send(page, "seek", { seconds: 4 });
    await player.waitForSelector(".world-marker:visible >> text=Here", PATIENCE);
    assert.deepEqual(await labels.allTextContents(), ["<b>Here</b>", "Commander"]);
    await labels.first().click();
    assert.equal(((await untilHeard(page, "markerClick")) as { id: string }).id, "place");
  });
});

// Every message that could touch the interface, each as far as it goes.
const TOUCHING: [string, object][] = [
  ["off", { parts: [] }],
  ...PARTS.map((part): [string, object] => ["off", { parts: [part] }]),
  ["off", { parts: ["all"] }],
  ["off", { parts: ["credit", ".credit-link", "link"] }],
  ["pause", {}],
  ["seek", { seconds: 1 }],
  ["speed", { speed: 32 }],
  ["follow", { player: 0 }],
  ["follow", { player: null }],
  ["fog", { side: 0 }],
  ["camera", { x: 0, z: 0, distance: 1 }],
  ["quality", { quality: "low" }],
  [
    "timeline",
    {
      groups: [{ id: "g", label: "W".repeat(200), icon: "flag", colour: "#ffffff" }],
      events: Array.from({ length: 300 }, (_, k) => ({
        id: `${k}`,
        group: "g",
        seconds: k / 40,
        label: "W".repeat(200),
      })),
    },
  ],
  [
    "markers",
    {
      markers: Array.from({ length: 200 }, (_, k) => ({
        id: `${k}`,
        label: "W".repeat(200),
        x: k * 40,
        z: 8000,
        radius: 30_000,
      })),
    },
  ],
  [
    "buttons",
    {
      buttons: Array.from({ length: 8 }, (_, k) => ({
        id: `${k}`,
        label: "W".repeat(200),
        icon: "flag",
        spot: k % 2 ? "bar" : "menu",
      })),
    },
  ],
];

interface SeenLink {
  href: string;
  target: string;
  rel: string;
  onTop: boolean;
  inside: boolean;
}

const seenLink = (player: Frame): Promise<SeenLink> =>
  player.evaluate(() => {
    const link = document.querySelector<HTMLAnchorElement>(".credit-link");
    if (!link) throw new Error("the link is gone");
    const box = link.getBoundingClientRect();
    const points = [0.05, 0.5, 0.95].map(
      (part) => [box.left + part * box.width, box.top + box.height / 2] as const,
    );
    return {
      href: link.href,
      target: link.target,
      rel: link.rel,
      onTop:
        link.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
        points.every(([x, y]) => document.elementFromPoint(x, y) === link),
      inside: box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight,
    };
  });

const STAYS = { href: CREDIT_HREF, target: "_blank", rel: "noopener", onTop: true, inside: true };

for (const [name, device] of [
  ["desktop", { viewport: DESKTOP }],
  ["phone", PHONE],
] as const)
  test(`the link back stays whatever the page says, on a ${name}`, async () => {
    await visit(
      "events",
      async ({ page, player }) => {
        await player.waitForSelector(".credit-link", PATIENCE);
        assert.deepEqual(await seenLink(player), STAYS, "while it loads");
        await shown(player);
        for (const [type, fields] of TOUCHING) {
          await send(page, type, fields);
          await player.waitForTimeout(60);
          assert.deepEqual(await seenLink(player), STAYS, `${type} ${JSON.stringify(fields)}`);
        }
        await send(page, "off", { parts: [] });
        await player.locator("#bar .gear").dispatchEvent("click");
        assert.deepEqual(await seenLink(player), STAYS, "with the menu open");
      },
      { device },
    );
  });

test("a damaged recording ends in a card, and the page is told", async () => {
  const damaged: Recording = async (name) =>
    name.startsWith("chunks/") ? new Uint8Array(500).fill(255) : ours(name);
  await visit(
    "bars",
    async ({ page, player }) => {
      await player.waitForSelector(".problem-card", PATIENCE);
      const said = (await untilHeard(page, "error")) as { kind: string };
      assert.equal(said.kind, "damaged");
      assert.deepEqual(await seenLink(player), STAYS);
    },
    { recording: damaged },
  );
});

test("a recording that is not there says so", async () => {
  await visit(
    "bars",
    async ({ page, player }) => {
      await player.waitForSelector(".problem-card", PATIENCE);
      assert.equal(((await untilHeard(page, "error")) as { kind: string }).kind, "missing");
    },
    { recording: async () => null },
  );
});

test("no other page of the site goes into a frame", async () => {
  await visit("bars", async ({ page }) => {
    const other = `http://127.0.0.1:${site.port}/replays`;
    const text = await page.evaluate(async (src) => {
      const frame = Object.assign(document.createElement("iframe"), { src });
      document.body.append(frame);
      await new Promise((resolve) => frame.addEventListener("load", resolve));
      return frame.contentDocument === null;
    }, other);
    assert.equal(text, true);
    const frame = page.frames().at(-1) as Frame;
    assert.equal(await frame.locator("main, .site-nav").count(), 0);
  });
});
