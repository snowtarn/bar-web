// Cold visits for the first-picture budget: a server of its own for
// each visit (a link of the given speed, a log of every answer), the browser's
// cache emptied first (the host Chrome keeps its own between runs), the watch page
// opened by its address or by a click on the landing page after its fetching ahead.
import { cdpOf } from "../phone/touch.ts";
import type { Session } from "../src/browser.ts";
import { waitForResult } from "../src/run-page.ts";
import { redirectsOf, startServer } from "../src/static-server.ts";
import { type Served, Throttle } from "../src/storage-like.ts";
import { inFlight, type Tally, tally } from "./budget.ts";
import { LANDING_PAGE, watchAddress } from "./site.ts";

const LATENCY_MS = 40;
const PICTURE_TIMEOUT_MS = 180_000;

export interface Visit {
  recording: string;
  speed: string;
  via: string;
  firstPictureMs: number; // from navigation start, or from the click
  completeMs: number | null;
  toPicture: Tally; // what was sent from the start (or the click) to the first picture
  toComplete: Tally | null;
  ahead?: Tally; // via the landing page: what it fetched before the click
  aheadMs?: number; // and how long from opening it until that was done
  inFlightAtPicture: string[];
  steps: { atMs: number; text: string }[]; // the watch page's status as it changed
  log: Served[];
}

interface VisitPlan {
  site: string;
  path: string; // the recording in the site
  id: string; // its replay id
  speed: string; // "fast" or Mbit/s
  via: "direct" | "landing";
  port: number; // 0: any
  open: () => Promise<Session>;
  choosingMs: number; // via the landing page: time on it before the click (0: until fetched ahead)
}

// Records the watch page's status line every time it changes (in the page, from its start).
function recordSteps(): void {
  const seen: { at: number; text: string }[] = [];
  (globalThis as { statusSteps?: unknown }).statusSteps = seen;
  setInterval(() => {
    const text = document.getElementById("status")?.textContent ?? "";
    if (text !== (seen.at(-1)?.text ?? ""))
      seen.push({ at: performance.timeOrigin + performance.now(), text });
  }, 50);
}

const stepsSince = async (session: Session, from: number) =>
  (
    (await session.page.evaluate(() => (globalThis as { statusSteps?: unknown }).statusSteps)) as {
      at: number;
      text: string;
    }[]
  ).map((s) => ({ atMs: Math.round(s.at - from), text: s.text }));

const throttleOf = (speed: string) =>
  speed === "fast" ? undefined : new Throttle((Number(speed) * 1e6) / 8, LATENCY_MS);

// Epoch ms of the watch page's first picture, once it is drawn.
async function firstPicture(session: Session): Promise<number> {
  const handle = await session.page.waitForFunction(
    () => {
      const g = globalThis as { result?: { error?: string } };
      if (g.result?.error) return { error: g.result.error };
      const mark = performance.getEntriesByName("first-picture")[0];
      return mark ? { at: performance.timeOrigin + mark.startTime } : null;
    },
    null,
    { timeout: PICTURE_TIMEOUT_MS, polling: 16 },
  );
  const found = (await handle.jsonValue()) as { at?: number; error?: string };
  if (found.error) throw new Error(found.error);
  return found.at as number;
}

// Epoch ms when every model of the units in view is loaded.
function complete(session: Session): Promise<number | null> {
  return session.page
    .evaluate(async () => {
      const g = globalThis as { ui?: { viewer?: { modelsSettled(): Promise<void> } } };
      await g.ui?.viewer?.modelsSettled();
      return performance.timeOrigin + performance.now();
    })
    .catch(() => null);
}

// Opens the landing page, points at the recording's card, waits `choosingMs`
// (or, if 0, until its fetching ahead has ended), then clicks it. Returns the epoch ms of the opening and the click.
async function clickOnLanding(session: Session, base: string, plan: VisitPlan) {
  const opened = Date.now();
  await session.page.goto(`${base}/${LANDING_PAGE}`);
  await waitForResult(session.page);
  await session.page.hover(`.card[data-id="${plan.id}"] .play`);
  if (plan.choosingMs > 0) await new Promise((r) => setTimeout(r, plan.choosingMs));
  else
    await session.page.evaluate(() =>
      (globalThis as unknown as { landing: { ready(): Promise<void> } }).landing.ready(),
    );
  const clicked = Date.now();
  await session.page.click(`.card[data-id="${plan.id}"] .play`);
  return { opened, clicked };
}

// The browser's HTTP cache emptied: every visit starts cold.
async function emptyCache(session: Session): Promise<void> {
  await (await cdpOf(session.page)).send("Network.clearBrowserCache");
}

export async function visit(plan: VisitPlan): Promise<Visit> {
  const log: Served[] = [];
  const server = await startServer(plan.site, plan.port, undefined, {
    isolation: false,
    storage: true,
    siteRedirects: redirectsOf(plan.site),
    throttle: throttleOf(plan.speed),
    log: (s) => log.push(s),
  });
  const session = await plan.open();
  await session.page.addInitScript(recordSteps);
  await emptyCache(session);
  const base = `http://localhost:${server.port}`;
  try {
    // the page's clock less the server's (the host Chrome runs on another machine)
    const skew = await session.page.evaluate(() => Date.now()).then((t) => t - Date.now());
    const started = Date.now();
    let from: number;
    let aheadMs: number | undefined;
    if (plan.via === "landing") {
      const { opened, clicked } = await clickOnLanding(session, base, plan);
      from = clicked;
      aheadMs = clicked - opened;
    } else {
      await session.page.goto(`${base}/${watchAddress(plan.id)}`);
      from = (await session.page.evaluate(() => performance.timeOrigin)) - skew;
    }
    const picture = (await firstPicture(session)) - skew;
    const steps = await stepsSince(session, from + skew);
    const done = await complete(session).then((t) => (t === null ? null : t - skew));
    const after = log.filter((s) => s.start >= from);
    return {
      recording: plan.path,
      speed: plan.speed,
      via: plan.via,
      firstPictureMs: Math.round(picture - from),
      completeMs: done === null ? null : Math.round(done - from),
      toPicture: tally(after, picture),
      toComplete: done === null ? null : tally(after, done),
      ...(plan.via === "landing"
        ? { ahead: tally(log.filter((s) => s.start < from)), aheadMs }
        : {}),
      inFlightAtPicture: inFlight(log, picture).map((s) => s.path),
      steps,
      log: log.map((s) => ({ ...s, start: s.start - started, end: s.end - started })),
    };
  } finally {
    await session.close();
    await server.close();
  }
}
