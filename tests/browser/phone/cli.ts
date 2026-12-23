// Usage: node phone/cli.ts --recording DIR --content DIR --out DIR [--what touch,layout,desktop,shots] [--host]
//        node phone/cli.ts --site DIR --page PATH --out DIR [--what layout,desktop] [--host]
// Serves the watch page with one recording (and its stats.json and
// cameras.json, if it has them) and the content it needs (pool/ and sha256/),
// and runs the phone interface's checks (checks.ts) in headless Chromium, or
// with --host in Chrome on the Mac (a background window of its own, under the host-browser lock). Writes results.json and screenshots to --out.
// With --site, serves a site made by `scripts/browser-replay.sh --viewer
// --site-only` (cross-origin isolated, as the engine needs) and runs the checks
// on the engine viewer page at PATH (the address that script prints).
// --what shots takes the interface's pictures (shots.ts) at --frame;
// --what toggles checks the toggle rule on every control (toggles.ts);
// --what pictures that every selected unit kind shows its picture (pictures.ts);
// --what hide measures when the playback bar is shown (bar-hide.ts: on the phone's size, and
// at the end on a laptop's, as --what desktop does);
// --what fade samples a chat caption's fade on every display frame (fade.ts).
// --what cursors checks the players' cursors at --frame (cursors.ts; open with
// --param cursors=0): nothing fetched while off, drawn when on, a team's view,
// and frame times off and on.
// --what resolution chooses each render scale in the gear menu
// (resolution.ts), with pictures at the device's pixels;
// --sizes phone,small,... takes the pictures at these sizes only (shots.ts
// SHOT_SIZES); --param K=V adds a page parameter (repeatable).
// --what sessions loads the page twice in debug mode and checks that
// each load left its own debug log file (sessions.ts); --states limits the shots.
// --what resume leaves the page at --frame and opens it again: it must come back
// there, paused, with the camera; a link's own time wins (resume.ts).
// --usage serves the watch page as a site with usage statistics on (site.json naming the
// server's own stand-in, events.jsonl in --out), so that their switch is in the pictures.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import type { Page } from "playwright-core";
import { siteConfigText } from "../../../pages/shared/site-config.mjs";
import { connectHost, launchHeadless, type Session } from "../src/browser.ts";
import { DEFAULT_HOST_PORT, hostBrowserLockPath, hostCdpUrl } from "../src/config.ts";
import { writeLocalDetails } from "../src/local-replay.ts";
import { acquireHostLock } from "../src/lock.ts";
import { whilePageMoves } from "../src/page-watch.ts";
import { gotoWhenReachable } from "../src/run-page.ts";
import { startServer } from "../src/static-server.ts";
import { barHideChecks } from "./bar-hide.ts";
import { desktopChecks, layoutChecks, touchChecks } from "./checks.ts";
import { cursorChecks } from "./cursors.ts";
import { fadeCheck } from "./fade.ts";
import { falseChecks } from "./failures.ts";
import { pictureChecks } from "./pictures.ts";
import { resolutionChecks } from "./resolution.ts";
import { resumeChecks } from "./resume.ts";
import { sessionChecks } from "./sessions.ts";
import { interfaceShots } from "./shots.ts";
import { toggleChecks } from "./toggles.ts";
import { cdpOf, emulate, LAPTOP, PHONE, stopEmulating } from "./touch.ts";

const REPO = resolve(import.meta.dirname, "../../..");
const PACKAGES = ["scene", "webgpu", "webgl2", "assets", "stream"];
// Each recording under its own path: its chunk files are cached for good, and
// another recording's files of the same name must not be taken from the cache.
const recordingPath = (dir: string) => `recordings/${basename(resolve(dir))}`;
// The recording's replay (its manifest's), which the watch page finds by its details file.
const replayOf = (dir: string): string =>
  JSON.parse(readFileSync(join(resolve(dir), "manifest.json"), "utf8")).replay.id;
const pageOf = (dir: string) => `pages/player/watch/index.html?replay=${replayOf(dir)}`;

const { values } = parseArgs({
  options: {
    recording: { type: "string" },
    content: { type: "string" },
    out: { type: "string" },
    what: { type: "string", default: "touch,layout,desktop" },
    host: { type: "boolean", default: false },
    scale: { type: "string" },
    steps: { type: "string" }, // only these touch checks (comma-separated) // device pixels per CSS pixel (default 3 on the host, 1 headless)
    site: { type: "string" },
    page: { type: "string" },
    frame: { type: "string", default: "6000" },
    sizes: { type: "string" },
    states: { type: "string" },
    usage: { type: "boolean", default: false }, // --what shots: only these states (shots.ts SHOT_STATES)
    param: { type: "string", multiple: true },
    select: { type: "string" }, // --what shots: unit ids for the orders states
  },
});
const ownSite = !values.site;
if (!values.out || (ownSite ? !values.recording || !values.content : !values.page))
  throw new Error(
    "usage: cli.ts (--recording DIR --content DIR | --site DIR --page PATH) --out DIR [--what ...] [--host]",
  );
const extraParams = (values.param ?? []).map((p) => `&${p}`).join("");
const pagePath = ownSite
  ? `${pageOf(values.recording as string)}${extraParams}`
  : (values.page as string);
const out = resolve(values.out);
const phone = { ...PHONE, scale: Number(values.scale ?? (values.host ? 3 : 1)) };
mkdirSync(out, { recursive: true });

// A site of links: the repo's pages and bundles, the recording, the content.
function makeSite(recording: string, content: string): string {
  const site = mkdtempSync(join(tmpdir(), "phone-site-"));
  mkdirSync(join(site, "renderer/ts"), { recursive: true });
  for (const p of PACKAGES) {
    mkdirSync(join(site, "renderer/ts", p));
    symlinkSync(join(REPO, "renderer/ts", p, "dist"), join(site, "renderer/ts", p, "dist"));
  }
  symlinkSync(join(REPO, "pages"), join(site, "pages"));
  mkdirSync(join(site, "recordings"));
  symlinkSync(resolve(recording), join(site, recordingPath(recording)));
  symlinkSync(resolve(content), join(site, "content"));
  writeLocalDetails(site, replayOf(recording), recordingPath(recording));
  if (values.usage) writeFileSync(join(site, "site.json"), USAGE_SITE);
  return site;
}

// The repository's own site configuration with usage statistics posted to the server itself.
const USAGE_SITE = siteConfigText({
  home: "/pages/landing/",
  usage: { events: "/events" },
});

// Opens the page and waits until it draws: the watch page reports then
// (window.result); the engine viewer reports only at the replay's end, so its
// interface (globalThis.ui) and a few frames drawn are waited for instead.
async function open(page: Page, url: string): Promise<unknown> {
  await gotoWhenReachable(page, url, 120_000);
  const drawn = page.waitForFunction(
    () => {
      const g = globalThis as { result?: unknown; ui?: { viewer?: { framesDrawn: number } } };
      if (g.result) return g.result;
      return (g.ui?.viewer?.framesDrawn ?? 0) > 10 ? { drawing: true } : null;
    },
    null,
    { timeout: 0 },
  );
  return (await whilePageMoves(page, drawn, 600_000)).jsonValue();
}

async function run(session: Session, base: string): Promise<Record<string, unknown>> {
  const { page } = session;
  const cdp = await cdpOf(page);
  const shot = async (name: string, device = false) => {
    const path = join(out, `${name}.png`);
    if (device) {
      // at the emulated device's own pixels (Playwright's picture is at CSS pixels)
      const { data } = await cdp.send("Page.captureScreenshot", { format: "png" });
      writeFileSync(path, Buffer.from(data, "base64"));
    } else await page.screenshot({ path });
  };
  const results: Record<string, unknown> = { browser: session.browserVersion };
  const what = new Set(values.what?.split(","));
  try {
    await emulate(page, cdp, ownSite ? phone : LAPTOP);
    results.start = await open(page, `${base}/${pagePath}`);
    results.screen = await page.evaluate(() => ({
      width: innerWidth,
      height: innerHeight,
      dpr: devicePixelRatio,
      layout: document.documentElement.dataset.layout,
    }));
    await shot(ownSite ? "phone-start" : "start");
    if (what.has("touch"))
      results.touch = await touchChecks(
        page,
        cdp,
        shot,
        values.steps ? new Set(values.steps.split(",")) : null,
      );
    if (what.has("layout"))
      results.layout = await layoutChecks(page, cdp, shot, phone.scale, ownSite ? "all" : "mouse");
    if (what.has("shots"))
      results.shots = await interfaceShots(page, cdp, shot, {
        frame: Number(values.frame),
        scale: phone.scale,
        sizes: values.sizes ? new Set(values.sizes.split(",")) : undefined,
        states: values.states ? new Set(values.states.split(",")) : undefined,
        select: values.select ? values.select.split(",").map(Number) : [],
        forwardOnly: !ownSite,
      });
    if (what.has("hide"))
      results.hide = await barHideChecks(page, cdp, ownSite, `${base}/${pagePath}`);
    if (what.has("resolution")) results.resolution = await resolutionChecks(page, shot);
    if (what.has("toggles")) results.toggles = await toggleChecks(page);
    if (what.has("pictures")) results.pictures = await pictureChecks(page);
    if (what.has("fade")) results.fade = await fadeCheck(page);
    if (what.has("cursors")) results.cursors = await cursorChecks(page, Number(values.frame), shot);
    if (what.has("resume"))
      results.resume = await resumeChecks(page, `${base}/${pagePath}`, Number(values.frame));
    if (what.has("sessions"))
      results.sessions = await sessionChecks(page, `${base}/${pagePath}`, site as string);
    if (what.has("desktop")) {
      await emulate(page, cdp, LAPTOP);
      // the watch page again with a mouse; the engine viewer already has one (a reload would
      // restart it) unless the sessions check left the page
      if (ownSite || what.has("sessions") || what.has("resume"))
        await open(page, `${base}/${pagePath}`);
      results.desktop = await desktopChecks(page);
      if (what.has("hide"))
        results.hideDesktop = await barHideChecks(page, cdp, false, `${base}/${pagePath}`);
      await shot("desktop");
    }
  } finally {
    await stopEmulating(cdp).catch(() => {});
  }
  return results;
}

const site = ownSite ? makeSite(values.recording as string, values.content as string) : values.site;
if (values.host) hostCdpUrl(); // an unset address fails before the lock is taken
const lock = values.host ? await acquireHostLock(hostBrowserLockPath()) : null;
const server = await startServer(
  resolve(site as string),
  values.host ? DEFAULT_HOST_PORT : 0,
  undefined,
  {
    isolation: !ownSite,
    ...(values.usage ? { events: join(resolve(out), "events.jsonl") } : {}),
    ...(values.what?.split(",").includes("sessions") ? { debug: {} } : {}),
  },
);
const session = values.host ? await connectHost(hostCdpUrl()) : await launchHeadless();
try {
  const results = await run(session, `http://localhost:${server.port}`);
  writeFileSync(join(out, "results.json"), `${JSON.stringify(results, null, 2)}\n`);
  console.log(JSON.stringify(results, null, 2));
  const failed = falseChecks(results);
  if (failed.length > 0) {
    console.error(`phone check failed: ${failed.join(", ")}`);
    process.exitCode = 1;
  }
} finally {
  await session.close();
  await server.close();
  lock?.release();
  if (ownSite) rmSync(site as string, { recursive: true });
}
