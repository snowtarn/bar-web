// Usage: node landing/cli.ts --recording DIR [--recording DIR]... --store DIR --out DIR
//          [--what budget,checks] [--speeds fast,100,5] [--via direct,landing]
//          [--made-up N] [--host]
// Makes a site of the recordings with their index (site.ts), then:
//   budget  the first-picture budget (visits.ts, budget.ts) on cold visits:
//           headless Chromium with a new profile each time, or with --host Chrome
//           on the host (a background window of its own, under the host-browser lock); speeds "fast" (no limit) or Mbit/s (the server's shared
//           link, 40 ms before each answer); by the watch page's address
//           (direct) or by a click on the landing page (landing).
//   checks  the landing page's checks (checks.ts) in headless Chromium.
//   unhappy the pages' unhappy states, simulated (unhappy.ts), in headless Chromium.
// --made-up N adds N made-up entries to the index (screenshots and checks only).
// The pages are bundled and laid out as a built site's (build-site.ts, site-layout.ts).
// Writes budget.json and budget.md, checks.json, unhappy.json and screenshots to --out.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { connectHost, launchHeadless } from "../src/browser.ts";
import { DEFAULT_HOST_PORT, hostBrowserLockPath, hostCdpUrl } from "../src/config.ts";
import { acquireHostLock } from "../src/lock.ts";
import { budgetTable } from "./budget.ts";
import { failedChecks } from "./failures.ts";
import { runChecks, runUnhappy } from "./run-checks.ts";
import { addMadeUp, addViews, makeSite } from "./site.ts";
import { type Visit, visit } from "./visits.ts";

const { values } = parseArgs({
  options: {
    recording: { type: "string", multiple: true },
    store: { type: "string" },
    out: { type: "string" },
    what: { type: "string", default: "budget" },
    speeds: { type: "string", default: "fast,100,5" },
    via: { type: "string", default: "direct" },
    choosing: { type: "string", default: "0" }, // ms on the landing page before the click
    "made-up": { type: "string", default: "0" },
    host: { type: "boolean", default: false },
  },
});
if (!values.recording?.length || !values.store || !values.out)
  throw new Error("usage: cli.ts --recording DIR... --store DIR --out DIR [--what budget,checks]");
const out = resolve(values.out);
mkdirSync(out, { recursive: true });
const what = new Set(values.what.split(","));

// The table names a recording by its replay id's first four digits.
const named = (v: Visit) => ({
  ...v,
  recording: v.recording.split("/")[1]?.slice(0, 4) ?? v.recording,
});

async function budget(site: string, paths: string[]): Promise<void> {
  const visits: Visit[] = [];
  for (const path of paths)
    for (const via of values.via.split(",") as ("direct" | "landing")[])
      for (const speed of values.speeds.split(",")) {
        const v = await visit({
          site,
          path,
          id: path.split("/")[1] ?? "",
          speed,
          via,
          port: values.host ? DEFAULT_HOST_PORT : 0,
          open: () => (values.host ? connectHost(hostCdpUrl()) : launchHeadless()),
          choosingMs: Number(values.choosing),
        });
        visits.push(v);
        console.log(
          `${path} ${via} ${speed}: first picture ${v.firstPictureMs} ms, ${v.toPicture.total.bytes} B in ${v.toPicture.total.requests} requests; complete ${v.completeMs} ms`,
        );
      }
  writeFileSync(join(out, "budget.json"), `${JSON.stringify(visits, null, 2)}\n`);
  writeFileSync(join(out, "budget.md"), `${budgetTable(visits.map(named))}\n`);
}

// A run with a failed check exits 1, after naming it.
function reportFailures(kind: string, results: unknown): void {
  const failed = failedChecks(results);
  if (failed.length === 0) return;
  console.error(`${kind} failed: ${failed.join(", ")}`);
  process.exitCode = 1;
}

const site = mkdtempSync(join(tmpdir(), "landing-site-"));
if (values.host) hostCdpUrl(); // an unset address fails before the lock is taken
const lock = values.host ? await acquireHostLock(hostBrowserLockPath()) : null;
try {
  const paths = await makeSite({
    root: site,
    recordings: values.recording.map((r) => resolve(r)),
    store: resolve(values.store),
    generated: new Date().toISOString(),
  });
  const madeUp = Number(values["made-up"]);
  if (madeUp > 0) addMadeUp(site, madeUp, Date.now());
  addViews(site);
  if (what.has("budget")) await budget(site, paths);
  if (what.has("checks")) {
    const index = JSON.parse(readFileSync(join(site, "replays/index.json"), "utf8"));
    const results = await runChecks(site, index, out);
    writeFileSync(join(out, "checks.json"), `${JSON.stringify(results, null, 2)}\n`);
    console.log(JSON.stringify(results, null, 2));
    reportFailures("checks", results);
  }
  if (what.has("unhappy")) {
    const index = JSON.parse(readFileSync(join(site, "replays/index.json"), "utf8"));
    const results = await runUnhappy(site, index, out);
    writeFileSync(join(out, "unhappy.json"), `${JSON.stringify(results, null, 2)}\n`);
    reportFailures("unhappy states", results);
  }
} finally {
  lock?.release();
  rmSync(site, { recursive: true });
}
