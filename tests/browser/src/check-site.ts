// Loads one page from a running server (scripts/check-site.sh starts the dev server on an
// exported site or a published folder) in headless Chromium and fails on anything a visitor
// would hit: a request that fails or answers 400 or more (a missing file included), an
// uncaught page error, an error in the console, a content security policy violation of the
// page or of any of its workers (policy-violations.ts), or a page that never reports. Waits for the
// `window.result` the page sets when done (the watch page with measure=1). With --listen S
// it opens the page as a visitor does instead, taps once and fails unless a sound
// starts within S seconds (listen.ts). With --origins A,B a request to any other origin
// is a problem too (pages and their data on the origins named, nothing elsewhere). With
// --sources A,B (the site's data sources in order) a 404 of one for a file a later one answered
// is the site's fallback (data-fallback.ts), not a problem (nor the browser's abort and console line for it).
// CHECK_SITE_HEADERS (a JSON object, from the environment, never the command line) adds
// those headers to requests to the page's own origin only, its workers' included
// (login-headers.ts): a host's login for automated checks; requests to the data origin
// stay as a visitor's. It cannot go with --profile (a kept profile has no browser session).
// With --host the page opens in Chrome on the host (a background window of its own, under the host-browser
// lock), so that the host's audio is the one tried.
// --isolated: the page must be cross-origin isolated (the engine page). --memory: the
// page's memory is sampled while it runs (memory-sampler.ts; the peak goes into the
// report). --profile DIR keeps headless Chromium's profile (and the page's OPFS) there.
// --beacon: Cloudflare Web Analytics' beacon must load and report (beacon-check.ts); the
// page is left for about:blank at the end, so that a report sent on leaving is seen.
// --cold: a first visit in a browser that kept its profile (--host): the page's origin's
// storage and the browser's HTTP cache are cleared first (cold-start.ts).
// --phone: the page is opened on an emulated phone (844x390, touch), the layout phones get.
// --scroll: the landing page's list is then scrolled to its end, as a visitor scrolls it: it
// must grow and fetch a second page of the paged list where the view has more than one
// (list-scroll.ts; the report's "scroll"), and then show cards in an order chosen from the
// search bar's order menu (landing-order.ts; the report's "scroll.order").
// --cpu-profile: V8 CPU profiles of the page and its workers, the engine's threads included,
// from the start until the page reports (cpu-profiles.ts): .cpuprofile files in <out>/cpu, and
// each target's functions by self time in the report's "cpu". Needs --out.
// --cookie NAME=VALUE: the browser has this cookie for the page's origin, as a visitor has a
// login's (the login's stand-in, login-stand-in.ts, asks for it); the page's requests carry
// it only where the browser sends credentials.
// A request the browser aborts on its own (the background revalidation of a file the page
// already has: request-failures.ts) is not a failure, nor is one the landing page drops.
// A page that links a web manifest must get it, asked for as the browser asks for it when it
// offers to install the page (web-manifest.ts).
// Usage: node src/check-site.ts <url> [--timeout S] [--listen S] [--selection SIZES [--selection-from F]] [--origins A,B] [--sources A,B] [--isolated]
//          [--memory] [--profile DIR] [--beacon] [--host] [--cold] [--phone] [--scroll] [--cookie NAME=VALUE]
//          [--cpu-profile] [--out DIR]
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { emulate, PHONE } from "../phone/touch.ts";
import { beaconProblems, beaconRequests, type SeenRequest } from "./beacon-check.ts";
import { closeSession, connectHost, launchHeadless } from "./browser.ts";
import { coldStart } from "./cold-start.ts";
import { hostBrowserLockPath, hostCdpUrl } from "./config.ts";
import { CpuProfiles } from "./cpu-profiles.ts";
import { isOptional, notFoundCovered, withoutCovered } from "./data-fallback.ts";
import { chooseOrder, orderProblem } from "./landing-order.ts";
import { listRequests, scrollProblem, scrollThroughList } from "./list-scroll.ts";
import { listen, listenProblem } from "./listen.ts";
import { acquireHostLock } from "./lock.ts";
import { sendLogin } from "./login-headers.ts";
import { measureInPage, startMemorySampler } from "./memory-sampler.ts";
import { elsewhere, extraHeaders, forbiddenRequest } from "./origins.ts";
import { PageWatch, takePicture } from "./page-watch.ts";
import { PolicyViolations } from "./policy-violations.ts";
import {
  isBackgroundRevalidation,
  isFetchAheadDropped,
  isObjectUrlAbort,
} from "./request-failures.ts";
import { summarizeRequests } from "./request-summary.ts";
import { runPage } from "./run-page.ts";
import {
  BOX_SIZE,
  measureSelections,
  type Phase,
  type SelectionRun,
  selectionProblems,
} from "./selection.ts";
import { checkManifest } from "./web-manifest.ts";

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    timeout: { type: "string", default: "180" },
    listen: { type: "string" },
    selection: { type: "string" },
    "selection-from": { type: "string", default: "0" },
    origins: { type: "string" },
    sources: { type: "string" },
    isolated: { type: "boolean", default: false },
    memory: { type: "boolean", default: false },
    "cpu-profile": { type: "boolean", default: false },
    beacon: { type: "boolean", default: false },
    profile: { type: "string" },
    host: { type: "boolean", default: false },
    cold: { type: "boolean", default: false },
    scroll: { type: "boolean", default: false },
    phone: { type: "boolean", default: false },
    cookie: { type: "string" },
    forbid: { type: "string", multiple: true },
    out: { type: "string" },
  },
});
const [url] = positionals;
const MEMORY_PAUSE_MS = 10_000;
// How long the beacon may take to report, before and after leaving the page.
const REPORT_WAIT_MS = 5000;
const CONSOLE_LINES = 500; // of the watch page's console, kept in the report
if (!url)
  throw new Error(
    "usage: check-site.ts <url> [--timeout S] [--listen S] [--selection SIZES [--selection-from F]] [--origins A,B] [--sources A,B] [--isolated] [--memory] [--profile DIR] [--beacon] [--host] [--cold] [--phone] [--scroll] [--cookie NAME=VALUE] [--forbid PART]... [--cpu-profile] [--out DIR]",
  );

if (values["cpu-profile"] && !values.out) throw new Error("--cpu-profile needs --out");
if (values.host) hostCdpUrl(); // an unset address fails before the lock is taken
const lock = values.host ? await acquireHostLock(hostBrowserLockPath()) : null;
const session = values.host
  ? await connectHost(hostCdpUrl())
  : await launchHeadless(values.profile ? { profile: values.profile } : {});
const login = extraHeaders(process.env.CHECK_SITE_HEADERS);
if (login) {
  const browser = session.page.context().browser();
  if (!browser) throw new Error("CHECK_SITE_HEADERS needs a browser without a kept profile");
  await sendLogin(browser, new URL(url).origin, login);
}
if (values.cookie) await addCookie(values.cookie);
if (values.cold) await coldStart(session.page, new URL(url).origin);
if (values.phone) {
  const cdp = await session.page.context().newCDPSession(session.page);
  await emulate(session.page, cdp, PHONE);
}
const violations = await PolicyViolations.watch(session.page);
const problems: string[] = [];
const answered = new Set<string>();
session.page.on("response", (r) => answered.add(r.url()));
// The site's data sources in order (--sources): a 404 of one for a file a later one answered
// is the site's fallback (data-fallback.ts), told only when no later source answered; so are the
// browser's aborts of such a 404's body and its console line for it.
const sources = values.sources?.split(",") ?? [];
const answeredBelow400 = new Set<string>();
const notFound: string[] = [];
const failedAtSource: string[] = [];
const covered = (url: string) => notFoundCovered(url, sources, answeredBelow400);
session.page.on("requestfailed", (r) => {
  const failed = {
    url: r.url(),
    errorText: r.failure()?.errorText,
    resourceType: r.resourceType(),
  };
  if (values.scroll && isFetchAheadDropped(failed)) return;
  if (notFound.includes(failed.url)) failedAtSource.push(failed.url);
  else if (!isBackgroundRevalidation(failed, answered) && !isObjectUrlAbort(failed))
    problems.push(`request failed: ${failed.url} (${failed.errorText})`);
});
const origins = values.origins?.split(",");
session.page.on("request", (r) => {
  const problem = origins ? elsewhere(r.url(), origins) : null;
  if (problem) problems.push(problem);
});
session.page.on("response", (r) => {
  if (r.status() < 400) answeredBelow400.add(r.url());
  else if (r.status() === 404 && (sources.length > 1 || isOptional(r.url())))
    notFound.push(r.url());
  else problems.push(`HTTP ${r.status()}: ${r.url()}`);
});
let untouchable = values.forbid ?? []; // addresses the page must not request
const seen: SeenRequest[] = [];
session.page.on("request", (r) => {
  seen.push({ url: r.url(), method: r.method() });
  const forbidden = forbiddenRequest(r.url(), untouchable);
  if (forbidden) problems.push(forbidden);
  untouchable = untouchable.filter((part) => !r.url().includes(part)); // told once
});
session.page.on("response", (r) => {
  const request = seen.findLast((s) => s.url === r.url() && s.status === undefined);
  if (request) request.status = r.status();
});
const asked = values.scroll ? listRequests(session.page) : null;
// The order the landing check chooses from the order menu after scrolling.
const LANDING_ORDER = "long";
// How long each stretch of a selection check (before, during, after) is measured.
const SELECTION_PHASE_S = 10;
const out = values.out;
if (out) mkdirSync(out, { recursive: true });
// The addresses the page needs. One on this machine that dies ends the check.
const servers = [url, ...(origins ?? [])];
const failedPath = out ? join(out, "failed") : undefined;
let report: unknown;
try {
  if (values.selection) report = await kept(selected(values.selection));
  else report = values.listen ? await kept(listened(values.listen)) : await visited();
  if (values.beacon) problems.push(...(await beaconAfterLeaving()));
  problems.push(...violations.seen);
  for (const url of notFound) if (!covered(url)) problems.push(`HTTP 404: ${url}`);
  for (const url of failedAtSource) if (!covered(url)) problems.push(`request failed: ${url}`);
} catch (error) {
  problems.push(`check: ${error instanceof Error ? error.message : error}`);
} finally {
  await closeSession(session);
  lock?.release();
}

// The work, with the page's picture, state and console kept when it fails.
async function kept<T>(work: Promise<T>): Promise<T> {
  const watch = new PageWatch(session.page);
  try {
    return await work;
  } catch (error) {
    if (out) await watch.keep(out, "failed", String(error));
    throw error;
  } finally {
    watch.stop();
  }
}

// The page run to its report (window.result), with its errors and console.
async function visited() {
  const sampler = values.memory
    ? startMemorySampler(() => session.page.evaluate(measureInPage), MEMORY_PAUSE_MS)
    : null;
  const profiles = values["cpu-profile"] ? new CpuProfiles(session.page, url as string) : null;
  await profiles?.start();
  const r = await runPage(session.page, {
    url: url as string,
    timeoutMs: Number(values.timeout) * 1000,
    servers,
    failedPath,
    ...(out ? { screenshotPath: join(out, "page.png") } : {}),
  });
  const memory = await sampler?.stop();
  const cpu = profiles ? await profiles.stop(cpuFolder(out as string)) : undefined;
  if (r.failure) problems.push(`page: ${r.failure}`);
  const manifest = r.failure ? null : await checkManifest(session.page);
  if (manifest) problems.push(manifest);
  const scroll = asked && !r.failure ? await scrolled(asked) : undefined;
  // A page that is gone cannot say: its failure is told above.
  const gone = r.failure !== undefined && r.crossOriginIsolated === undefined;
  if (values.isolated && r.crossOriginIsolated !== true && !gone)
    problems.push("the page is not cross-origin isolated");
  for (const e of r.pageErrors) problems.push(`page error: ${e}`);
  for (const line of withoutCovered(r.console, notFound.filter(covered).length))
    if (/^(error|\[error\])/i.test(line)) problems.push(`console: ${line}`);
  return {
    ...r,
    ...(memory ? { memory } : {}),
    ...(scroll ? { scroll } : {}),
    ...(cpu ? { cpu } : {}),
  };
}

function cpuFolder(parent: string): string {
  const dir = join(parent, "cpu");
  mkdirSync(dir, { recursive: true });
  return dir;
}

// The cookie "name=value" for the page's origin.
async function addCookie(cookie: string) {
  const at = cookie.indexOf("=");
  if (at < 1) throw new Error(`--cookie NAME=VALUE, not ${cookie}`);
  const [name, value] = [cookie.slice(0, at), cookie.slice(at + 1)];
  await session.page.context().addCookies([{ name, value, url: new URL(url as string).origin }]);
}

// The landing page's list scrolled to its end (list-scroll.ts), its picture then.
async function scrolled(asked: Set<string>) {
  const scroll = await scrollThroughList(session.page, asked);
  const problem = scrollProblem(scroll);
  if (problem) problems.push(`list: ${problem}`);
  if (out) await takePicture(session.page, join(out, "scrolled.png"));
  console.log(
    `list: ${scroll.cardsBefore} cards, then ${scroll.cardsAfter} after scrolling; pages fetched ${scroll.pagesBefore}, then ${scroll.pagesAfter} of ${scroll.pagesInView} in the view`,
  );
  const order = await chooseOrder(session.page, LANDING_ORDER);
  const wrong = orderProblem(order, LANDING_ORDER);
  if (wrong) problems.push(`order: ${wrong}`);
  console.log(`order: ${order.label}, ${order.cards} cards`);
  return { ...scroll, order };
}

// The beacon's problems, those that stay once the page was left (it may report only then).
async function beaconAfterLeaving() {
  if ((await beaconReported()).length === 0) return [];
  await session.page.goto("about:blank");
  return beaconReported();
}

// The beacon's problems as soon as there are none, or after REPORT_WAIT_MS.
async function beaconReported() {
  const deadline = Date.now() + REPORT_WAIT_MS;
  while (beaconProblems(seen).length > 0 && Date.now() < deadline)
    await session.page.waitForTimeout(100);
  return beaconProblems(seen);
}

// "SIZE" or "SIZE:RANK": that many units of the RANK-th commonest kind (default 0).
function caseOf(text: string) {
  if (text === "box") return { size: BOX_SIZE, rank: 0 };
  const [size, rank] = text.split(":").map(Number);
  return { size: size as number, rank: rank ?? 0 };
}

function phaseText(p: Phase): string {
  const assets = p.assets.length ? `, engine reads ${p.assets.join("; ")}` : "";
  const reads = `, page reads ${p.pageReads.files} (${(p.pageReads.bytes / 1e6).toFixed(1)} MB)`;
  return `${p.name} ${p.simPerSecond}/s (slowest ${p.slowestSecond}, stall ${p.longestStallMs} ms${reads}${assets})`;
}

function caseText({ kind, box, tries = 1 }: SelectionRun): string {
  const units = box ? `box around ${box.expected}, ${box.missed.length} missed` : `kind ${kind}`;
  return tries > 1 ? `${units}, measured ${tries} times` : units;
}

// The engine viewer playing, groups of units selected (selection.ts): the simulation must not slow down.
async function selected(sizes: string) {
  const plan = {
    cases: sizes.split(",").map(caseOf),
    phaseSeconds: SELECTION_PHASE_S,
    startFrame: Number(values["selection-from"]),
  };
  const runs = await measureSelections(session.page, url as string, plan);
  problems.push(...selectionProblems(runs));
  for (const run of runs)
    console.log(
      `selection of ${run.selected} (${caseText(run)}): ${run.phases.map(phaseText).join(", ")}`,
    );
  return runs;
}

// The page opened as a visitor does, tapped once: does it make sound? The report keeps the
// page's whole console (the first CONSOLE_LINES lines), for a check that fails only elsewhere.
async function listened(seconds: string) {
  const errors: string[] = [];
  const lines: string[] = [];
  session.page.on("pageerror", (e) => errors.push(e.message));
  session.page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
    if (lines.length < CONSOLE_LINES) lines.push(`${m.type()}: ${m.text()}`);
  });
  const l = await listen(session.page, url as string, Number(seconds));
  if (out) await takePicture(session.page, join(out, "page.png"));
  const problem = listenProblem(l);
  if (problem) problems.push(problem);
  for (const e of errors) problems.push(`page: ${e}`);
  return { ...l, console: lines };
}
const beacon = values.beacon ? { beacon: beaconRequests(seen) } : {};
if (out)
  writeFileSync(
    join(out, "report.json"),
    JSON.stringify({ problems, report, requests: summarizeRequests(seen), ...beacon }, null, 1),
  );
for (const p of problems) console.error(p);
console.log(
  problems.length === 0 ? `ok: ${url}` : `FAILED: ${problems.length} problem(s) loading ${url}`,
);
process.exit(problems.length === 0 ? 0 : 1);
