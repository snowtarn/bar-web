// The pages' unhappy states in a browser, each simulated and pictured: faults
// injected with Playwright's routes (a server error, a missing file, a dropped
// connection), the browser made offline, without WebGPU and WebGL2 or refusing
// storage (init scripts), a phone (touch emulation), and the site's engine switch
// (its site.json and the page's inline copy rewritten). Each case reports the card the page
// showed (its title and actions) or what it did instead, and whether that is what the case asks for.

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Browser, Page } from "playwright-core";
import { INLINE_CONFIG_ID, siteConfigText } from "../../../pages/shared/site-config.mjs";
import { configBlock } from "../../../pages/site/site-hints.ts";
import { SITE_PAGES } from "../../../pages/site/site-layout.ts";
import { ENGINE_NEEDS } from "../../../pages/ui/engine-support.mjs";
import { PROBLEMS } from "../../../pages/ui/problems.mjs";
import { cdpOf, emulate, LAPTOP, type Screen } from "../phone/touch.ts";
import { PHONE } from "./checks.ts";
import { ENGINE_PAGE } from "./site.ts";

type Result = Record<string, unknown>;

// The block of the page's data that holds the site's configuration.
const INLINE_BLOCK = new RegExp(
  `<script type="application/json" id="${INLINE_CONFIG_ID}">.*?</script>`,
  "s",
);

interface UnhappySite {
  root: string; // the site's folder (its site.json is rewritten for the engine cases)
  plain: string; // the site's address, served without cross-origin isolation
  isolated: string; // the same site, isolated (the engine page needs it)
  landing: string; // the landing page's path
  watch: (id: string, extra?: string) => string; // the watch page's path for a replay
  duel: { id: string }; // a recording the index has
  notThere: string; // a replay id the site has no details for
}

interface Card {
  title: string;
  text: string;
  actions: string[];
}

// The card the page shows within `ms`, or null.
async function cardOf(page: Page, ms = 30_000): Promise<Card | null> {
  try {
    await page.waitForSelector(".problem-card", { timeout: ms });
  } catch {
    return null;
  }
  return page.evaluate(() => {
    const card = document.querySelector(".problem-card") as HTMLElement;
    return {
      title: card.querySelector("h2")?.textContent ?? "",
      text: card.querySelector("p")?.textContent ?? "",
      actions: [...card.querySelectorAll(".actions > *")].map((a) => a.textContent ?? ""),
    };
  });
}

// A page of its own (routes and init scripts do not carry over), at `screen`.
async function freshPage(browser: Browser, screen: Screen): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await emulate(page, await cdpOf(page), { ...screen, scale: 1 });
  return page;
}

// The browser without WebGPU and WebGL2.
const NO_3D = () => {
  Object.defineProperty(Navigator.prototype, "gpu", { get: () => undefined });
  const original = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind, ...rest) {
    return kind === "webgl2" || kind === "webgpu" ? null : original.call(this, kind, ...rest);
  } as typeof original;
};

// A browser that refuses the page any storage (a private window with blocked site data).
const NO_STORAGE = () => {
  Object.defineProperty(window, "localStorage", {
    get() {
      throw new DOMException("The operation is insecure.", "SecurityError");
    },
  });
};

// A browser without 64-bit WebAssembly, which the engine needs.
const NO_MEMORY64 = () => {
  WebAssembly.validate = () => false;
};

// navigator.onLine reads false until the check sets window.backOnline.
const OFFLINE = () => {
  Object.defineProperty(Navigator.prototype, "onLine", {
    get: () => (window as { backOnline?: boolean }).backOnline === true,
  });
};

const titled = (card: Card | null, title: RegExp) => card !== null && title.test(card.title);

// The landing page's list: a server error twice, then the list (the back-off).
async function listRetried(page: Page, site: UnhappySite): Promise<Result> {
  let asked = 0;
  await page.route("**/replays/list.json", (route) =>
    ++asked <= 2 ? route.fulfill({ status: 503, body: "" }) : route.fallback(),
  );
  await page.goto(`${site.plain}${site.landing}`);
  const waiting = await page
    .waitForFunction(() => document.getElementById("status")?.textContent?.includes("trying again"))
    .then(() => true)
    .catch(() => false);
  const listed = await page
    .waitForSelector(".card", { timeout: 20_000 })
    .then(() => true)
    .catch(() => false);
  return { asked, waiting, listed, ok: waiting && listed && asked === 3 };
}

// The list fails every time: a card with "Try again", which works once the server is back.
async function listFailed(page: Page, site: UnhappySite, shot: Shot): Promise<Result> {
  await page.route("**/replays/list.json", (route) => route.fulfill({ status: 503, body: "" }));
  await page.goto(`${site.plain}${site.landing}`);
  const card = await cardOf(page);
  await shot("list-failed");
  await page.unroute("**/replays/list.json");
  if (card) await page.click(".problem-card .button.primary");
  const recovered = await page
    .waitForSelector(".card", { timeout: 20_000 })
    .then(() => true)
    .catch(() => false);
  return { card, recovered, ok: titled(card, /did not load/) && recovered };
}

async function listMissing(page: Page, site: UnhappySite, shot: Shot): Promise<Result> {
  await page.route("**/replays/list.json", (route) => route.fulfill({ status: 404, body: "" }));
  await page.goto(`${site.plain}${site.landing}`);
  const card = await cardOf(page);
  await shot("list-missing");
  return { card, ok: titled(card, /No replay list/) };
}

// Offline: the card says so, and the list comes by itself once the connection is back.
async function listOffline(page: Page, site: UnhappySite, shot: Shot): Promise<Result> {
  await page.addInitScript(OFFLINE);
  let down = true;
  await page.route("**/replays/list.json", (route) =>
    down ? route.abort("internetdisconnected") : route.fallback(),
  );
  await page.goto(`${site.plain}${site.landing}`);
  const card = await cardOf(page);
  await shot("list-offline");
  down = false;
  await page.evaluate(() => {
    (window as { backOnline?: boolean }).backOnline = true;
    dispatchEvent(new Event("online"));
  });
  const recovered = await page
    .waitForSelector(".card", { timeout: 20_000 })
    .then(() => true)
    .catch(() => false);
  return { card, recovered, ok: titled(card, /offline/) && recovered };
}

// What the pasted link is answered with, once it is.
async function linkAnswer(page: Page): Promise<string> {
  await page
    .waitForFunction(() => document.getElementById("link-answer")?.textContent, null, {
      timeout: 20_000,
    })
    .catch(() => {});
  return (await page.textContent("#link-answer").catch(() => "")) ?? "";
}

const NOT_ON_SITE = "This replay is not on this site";

// Storage refused: the list and a pasted link's answer still show, and the watch page says that
// nothing is kept.
async function storageRefused(page: Page, site: UnhappySite, shot: Shot): Promise<Result> {
  await page.addInitScript(NO_STORAGE);
  await page.goto(`${site.plain}${site.landing}?replay=00000000000000000000000000000abc`);
  const listed = await page
    .waitForSelector(".card", { timeout: 20_000 })
    .then(() => true)
    .catch(() => false);
  const answer = await linkAnswer(page);
  await shot("storage-refused");
  await page.goto(`${site.plain}${site.watch(site.duel.id)}`);
  const toast = page.locator(".toast", { hasText: PROBLEMS.storageRefused().title });
  const told = await toast
    .waitFor({ timeout: 60_000 })
    .then(() => true)
    .catch(() => false);
  await shot("storage-refused-watch");
  return { listed, answer, told, ok: listed && told && answer.includes(NOT_ON_SITE) };
}

const MIRRORED_ID = "00000000000000000000000000000abc";
const ABSENT_ID = "00000000000000000000000000000def";
const ENGINE_VERSION = "2026.09.03";

// An engine index naming the mirrored replay (playable), written for the switch's "on" half;
// returns how to put the site back.
function withEngineIndex(root: string): () => void {
  const path = join(root, "replays", "engine.json");
  const before = existsSync(path) ? readFileSync(path, "utf8") : null;
  mkdirSync(join(root, "replays"), { recursive: true });
  const replays = [{ id: MIRRORED_ID, playable: true, engine: ENGINE_VERSION }];
  writeFileSync(path, JSON.stringify({ replays }));
  return () => (before === null ? rmSync(path) : writeFileSync(path, before));
}

// The site's engine switch, off (as site.json comes) and on: the engine choice and a
// pasted link's offer, which in a browser without 64-bit WebAssembly says what is missing. A link
// to a replay the engine index does not mirror is told as not on this site.
async function engineSwitch(browser: Browser, site: UnhappySite, shot: Shot): Promise<Result> {
  const offers = async (screen: Screen, name: string, { id = MIRRORED_ID, old = false } = {}) => {
    const page = await freshPage(browser, screen);
    if (old) await page.addInitScript(NO_MEMORY64);
    await page.goto(`${site.plain}${site.landing}?replay=${id}`);
    await page.waitForSelector(".card", { timeout: 20_000 }).catch(() => {});
    const answer = await linkAnswer(page);
    await page.click("#filters-toggle").catch(() => {});
    const engineChoice = await page.evaluate(
      () => document.getElementById("all")?.closest("label")?.hidden === false,
    );
    const seen = { engineChoice, answer };
    await shot(name, page);
    await page.context().close();
    return seen;
  };
  const off = await offers(LAPTOP, "engine-off");
  const config = join(site.root, "site.json");
  const before = readFileSync(config, "utf8");
  // the landing page carries the configuration inline (pages/site/site-hints.ts): rewritten with it
  const page = join(site.root, SITE_PAGES.landing.file);
  const pageBefore = readFileSync(page, "utf8");
  const withEngine = siteConfigText({
    ...JSON.parse(before),
    engine: {
      versions: [
        { version: ENGINE_VERSION, build: `${site.plain}/engine/x/`, manifest: "/manifest.json" },
      ],
      index: `${site.plain}/replays/engine.json`,
    },
  });
  writeFileSync(config, withEngine);
  writeFileSync(
    page,
    pageBefore.replace(INLINE_BLOCK, () => configBlock(withEngine)),
  );
  const restoreIndex = withEngineIndex(site.root);
  try {
    const on = await offers(LAPTOP, "engine-on");
    const phone = await offers(PHONE, "engine-on-phone", { old: true });
    const absent = await offers(LAPTOP, "engine-on-absent", { id: ABSENT_ID });
    return {
      off,
      on,
      phone,
      absent,
      ok:
        !off.engineChoice &&
        !off.answer.includes("Run with the engine") &&
        on.engineChoice &&
        on.answer.includes("Run with the engine") &&
        phone.answer.includes(ENGINE_NEEDS.memory64) &&
        !absent.answer.includes("Run with the engine") &&
        absent.answer.includes(NOT_ON_SITE),
    };
  } finally {
    writeFileSync(config, before);
    writeFileSync(page, pageBefore);
    restoreIndex();
  }
}

// A replay the site has no details for: the card leads to the list.
async function replayMissing(page: Page, site: UnhappySite, shot: Shot): Promise<Result> {
  await page.goto(`${site.plain}${site.watch(site.notThere)}`);
  const card = await cardOf(page);
  await shot("replay-missing");
  return { card, ok: titled(card, /not here/) && card?.actions.includes("All replays") === true };
}

// The details name a recording that is not there (it was taken down after the list was
// made): the card leads to the list.
async function recordingGone(page: Page, site: UnhappySite): Promise<Result> {
  await page.route("**/manifest.json", (route) => route.fulfill({ status: 404, body: "" }));
  await page.goto(`${site.plain}${site.watch(site.duel.id)}`);
  const card = await cardOf(page);
  return { card, ok: titled(card, /not here/) };
}

// The recording's server answers errors: tried again, then a card with "Try again".
async function replayFailed(page: Page, site: UnhappySite, shot: Shot): Promise<Result> {
  await page.route("**/manifest.json", (route) => route.fulfill({ status: 503, body: "" }));
  await page.goto(`${site.plain}${site.watch(site.duel.id)}`);
  const card = await cardOf(page, 60_000);
  await shot("replay-failed");
  return { card, ok: titled(card, /did not load/) && card?.actions[0] === "Try again" };
}

async function noDrawing(page: Page, site: UnhappySite, shot: Shot): Promise<Result> {
  await page.addInitScript(NO_3D);
  await page.goto(`${site.plain}${site.watch(site.duel.id)}`);
  const card = await cardOf(page, 60_000);
  await shot("no-drawing");
  return { card, ok: titled(card, /cannot draw/) };
}

// A part loaded only when needed is gone, as after a deploy (the host keeps only its
// current version's files): the WebGL2 backend's module answers 404 for a page that
// chose WebGL2. The page must say the site was updated and offer a reload.
const DEFINES_GL_BACKEND = /\bas GlBackend\b|\bclass GlBackend\b/;

async function updated(page: Page, site: UnhappySite, shot: Shot): Promise<Result> {
  await page.route(/\.m?js(\?|$)/, async (route) => {
    const response = await route.fetch();
    const body = await response.text();
    if (DEFINES_GL_BACKEND.test(body)) await route.fulfill({ status: 404, body: "" });
    else await route.fulfill({ response, body });
  });
  await page.goto(`${site.plain}${site.watch(site.duel.id, "?renderer=webgl2")}`);
  const card = await cardOf(page, 60_000);
  await shot("updated");
  return { card, ok: titled(card, /site was updated/) && card?.actions[0] === "Reload" };
}

// The recording's start file is not what it should be: the replay cannot be read.
async function damaged(page: Page, site: UnhappySite, shot: Shot): Promise<Result> {
  await page.route("**/start.bin*", (route) =>
    route.fulfill({ status: 200, body: "not a start file" }),
  );
  await page.goto(`${site.plain}${site.watch(site.duel.id)}`);
  const card = await cardOf(page, 60_000);
  await shot("damaged");
  return { card, ok: titled(card, /could not be read|did not load/) };
}

// The replay's interface is up (globalThis.ui is set once the first picture's work is done).
const replayUp = (page: Page) =>
  page.waitForFunction(() => (globalThis as { ui?: { viewer?: unknown } }).ui?.viewer, null, {
    timeout: 120_000,
  });

// Takes the renderer's own device (a WebGPU backend's), else the canvas's WebGL2 context.
function loseGraphics(page: Page): Promise<string> {
  return page.evaluate(() => {
    type Ui = { ui?: { viewer?: { backend?: { device?: { destroy(): void } } } } };
    const device = (globalThis as Ui).ui?.viewer?.backend?.device;
    if (device) {
      device.destroy();
      return "webgpu: device destroyed";
    }
    const gl = document.querySelector("canvas")?.getContext("webgl2");
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    return "webgl2: context lost";
  });
}

interface Playing {
  ui: {
    player: { frame: number };
    ui: {
      ctx: {
        wantedSpeed: number;
        transport: {
          seek(frame: number): Promise<void>;
          setPlayback(speed: number, paused: boolean): void;
          paused(): boolean;
        };
      };
    };
  };
}

const PLACE = { frame: 1800, speed: 2, paused: true };

const setPlace = (page: Page, place: typeof PLACE) =>
  page.evaluate(async ({ frame, speed, paused }) => {
    const { ctx } = (globalThis as unknown as Playing).ui.ui;
    ctx.wantedSpeed = speed;
    ctx.transport.setPlayback(speed, paused);
    await ctx.transport.seek(frame);
  }, place);

// Resolves once the player itself says it is at `place`.
const isAt = (page: Page, place: typeof PLACE) =>
  page.waitForFunction(
    ({ frame, speed, paused }) => {
      const { player, ui } = (globalThis as unknown as Playing).ui;
      const { wantedSpeed, transport } = ui.ctx;
      return player.frame === frame && wantedSpeed === speed && transport.paused() === paused;
    },
    place,
    { timeout: 60_000 },
  );

// Whether a page loaded again has come to `place`.
const cameBack = (page: Page, place: typeof PLACE) =>
  replayUp(page)
    .then(() => isAt(page, place))
    .then(() => true)
    .catch(() => false);

// The page's next load, begun by `act`.
async function loadedAgain(page: Page, act: () => Promise<unknown>): Promise<void> {
  const loaded = page.waitForEvent("load", { timeout: 60_000 });
  await act();
  await loaded;
}

// The graphics lost three times in a row: the page comes back by itself at the same moment twice,
// then a card offers a reload, which keeps the moment too.
async function gpuLost(page: Page, site: UnhappySite, shot: Shot): Promise<Result> {
  await page.goto(`${site.plain}${site.watch(site.duel.id)}`);
  await replayUp(page);
  await setPlace(page, PLACE);
  await isAt(page, PLACE);
  const how: string[] = [];
  const back: boolean[] = [];
  for (let time = 0; time < 2; time++) {
    await loadedAgain(page, async () => how.push(await loseGraphics(page)));
    back.push(await cameBack(page, PLACE));
  }
  await loseGraphics(page);
  const card = await cardOf(page, 15_000);
  await shot("gpu-lost");
  await loadedAgain(page, () => page.click(".problem-card .button.primary"));
  back.push(await cameBack(page, PLACE));
  const ok = titled(card, /graphics stopped/) && card?.actions[0] === "Reload";
  return { how, back, card, ok: ok && back.every(Boolean) };
}

// The engine page where it cannot run: on a phone, without isolation, on a site without
// an engine.
async function enginePage(page: Page, base: string, shot: Shot, name: string): Promise<Result> {
  await page.goto(`${base}/${ENGINE_PAGE}?replay=00000000000000000000000000000abc`);
  const card = await cardOf(page);
  await shot(name);
  return { card, ok: card?.actions.includes("Watch recorded replays") === true };
}

type Shot = (name: string, page?: Page) => Promise<void>;

export async function unhappyChecks(browser: Browser, site: UnhappySite, out: string) {
  const results: Record<string, Result> = {};
  const run = async (
    name: string,
    screen: Screen,
    check: (page: Page, shot: Shot) => Promise<Result>,
  ) => {
    const page = await freshPage(browser, screen);
    const shot: Shot = (shotName, other = page) =>
      other
        .screenshot({ path: join(out, `${shotName}-${screen.width}x${screen.height}.png`) })
        .then(() => {});
    try {
      results[name] = await check(page, shot);
    } catch (error) {
      results[name] = { ok: false, error: `${error}` };
    } finally {
      await page.context().close();
    }
    console.log(`${name}: ${results[name]?.ok ? "ok" : "FAILED"}`);
  };
  await run("listRetried", LAPTOP, (p) => listRetried(p, site));
  await run("listFailed", LAPTOP, (p, s) => listFailed(p, site, s));
  await run("listFailedPhone", PHONE, (p, s) => listFailed(p, site, s));
  await run("listMissing", LAPTOP, (p, s) => listMissing(p, site, s));
  await run("listOffline", LAPTOP, (p, s) => listOffline(p, site, s));
  await run("storageRefused", LAPTOP, (p, s) => storageRefused(p, site, s));
  results.engineSwitch = await engineSwitch(browser, site, (name, page) =>
    (page as Page).screenshot({ path: join(out, `${name}.png`) }).then(() => {}),
  ).catch((error) => ({ ok: false, error: `${error}` }));
  console.log(`engineSwitch: ${results.engineSwitch?.ok ? "ok" : "FAILED"}`);
  await run("replayMissing", LAPTOP, (p, s) => replayMissing(p, site, s));
  await run("replayMissingPhone", PHONE, (p, s) => replayMissing(p, site, s));
  await run("recordingGone", LAPTOP, (p) => recordingGone(p, site));
  await run("replayFailed", LAPTOP, (p, s) => replayFailed(p, site, s));
  await run("noDrawing", LAPTOP, (p, s) => noDrawing(p, site, s));
  await run("damaged", LAPTOP, (p, s) => damaged(p, site, s));
  await run("gpuLost", LAPTOP, (p, s) => gpuLost(p, site, s));
  await run("updated", LAPTOP, (p, s) => updated(p, site, s));
  await run("engineOnPhone", PHONE, (p, s) => enginePage(p, site.isolated, s, "engine-phone"));
  await run("engineNotIsolated", LAPTOP, (p, s) =>
    enginePage(p, site.plain, s, "engine-not-isolated"),
  );
  await run("engineOff", LAPTOP, (p, s) => enginePage(p, site.isolated, s, "engine-off-page"));
  return results;
}
