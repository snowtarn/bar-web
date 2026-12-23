// Loads one page and collects what it reports: the `window.result` object it sets when
// done, its console output, uncaught errors and optionally a screenshot.
import { basename, dirname } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type { CDPSession, ConsoleMessage, Page } from "playwright-core";
import {
  type AllocMode,
  AllocRecorder,
  type MemoryPoint,
  type PhaseAlloc,
} from "./alloc-recorder.ts";
import { coldStart } from "./cold-start.ts";
import { heapUsage, type TargetHeap } from "./heap-usage.ts";
import { PageWatch, takePicture } from "./page-watch.ts";

interface PageRun {
  url: string;
  timeoutMs: number; // the most it may take; it is given up sooner when nothing moves
  stillMs?: number; // how long nothing may move (page-watch.ts)
  servers?: string[]; // the addresses it needs: a local one that dies ends the run
  screenshotPath?: string;
  // Where a failed run leaves the page's picture, state and console: this path + .png and .json.
  failedPath?: string;
  // A folder on disk to drop onto the page once it waits for one (Chromium only).
  dropFolder?: string;
  // A folder on disk to choose with the page's folder file input (any browser).
  chooseFolder?: string;
  // The page's and its workers' JavaScript memory when it reported (Chromium).
  heap?: boolean;
  // With heap: a heap snapshot of each, by owner (heap-owners.ts).
  heapOwners?: boolean;
  // What the page and its workers allocate in each phase the page marks (alloc-recorder.ts).
  alloc?: AllocMode;
  // Chromium's CPU throttling rate while the page runs (reset to 1 after).
  cpuThrottle?: number;
  // A first visit: the origin's site data and the HTTP cache cleared before loading.
  cold?: boolean;
  // Chromium's network emulation while the page runs: this many Mbit/s down and up (reset after).
  netMbit?: number;
  // With netMbit: the round trip added to each request, in milliseconds (default 0).
  netLatencyMs?: number;
  // A click on the page once it loaded: a user gesture, so that it may start audio.
  gesture?: boolean;
}

export interface PageReport {
  url: string;
  result: unknown;
  crossOriginIsolated: boolean | undefined;
  console: string[];
  pageErrors: string[];
  durationMs: number;
  longestStillMs: number; // the longest time in which nothing moved
  heap?: TargetHeap[] | null;
  alloc?: PhaseAlloc[];
  timeline?: MemoryPoint[];
  failure?: string;
}

export async function runPage(page: Page, run: PageRun): Promise<PageReport> {
  const started = Date.now();
  const log = collectLog(page);
  const watch = new PageWatch(page, { stillMs: run.stillMs, servers: run.servers });
  let result: unknown;
  let failure: string | undefined;
  let heap: TargetHeap[] | null | undefined;
  let throttle: CDPSession | null = null;
  let network: CDPSession | null = null;
  const recorder = run.alloc ? new AllocRecorder(page, run.url, run.alloc) : undefined;
  try {
    await recorder?.expose();
    if (run.cpuThrottle) throttle = await throttleCpu(page, run.cpuThrottle);
    if (run.cold) await coldStart(page, new URL(run.url).origin);
    if (run.netMbit) network = await limitNetwork(page, run.netMbit, run.netLatencyMs ?? 0);
    await watch.run(openPage(page, run), run.timeoutMs);
    result = await watch.run(Promise.race([waitForResult(page, 0), log.firstError]), run.timeoutMs);
    if (run.heap) heap = await heapUsage(page, run.url, run.heapOwners);
    if (run.screenshotPath) await takePicture(page, run.screenshotPath);
  } catch (error) {
    failure = error instanceof Error ? error.message : String(error);
  } finally {
    failure ??= resultError(result);
    if (failure && run.failedPath)
      await watch.keep(dirname(run.failedPath), basename(run.failedPath), failure);
    watch.stop();
    log.stop();
    await recorder?.close();
    await unthrottle(throttle).catch(() => {});
    await freeNetwork(network).catch(() => {});
  }
  return {
    url: run.url,
    result,
    crossOriginIsolated: await readIsolation(page),
    console: log.console,
    pageErrors: log.pageErrors,
    durationMs: Date.now() - started,
    longestStillMs: Math.round(watch.longestStillMs),
    ...(heap !== undefined ? { heap } : {}),
    ...(recorder ? { alloc: recorder.phases, timeline: recorder.timeline } : {}),
    failure,
  };
}

// Opens the page and gives it what the run says it asks for.
async function openPage(page: Page, run: PageRun): Promise<void> {
  await gotoWhenReachable(page, run.url, run.timeoutMs);
  if (run.gesture) await page.mouse.click(1, 1);
  if (run.dropFolder) await dropFolderWhenAsked(page, run.dropFolder, run.timeoutMs);
  if (run.chooseFolder) await chooseFolderWhenAsked(page, run.chooseFolder, run.timeoutMs);
}

// Chromium's CPU throttling of the page, held by its own DevTools session
// for the run; the host's tab is reused, so unthrottle resets it.
async function throttleCpu(page: Page, rate: number): Promise<CDPSession> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate });
  return cdp;
}

const BYTES_PER_MBIT = 125_000;

// Chromium's network emulation of the page, held by its own DevTools session for the run.
async function limitNetwork(page: Page, mbit: number, latencyMs: number): Promise<CDPSession> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: latencyMs,
    downloadThroughput: mbit * BYTES_PER_MBIT,
    uploadThroughput: mbit * BYTES_PER_MBIT,
  });
  return cdp;
}

async function freeNetwork(cdp: CDPSession | null): Promise<void> {
  if (!cdp) return;
  await cdp.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
  });
  await cdp.detach();
}

async function unthrottle(cdp: CDPSession | null): Promise<void> {
  if (!cdp) return;
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  await cdp.detach();
}

// A virtual machine forwards a new port to the host only once its guest agent notices the
// listener, which takes a moment; until then host Chrome gets "connection refused".
const FORWARD_WAIT_MS = 15_000;
const RETRY_DELAY_MS = 500;

export async function gotoWhenReachable(page: Page, url: string, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + FORWARD_WAIT_MS;
  for (;;) {
    try {
      await page.goto(url, { timeout: timeoutMs });
      return;
    } catch (error) {
      if (!isConnectionRefused(error) || Date.now() > deadline) throw error;
      await page.waitForTimeout(RETRY_DELAY_MS);
    }
  }
}

const ANSWER_MS = 10_000;
const WAITING_FOR_FOLDER = "waiting for the BAR data folder";

async function waitUntilAsked(page: Page, timeoutMs: number) {
  await page.waitForFunction(
    (text) => document.getElementById("status")?.textContent?.startsWith(text),
    WAITING_FOR_FOLDER,
    { timeout: timeoutMs },
  );
}

// Waits until the page asks for the player's BAR folder, then chooses `folder` in its
// <input type=file webkitdirectory>, as a player's click in the browser's folder dialog would.
async function chooseFolderWhenAsked(page: Page, folder: string, timeoutMs: number) {
  await waitUntilAsked(page, timeoutMs);
  await page.setInputFiles("#pick-files", folder);
}

// Waits until the replay page asks for the player's BAR folder, then drops `folder` on it
// with the DevTools drag events: a real folder on disk, which the page receives as the
// same kind of directory handle the folder picker gives (the picker's own dialog cannot
// be driven: headless Chromium answers it with AbortError).
async function dropFolderWhenAsked(page: Page, folder: string, timeoutMs: number) {
  await waitUntilAsked(page, timeoutMs);
  const cdp = await page.context().newCDPSession(page);
  const data = { items: [], files: [folder], dragOperationsMask: 1 };
  for (const type of ["dragEnter", "dragOver", "drop"] as const) {
    await cdp.send("Input.dispatchDragEvent", { type, x: 20, y: 20, data });
  }
  await cdp.detach();
}

export function isConnectionRefused(error: unknown): boolean {
  return error instanceof Error && error.message.includes("net::ERR_CONNECTION_REFUSED");
}

// A page reports failure by setting `window.result = { error: "..." }`.
export function resultError(result: unknown): string | undefined {
  const error = (result as { error?: unknown } | undefined)?.error;
  return error === undefined ? undefined : `page reported error: ${String(error)}`;
}

// The page's report, `window.result`, once it has one (Playwright's default timeout without timeoutMs).
export async function waitForResult(page: Page, timeoutMs?: number): Promise<unknown> {
  const handle = await page.waitForFunction(() => (window as { result?: unknown }).result, null, {
    timeout: timeoutMs,
  });
  return handle.jsonValue();
}

// Undefined for a page that is gone or does not answer.
async function readIsolation(page: Page): Promise<boolean | undefined> {
  const answer = page.evaluate(() => crossOriginIsolated).catch(() => undefined);
  return Promise.race([answer, sleep(ANSWER_MS, undefined, { ref: false })]);
}

function collectLog(page: Page) {
  const console: string[] = [];
  const pageErrors: string[] = [];
  let rejectFirst: (error: Error) => void = () => {};
  const firstError = new Promise<never>((_, reject) => {
    rejectFirst = reject;
  });
  firstError.catch(() => {}); // handled through the race; avoid an unhandled rejection
  const onConsole = (m: ConsoleMessage) => console.push(`[${m.type()}] ${m.text()}`);
  const onError = (e: Error) => {
    pageErrors.push(e.message);
    rejectFirst(new Error(`page error: ${e.message}`));
  };
  page.on("console", onConsole);
  page.on("pageerror", onError);
  const stop = () => {
    page.off("console", onConsole);
    page.off("pageerror", onError);
  };
  return { console, pageErrors, firstError, stop };
}
