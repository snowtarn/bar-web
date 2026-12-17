// One run of the helper: probe, lock, open a session, run each test, write reports.
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { connectHost, launchHeadless, type Session } from "./browser.ts";
import { probeCdp } from "./cdp-probe.ts";
import { barWebRoot, EXIT, hostBrowserLockPath, hostCdpUrl } from "./config.ts";
import { acquireHostLock } from "./lock.ts";
import type { Options } from "./options.ts";
import { createPassThrough } from "./pass-through.ts";
import { type PageReport, runPage } from "./run-page.ts";
import { resolveUnder, type ServeOptions, startServer } from "./static-server.ts";
import type { BrowserTest } from "./suite.ts";
import { Upstream } from "./upstream.ts";

const PENDING_MESSAGE = "pending: host Chrome not running";

export async function runSuite(options: Options): Promise<number> {
  if (options.mode === "host" && (await probeCdp(hostCdpUrl(options.cdpUrl))) === "refused") {
    console.log(PENDING_MESSAGE);
    return EXIT.pending;
  }
  const lock = options.mode === "host" ? await acquireHostLock(hostBrowserLockPath()) : undefined;
  try {
    return await runInSession(options);
  } finally {
    lock?.release();
  }
}

async function runInSession(options: Options): Promise<number> {
  const out = options.out ?? defaultOutDir(options.mode);
  mkdirSync(out, { recursive: true });
  const session = await openSession(options);
  let failed = 0;
  try {
    for (const test of options.tests) {
      const report = await runTest(session, test, options, out);
      writeReport(out, test, options, session, report);
      if (report.failure) failed++;
    }
  } finally {
    await session.close();
  }
  console.log(`${options.tests.length - failed}/${options.tests.length} passed; reports in ${out}`);
  return failed > 0 ? EXIT.fail : EXIT.pass;
}

function openSession(options: Options): Promise<Session> {
  return options.mode === "host"
    ? connectHost(hostCdpUrl(options.cdpUrl))
    : launchHeadless({
        engine: options.browser,
        executablePath: options.chromium,
        profile: options.profile,
      });
}

async function runTest(session: Session, test: BrowserTest, options: Options, out: string) {
  const passThrough = options.passThrough ? createPassThrough(options.passThrough) : undefined;
  const server = await startServer(test.dir, options.port, passThrough, {
    isolation: options.isolation,
    storage: options.storage,
    log: options.requestLog ? requestLogger(options.requestLog) : undefined,
    debug: options.debug ? {} : undefined,
    upstream: upstreamOf(options),
  });
  try {
    const report = await runPage(session.page, {
      url: `http://localhost:${server.port}/${test.path}`,
      timeoutMs: test.timeoutMs,
      screenshotPath: test.screenshot ? join(out, `${test.name}.png`) : undefined,
      dropFolder: options.dropFolder,
      chooseFolder: options.chooseFolder,
      heap: options.heap,
      heapOwners: options.heapOwners,
      alloc: options.alloc,
      cpuThrottle: options.cpuThrottle,
      cold: options.cold,
      netMbit: options.netMbit,
      netLatencyMs: options.netLatencyMs,
      gesture: options.gesture,
    });
    console.log(`${report.failure ? "FAIL" : "pass"} ${test.name}${failureSuffix(report)}`);
    if (passThrough) console.log(`pass-through: ${JSON.stringify(passThrough.stats())}`);
    return report;
  } finally {
    await server.close();
  }
}

// The data host the page server stands in for (--upstream), its kept files under the cache folder.
function upstreamOf(options: Options): Upstream | undefined {
  const given = options.upstream;
  return given && new Upstream(given.url, (pathname) => resolveUnder(given.cache, pathname));
}

// Appends one JSON line per answer, its times in milliseconds from the first.
function requestLogger(file: string): ServeOptions["log"] {
  const origin = Date.now();
  return (served) =>
    appendFileSync(
      file,
      `${JSON.stringify({ ...served, start: served.start - origin, end: served.end - origin })}\n`,
    );
}

function failureSuffix(report: PageReport): string {
  return report.failure ? `: ${report.failure}` : "";
}

function writeReport(
  out: string,
  test: BrowserTest,
  options: Options,
  session: Session,
  report: PageReport,
): void {
  const full = { test: test.name, mode: options.mode, browser: session.browserVersion, ...report };
  writeFileSync(join(out, `${test.name}.json`), `${JSON.stringify(full, null, 2)}\n`);
}

export function defaultOutDir(mode: string, now = new Date()): string {
  const stamp = now.toISOString().replace(/\..*$/, "").replace(/:/g, "");
  return join(
    barWebRoot(),
    "runs",
    `${stamp.slice(0, 10)}-browser-test`,
    `${mode}-${stamp.slice(11)}`,
  );
}
