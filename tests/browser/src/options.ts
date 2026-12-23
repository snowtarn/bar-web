// Command-line options of the browser test helper.
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { sha256Hex } from "../../../tools/replay/src/common/hash.ts";
import type { AllocMode } from "./alloc-recorder.ts";
import { ENGINES, type Engine } from "./browser.ts";
import { DEFAULT_HOST_PORT, HOST_CDP_ENV, hostCdpUrl } from "./config.ts";
import { type BrowserTest, selectTests } from "./suite.ts";

export const USAGE = `usage: browser-test [options] [test...]
       browser-test [options] --dir <dir> --page <path>

Runs the named tests (default: all) in Chrome on the host, or with --headless in
headless Chromium on this machine. --dir/--page runs one ad-hoc page instead.

  --headless          run in headless Chromium on this machine instead of host Chrome
  --cdp <url>         host Chrome's DevTools address (default: $${HOST_CDP_ENV})
  --browser <name>    with --headless: chromium (default), firefox or webkit (Playwright's
                      own WebKit build for Linux, which is not Safari)
  --chromium <path>   Chromium executable for --headless (default: Playwright's)
  --port <n>          port to serve pages on (default ${DEFAULT_HOST_PORT} for the host,
                      a free one for --headless)
  --out <dir>         where reports and screenshots go (default: a dated dir under runs/)
  --screenshot        take a screenshot for every test
  --timeout <s>       timeout for an ad-hoc page (default 60)
  --profile <dir>     with --headless: keep the browser profile (and its OPFS) in <dir>
                      between runs; give a fixed --port too, since OPFS is per origin
  --drop-folder <dir> with --headless (Chromium): drop this folder onto the replay page when it
                      waits for the player's BAR folder (source=folder)
  --choose-folder <d> with --headless: choose this folder in the replay page's folder file input
                      (source=folder; works in every browser, unlike the picker)
  --no-isolation      serve pages without the cross-origin isolation headers
  --debug             debug mode: pages send their errors and stalls to the server,
                      which writes <dir>/debug-logs/<date>-<session>.jsonl
  --heap              report the page's and its workers' JavaScript memory when it reports
  --heap-owners       with --heap: also a heap snapshot of each, summarised by owning class
  --alloc <mode>      what the page and its workers allocate in each phase the page marks
                      (window.allocMark): sampling (V8's sampling heap profile, collected
                      objects included), buffers (ArrayBuffers and typed arrays made) or
                      timeline (only the memory held, every 0.5 s: nothing is profiled) or
                      cpu (the timeline, and the CPU time of the page's main thread, its
                      renderer process and the other processes in each phase)
  --cpu-throttle <n>  slow the page's CPU down n times (Chromium's CPU throttling; reset after)
  --cold              first visit in a kept host profile: clear the page's origin's site data and
                      the HTTP cache before the page loads (cold-start.ts)
  --net-mbit <n>      limit the page's network to n Mbit/s down and up (Chromium's network
                      emulation over DevTools; reset after)
  --net-latency <ms>  with --net-mbit: the emulated round trip added to each request (default 0:
                      the test server speaks HTTP/1.1, whose six connections per host would
                      make a latency count once per six files, which HTTP/2 does not)
  --request-log <f>   write one JSON line per answer the page server sends (path, status, bytes,
                      milliseconds from the run's start) to <f>
  --storage           serve as a storage or CDN would (storage-like.ts): Brotli for text and
                      wasm, files kept by the browser (the HTTP and code caches work)
  --gesture           click the page once it has loaded (a user gesture: the page may start
                      audio)
  --pass-through <p>  development only: fetch files missing under URL path <p> (a
                      content directory in BAR's layout) from BAR's servers into it
  --upstream <url>    stand in for the data host at <url> (upstream.ts): a path the page's
                      folder lacks is asked of <url>, and kept in --upstream-cache if the
                      data host keeps it for good (a page then reads a data host's content
                      through its own origin, without the host's CORS)
  --upstream-cache <d>  with --upstream: the folder the kept files go to

Exit codes: 0 passed, 1 failed, 2 usage, 3 pending (host Chrome not running).`;

export interface Options {
  mode: "host" | "headless";
  /** The host Chrome's DevTools address; none with --headless. */
  cdpUrl?: string;
  chromium?: string;
  browser: Engine;
  port: number;
  out?: string;
  profile?: string;
  passThrough?: string;
  /** The data host stood in for, and the folder its kept files go to. */
  upstream?: { url: string; cache: string };
  isolation: boolean;
  debug: boolean;
  heap: boolean;
  heapOwners: boolean;
  alloc?: AllocMode;
  cpuThrottle?: number;
  cold: boolean;
  netMbit?: number;
  netLatencyMs?: number;
  requestLog?: string;
  storage: boolean;
  gesture: boolean;
  dropFolder?: string;
  chooseFolder?: string;
  tests: BrowserTest[];
}

export function parseOptions(argv: string[], env = process.env): Options {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      headless: { type: "boolean", default: false },
      cdp: { type: "string" },
      chromium: { type: "string" },
      browser: { type: "string", default: "chromium" },
      port: { type: "string" },
      out: { type: "string" },
      screenshot: { type: "boolean", default: false },
      dir: { type: "string" },
      page: { type: "string" },
      timeout: { type: "string", default: "60" },
      profile: { type: "string" },
      "pass-through": { type: "string" },
      upstream: { type: "string" },
      "upstream-cache": { type: "string" },
      "no-isolation": { type: "boolean", default: false },
      debug: { type: "boolean", default: false },
      heap: { type: "boolean", default: false },
      "heap-owners": { type: "boolean", default: false },
      alloc: { type: "string" },
      "cpu-throttle": { type: "string" },
      cold: { type: "boolean", default: false },
      "net-mbit": { type: "string" },
      "net-latency": { type: "string" },
      "request-log": { type: "string" },
      storage: { type: "boolean", default: false },
      gesture: { type: "boolean", default: false },
      "drop-folder": { type: "string" },
      "choose-folder": { type: "string" },
    },
  });
  const headless = values.headless;
  if (values.profile && !headless) throw new Error("--profile goes with --headless");
  const browser = toEngine(values.browser);
  if (browser !== "chromium" && !headless) throw new Error("--browser goes with --headless");
  if (values["drop-folder"] && (!headless || browser !== "chromium"))
    throw new Error("--drop-folder needs --headless with chromium");
  if (values.cold && headless)
    throw new Error("--cold is for the host's kept profile, not --headless");
  if (values["choose-folder"] && !headless) throw new Error("--choose-folder needs --headless");
  if (Boolean(values.upstream) !== Boolean(values["upstream-cache"]))
    throw new Error("--upstream and --upstream-cache go together");
  const tests = values.dir || values.page ? [adHocTest(values)] : selectTests(positionals);
  return {
    mode: headless ? "headless" : "host",
    cdpUrl: headless ? undefined : hostCdpUrl(values.cdp, env),
    chromium: values.chromium,
    browser,
    port: values.port ? toInteger(values.port, "--port") : headless ? 0 : DEFAULT_HOST_PORT,
    out: values.out,
    profile: values.profile && resolve(values.profile),
    passThrough: values["pass-through"],
    ...(values.upstream && values["upstream-cache"]
      ? { upstream: { url: values.upstream, cache: resolve(values["upstream-cache"]) } }
      : {}),
    isolation: !values["no-isolation"],
    debug: values.debug,
    heap: values.heap || values["heap-owners"],
    heapOwners: values["heap-owners"],
    alloc: toAllocMode(values.alloc),
    cpuThrottle: values["cpu-throttle"]
      ? toInteger(values["cpu-throttle"], "--cpu-throttle")
      : undefined,
    cold: values.cold,
    netMbit: values["net-mbit"] ? toInteger(values["net-mbit"], "--net-mbit") : undefined,
    netLatencyMs: values["net-latency"]
      ? toInteger(values["net-latency"], "--net-latency")
      : undefined,
    requestLog: values["request-log"] && resolve(values["request-log"]),
    storage: values.storage,
    gesture: values.gesture,
    dropFolder: values["drop-folder"] && resolve(values["drop-folder"]),
    chooseFolder: values["choose-folder"] && resolve(values["choose-folder"]),
    tests: values.screenshot ? tests.map((t) => ({ ...t, screenshot: true })) : tests,
  };
}

const MAX_NAME = 160; // report files are named after the test: keep them under the file system's 255 bytes

// The page's path as a file name: other characters become _, a long one is cut
// and told apart by a hash of the whole path.
export function adHocName(page: string): string {
  const name = page.replace(/[^A-Za-z0-9._-]+/g, "_");
  if (name.length <= MAX_NAME) return name;
  const hash = sha256Hex(page).slice(0, 12);
  return `${name.slice(0, MAX_NAME - 13)}_${hash}`;
}

function adHocTest(values: { dir?: string; page?: string; timeout: string }): BrowserTest {
  if (!values.dir || !values.page) throw new Error("--dir and --page go together");
  return {
    name: adHocName(values.page),
    dir: resolve(values.dir),
    path: values.page,
    timeoutMs: toInteger(values.timeout, "--timeout") * 1000,
    screenshot: false,
  };
}

function toEngine(text: string): Engine {
  const engine = ENGINES.find((e) => e === text);
  if (!engine) throw new Error(`--browser must be one of ${ENGINES.join(", ")}`);
  return engine;
}

function toAllocMode(text: string | undefined): AllocMode | undefined {
  if (text === undefined) return undefined;
  if (text !== "sampling" && text !== "buffers" && text !== "timeline" && text !== "cpu")
    throw new Error("--alloc must be sampling, buffers, timeline or cpu");
  return text;
}

function toInteger(text: string, flag: string): number {
  const value = Number(text);
  if (!Number.isInteger(value) || value < 0) throw new Error(`${flag} needs a whole number`);
  return value;
}
