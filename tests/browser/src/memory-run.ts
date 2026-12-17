// A page's memory over time in Safari (WebDriver, safari.ts) or Chrome on the host (DevTools):
// opens the address (the skirmish with memory=1, so that the page samples itself: pageMemory()),
// then every few seconds reads the page's latest sample, its visibility and its frame times, until
// the time is up or the page is gone (Safari's memory kill ends the WebDriver session or reloads
// the page). Writes samples.json, samples.csv and two charts (memory.svg: MiB; counts.svg: what
// the census counts alive) to --out; with --mac-log the Mac's own figure for the browser's web
// process (scripts/mac-memory-log.sh) joins each sample. docs/safari.md.
//
// Usage: node src/memory-run.ts --browser safari|chrome --url URL --out DIR
//          [--minutes N] [--every S] [--mac-log FILE]
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { connectHost } from "./browser.ts";
import { hostBrowserLockPath, hostCdpUrl } from "./config.ts";
import { acquireHostLock } from "./lock.ts";
import { chartSvg, type Series } from "./memory-chart.ts";
import { safariUrl, withSafari } from "./safari.ts";

interface Driver {
  evaluate<T>(expression: string): Promise<T>;
  screenshot(path: string): Promise<void>;
}

export interface Sample {
  t: number; // seconds since the page was opened
  epoch: number; // seconds since 1970, to join the Mac's log
  visible: boolean;
  fresh: boolean; // the probe found no recorder of its own: the page was loaded (again)
  href: string;
  text: string; // the page's text until the game draws (its loading stage)
  logLines: number | null; // the engine's log lines the page holds
  rafP50: number | null;
  rafP95: number | null;
  memory: Record<string, unknown> | null; // the page's latest sample (memory-watch.mjs)
  macMb?: number | null;
}

// Installs a frame-time recorder once and reads the page's state; an expression for evaluate().
const PROBE = `(() => {
  const fresh = !globalThis.__memoryRun;
  if (fresh) {
    const times = [];
    let last = performance.now();
    const frame = (now) => { times.push(now - last); last = now; requestAnimationFrame(frame); };
    requestAnimationFrame(frame);
    globalThis.__memoryRun = times;
  }
  const times = globalThis.__memoryRun.splice(0).sort((a, b) => a - b);
  const at = (q) => (times.length ? +times[Math.min(times.length - 1, Math.floor(times.length * q))].toFixed(1) : null);
  return {
    visible: document.visibilityState === "visible",
    fresh,
    href: location.href,
    rafP50: at(0.5),
    rafP95: at(0.95),
    memory: globalThis.pageMemory?.()?.latest ?? null,
    logLines: globalThis.ui?.log?.length ?? null,
    text: globalThis.ui ? "" : document.body.innerText.slice(0, 160).replace(/\\s+/g, " "),
  };
})()`;

// Megabytes of a size as macOS's top prints it ("24G", "3456M", "512K", "300B", "12M+").
export function topMb(text: string): number | null {
  const m = /^([\d.]+)([BKMG])/.exec(text.trim());
  if (!m) return null;
  const scale = { B: 1 / 2 ** 20, K: 1 / 1024, M: 1, G: 1024 }[m[2] as "B" | "K" | "M" | "G"];
  return Math.round(Number(m[1]) * scale);
}

// The Mac log's largest web content process at each logged second: [epoch, MB] sorted.
export function webContentSeries(csv: string): [number, number][] {
  const best = new Map<number, number>();
  for (const line of csv.split("\n").slice(1)) {
    const [epoch, , command, mem] = line.split(",");
    // top cuts names to 16 characters: "com.apple.WebKit" (web content, GPU, network), "Google Chrome He"
    if (!command?.startsWith("com.apple.WebKit") && !command?.startsWith("Google Chrome He"))
      continue;
    const mb = topMb(mem ?? "");
    if (mb !== null) best.set(Number(epoch), Math.max(best.get(Number(epoch)) ?? 0, mb));
  }
  return [...best.entries()].sort((a, b) => a[0] - b[0]);
}

// The value of the latest point at or before `epoch` (within 30 s), else null.
export function valueAt(series: [number, number][], epoch: number): number | null {
  let value: number | null = null;
  for (const [at, mb] of series) if (at <= epoch && epoch - at <= 30) value = mb;
  return value;
}

const field = (s: Sample, name: string) => {
  const v = s.memory?.[name];
  return typeof v === "number" ? v : null;
};

// A census count alive (made minus let go) in the page's or the worker's census.
const alive = (s: Sample, scope: "page" | "worker", what: string) => {
  const c = s.memory?.[scope] as Record<string, number> | null | undefined;
  return c && what in c ? c[what] - (c[`${what}Gone`] ?? 0) : null;
};

function points(samples: Sample[], value: (s: Sample) => number | null): [number, number][] {
  return samples.flatMap((s) => {
    const v = value(s);
    return v === null ? [] : [[s.t, v] as [number, number]];
  });
}

function memorySeries(samples: Sample[]): Series[] {
  return [
    { name: "wasm", points: points(samples, (s) => field(s, "wasmMb")) },
    { name: "GPU (renderer)", points: points(samples, (s) => field(s, "gpuMb")) },
    { name: "JS heap", points: points(samples, (s) => field(s, "jsHeapMb")) },
    { name: "browser measure", points: points(samples, (s) => field(s, "uaMb")) },
    { name: "Mac: web process", points: points(samples, (s) => s.macMb ?? null) },
  ];
}

function countSeries(samples: Sample[]): Series[] {
  return [
    { name: "workers (sim)", points: points(samples, (s) => alive(s, "worker", "workers")) },
    { name: "offscreen canvases", points: points(samples, (s) => field2(s, "offscreenCanvases")) },
    { name: "GL textures", points: points(samples, (s) => alive(s, "page", "glTextures")) },
    { name: "bitmaps", points: points(samples, (s) => alive(s, "page", "bitmaps")) },
    { name: "units", points: points(samples, (s) => field(s, "units")) },
  ];
}

// A count made (never let go of) in the page's census.
const field2 = (s: Sample, what: string) =>
  (s.memory?.page as Record<string, number> | null | undefined)?.[what] ?? null;

const CSV_COLUMNS = [
  "t",
  "visible",
  "rafP50",
  "rafP95",
  "frame",
  "units",
  "wasmMb",
  "gpuMb",
  "jsHeapMb",
  "uaMb",
  "macMb",
];

export function samplesCsv(samples: Sample[]): string {
  const value = (s: Sample, c: string) => {
    if (c in s) return (s as unknown as Record<string, unknown>)[c];
    return s.memory?.[c];
  };
  const rows = samples.map((s) => CSV_COLUMNS.map((c) => value(s, c) ?? "").join(","));
  return `${[CSV_COLUMNS.join(","), ...rows].join("\n")}\n`;
}

// Why the run stopped: the time was up, or the page was lost (a reload is counted, not an end:
// Safari's memory kill reloads the page, and the samples after it show the new start).
type End = "time" | "lost";

async function sampleLoop(driver: Driver, minutes: number, every: number, out: string) {
  const samples: Sample[] = [];
  const started = Date.now();
  let end: End = "time";
  let shot = false;
  let reloads = 0;
  while (Date.now() - started < minutes * 60_000) {
    await new Promise((r) => setTimeout(r, every * 1000));
    let probe: Omit<Sample, "t" | "epoch">;
    try {
      probe = await driver.evaluate(PROBE);
    } catch (error) {
      console.log(`page lost: ${String(error).slice(0, 200)}`);
      end = "lost";
      break;
    }
    if (samples.length > 0 && probe.fresh) {
      console.log(`the page was loaded again: ${probe.href}`);
      reloads++;
    }
    const sample = {
      t: Math.round((Date.now() - started) / 1000),
      epoch: Math.round(Date.now() / 1000),
      ...probe,
    };
    samples.push(sample);
    console.log(
      JSON.stringify({
        t: sample.t,
        visible: sample.visible,
        raf: sample.rafP95,
        ...summary(sample),
      }),
    );
    if (!shot && (field(sample, "units") ?? 0) > 0) {
      shot = true;
      await driver.screenshot(join(out, "playing.png")).catch(() => {});
    }
  }
  return { samples, end, reloads, seconds: Math.round((Date.now() - started) / 1000) };
}

const summary = (s: Sample) => ({
  frame: field(s, "frame"),
  units: field(s, "units"),
  wasmMb: field(s, "wasmMb"),
  gpuMb: field(s, "gpuMb"),
  uaMb: field(s, "uaMb"),
  workers: alive(s, "worker", "workers"),
  canvases: field2(s, "offscreenCanvases"),
  glTextures: alive(s, "page", "glTextures"),
  gpuWriteMb: Math.round((field2(s, "gpuWriteBytes") ?? 0) / 2 ** 20),
  submits: field2(s, "gpuSubmits"),
  waitAsyncs: (s.memory?.worker as Record<string, number> | null | undefined)?.waitAsyncs ?? null,
  posted: (s.memory?.worker as Record<string, number> | null | undefined)?.messagesPosted ?? null,
  logLines: s.logLines,
  uaParts: s.memory?.uaParts ?? null,
});

function writeResults(
  out: string,
  run: Awaited<ReturnType<typeof sampleLoop>>,
  info: object,
  macLog?: string,
) {
  if (macLog) {
    const series = webContentSeries(readFileSync(macLog, "utf8"));
    for (const s of run.samples) s.macMb = valueAt(series, s.epoch);
  }
  writeFileSync(
    join(out, "samples.json"),
    `${JSON.stringify({ ...info, end: run.end, reloads: run.reloads, seconds: run.seconds, samples: run.samples }, null, 1)}\n`,
  );
  writeFileSync(join(out, "samples.csv"), samplesCsv(run.samples));
  writeFileSync(
    join(out, "memory.svg"),
    chartSvg("Memory over time", "MiB", memorySeries(run.samples)),
  );
  writeFileSync(join(out, "counts.svg"), chartSvg("Alive over time", "", countSeries(run.samples)));
  console.log(`end: ${run.end} after ${run.seconds} s, ${run.reloads} reloads; results in ${out}`);
}

async function runSafari(url: string, minutes: number, every: number, out: string) {
  return withSafari(safariUrl(), async (session) => {
    await session.go(url);
    await session.requireVisible();
    return sampleLoop(session, minutes, every, out);
  });
}

async function runChrome(url: string, minutes: number, every: number, out: string) {
  const lock = await acquireHostLock(hostBrowserLockPath());
  const session = await connectHost(hostCdpUrl());
  try {
    await session.page.goto(url);
    const driver: Driver = {
      evaluate: (expression) => session.page.evaluate(expression),
      screenshot: async (path) => void (await session.page.screenshot({ path })),
    };
    return await sampleLoop(driver, minutes, every, out);
  } finally {
    await session.close();
    lock.release();
  }
}

async function main() {
  const { values } = parseArgs({
    options: {
      browser: { type: "string" },
      url: { type: "string" },
      out: { type: "string" },
      minutes: { type: "string", default: "10" },
      every: { type: "string", default: "5" },
      "mac-log": { type: "string" },
    },
  });
  const { browser, url, out } = values;
  if (!url || !out || (browser !== "safari" && browser !== "chrome"))
    throw new Error(
      "usage: memory-run.ts --browser safari|chrome --url URL --out DIR [--minutes N] [--every S] [--mac-log FILE]",
    );
  mkdirSync(out, { recursive: true });
  const minutes = Number(values.minutes);
  const every = Number(values.every);
  const run =
    browser === "safari"
      ? await runSafari(url, minutes, every, out)
      : await runChrome(url, minutes, every, out);
  writeResults(out, run, { browser, url, started: new Date().toISOString() }, values["mac-log"]);
}

if (import.meta.main) await main();
