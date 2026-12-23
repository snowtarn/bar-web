// One playback run: a new headless Chromium (nothing cached), the
// link and the CPU slowed through the DevTools protocol (the page's network
// conditions also apply to its worker's requests; CPU throttling applies to the
// page's thread only: Chromium refuses it for a worker target, "Operation is only
// supported for pages, not workers"), the watch page with measure=playback, and
// its report with the worker's resource timing beside it.
import type { CDPSession } from "playwright-core";
import { replayOfPath, watchAddress } from "../landing/site.ts";
import type { Session } from "../src/browser.ts";
import { whilePageMoves } from "../src/page-watch.ts";
import type { Resource } from "./analyse.ts";

// Chrome DevTools' presets (its throttling presets: 90 % of the nominal rates).
const PROFILES = {
  none: null,
  fast4g: { latency: 165, down: 9, up: 1.5 },
  slow4g: { latency: 562.5, down: 1.6, up: 0.75 },
} as const;
export type Profile = keyof typeof PROFILES;

const bytesPerSecond = (mbit: number) => (mbit * 1e6 * 0.9) / 8;
const RESULT_TIMEOUT_MS = 600_000;

export async function throttle(cdp: CDPSession, profile: Profile, cpu: number): Promise<void> {
  const p = PROFILES[profile];
  await cdp.send("Network.enable");
  if (p)
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: p.latency,
      downloadThroughput: bytesPerSecond(p.down),
      uploadThroughput: bytesPerSecond(p.up),
    });
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpu });
}

interface RunPlan {
  base: string; // http://localhost:port
  path: string; // the recording in the site
  profile: Profile;
  cpu: number;
  speed: number;
  second: number; // where to start (t=)
  play: number; // seconds of play
  draw: boolean;
  warm: string[]; // URLs fetched without throttling first (assets kept from an earlier visit)
  extra: string; // more of the page's address
}

export function watchUrl(plan: RunPlan): string {
  const q = new URLSearchParams({
    measure: "playback",
    draw: plan.draw ? "1" : "0",
    speed: String(plan.speed),
    play: String(plan.play),
    t: String(plan.second),
  });
  return `${plan.base}/${watchAddress(replayOfPath(plan.path))}?${q}${plan.extra}`;
}

// Fetches `urls` into the browser's cache from a page of the site.
async function warmUp(session: Session, base: string, urls: string[]): Promise<void> {
  if (urls.length === 0) return;
  await session.page.goto(`${base}/site.json`);
  await session.page.evaluate(async (all) => {
    for (let i = 0; i < all.length; i += 8)
      await Promise.all(all.slice(i, i + 8).map((u) => fetch(u).then((r) => r.arrayBuffer())));
  }, urls);
}

// The worker's own resource timing (the decoder's requests), as ms since the epoch.
async function workerResources(session: Session): Promise<Resource[]> {
  const out: Resource[] = [];
  for (const worker of session.page.workers())
    out.push(
      ...(await worker.evaluate(() =>
        performance.getEntriesByType("resource").map((e) => {
          const r = e as PerformanceResourceTiming;
          return {
            name: r.name,
            start: Math.round(performance.timeOrigin + r.startTime),
            end: Math.round(performance.timeOrigin + r.responseEnd),
            transferSize: r.transferSize,
          };
        }),
      )),
    );
  return out;
}

interface RunReport {
  report: Record<string, unknown> & { error?: string };
  workerResources: Resource[];
}

export async function playbackRun(session: Session, plan: RunPlan): Promise<RunReport> {
  await warmUp(session, plan.base, plan.warm);
  const cdp = await session.page.context().newCDPSession(session.page);
  await throttle(cdp, plan.profile, plan.cpu);
  await session.page.goto(watchUrl(plan));
  const reported = session.page.waitForFunction(
    () => (globalThis as { result?: unknown }).result,
    null,
    { timeout: 0, polling: 500 },
  );
  const handle = await whilePageMoves(session.page, reported, RESULT_TIMEOUT_MS);
  const report = (await handle.jsonValue()) as RunReport["report"];
  return { report, workerResources: await workerResources(session) };
}
