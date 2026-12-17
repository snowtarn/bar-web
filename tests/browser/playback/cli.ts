// Usage: node playback/cli.ts --recording DIR [--recording DIR]... --store DIR --out DIR
//          [--profiles none,fast4g,slow4g] [--speeds 1,2] [--stretches opening,mid fight,heaviest minute]
//          [--play 60] [--cpu 4] [--draw] [--warm] [--extra "&k=v"] [--check]
// Playback on slow links: makes a site of the recordings (landing/site.ts,
// the pages bundled as deployed), then for each recording, stretch, link profile
// and speed plays the watch page in a new headless Chromium (playback/run.ts) and
// reads the run (analyse.ts). A recording of under 10 minutes is played from its
// start only. Without --draw the player runs alone (no renderer: stalls are the
// stream's, not software rendering's); --warm keeps the recording's assets in the
// browser's cache first (a second visit). Writes playback.json, playback.md and
// sizes.md to --out. With --check, exits 1 if any run stalled without the page
// saying so (the playback buffer's status), or failed.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { nextFight } from "../../../pages/player/ui/graph/model.mjs";
import { makeSite } from "../landing/site.ts";
import { launchHeadless } from "../src/browser.ts";
import { redirectsOf, startServer } from "../src/static-server.ts";
import type { RunData } from "./analyse.ts";
import { type Profile, playbackRun } from "./run.ts";
import { type Manifest, sizeTable, stretches } from "./stretches.ts";
import { playbackTable, type Row, rowOf } from "./table.ts";

const { values } = parseArgs({
  options: {
    recording: { type: "string", multiple: true },
    store: { type: "string" },
    out: { type: "string" },
    profiles: { type: "string", default: "none,fast4g,slow4g" },
    speeds: { type: "string", default: "1,2" },
    stretches: { type: "string", default: "opening,mid fight,heaviest minute" },
    play: { type: "string", default: "60" },
    cpu: { type: "string", default: "4" },
    draw: { type: "boolean", default: false },
    warm: { type: "boolean", default: false },
    extra: { type: "string", default: "" },
    check: { type: "boolean", default: false },
  },
});
if (!values.recording?.length || !values.store || !values.out)
  throw new Error("usage: cli.ts --recording DIR... --store DIR --out DIR");
const out = resolve(values.out);
mkdirSync(out, { recursive: true });
const SHORT_SECONDS = 600;

const readJson = (path: string) => JSON.parse(readFileSync(path, "utf8"));

function recordingStretches(dir: string, m: Manifest) {
  const seconds = (m.frames.last - m.frames.first) / m.frames.perSecond;
  if (seconds < SHORT_SECONDS) return [{ name: "opening", second: 0 }];
  const stats = readJson(join(dir, "stats.json"));
  const middle = (m.frames.first + m.frames.last) / 2;
  const wanted = new Set(values.stretches.split(","));
  return stretches(m, nextFight(stats, middle)).filter((s) => wanted.has(s.name));
}

// The recording's assets as the watch page asks for them (a cache kept from an earlier visit).
function assetUrls(base: string, dir: string): string[] {
  const list = readJson(join(dir, "assets.json"));
  const groups = new Set(["models", "interface", "map"]);
  return list.files
    .filter((f: { group: string }) => groups.has(f.group))
    .map((f: { url: string }) => `${base}/content/${f.url}`);
}

const name = (m: Manifest) => (m.replay.id.startsWith("034e") ? "8v8" : "1v1");

async function runOne(
  base: string,
  path: string,
  dir: string,
  m: Manifest,
  plan: {
    stretch: { name: string; second: number };
    profile: Profile;
    speed: number;
  },
): Promise<Row> {
  const session = await launchHeadless();
  const meta = {
    recording: name(m),
    stretch: plan.stretch.name,
    profile: plan.profile,
    speed: plan.speed,
  };
  try {
    const { report, workerResources } = await playbackRun(session, {
      base,
      path,
      profile: plan.profile,
      cpu: Number(values.cpu),
      speed: plan.speed,
      second: plan.stretch.second,
      play: Number(values.play),
      draw: values.draw,
      warm: values.warm ? assetUrls(base, dir) : [],
      extra: values.extra,
    });
    if (report.error) throw new Error(report.error);
    const r = report as unknown as RunData & {
      pageResources: RunData["resources"];
      firstPictureMs: number;
      endFrame: number;
    };
    const run: RunData = { ...r, manifest: m, resources: [...workerResources, ...r.pageResources] };
    writeFileSync(
      join(out, `run-${meta.recording}-${plan.stretch.second}-${plan.profile}-${plan.speed}.json`),
      `${JSON.stringify({ meta, report, workerResources })}\n`,
    );
    return rowOf(run, {
      ...meta,
      firstPictureMs: r.firstPictureMs,
      endFrame: r.endFrame,
    });
  } catch (error) {
    const empty = rowOf(
      { manifest: m, playFrom: 0, stalls: [], samples: [], waits: [], resources: [] },
      {
        ...meta,
        firstPictureMs: 0,
        endFrame: 0,
      },
    );
    return { ...empty, error: `${error instanceof Error ? error.message : error}` };
  } finally {
    await session.close();
  }
}

const site = mkdtempSync(join(tmpdir(), "playback-site-"));
try {
  const dirs = values.recording.map((r) => resolve(r));
  const paths = await makeSite({
    root: site,
    recordings: dirs,
    store: resolve(values.store),
    generated: new Date().toISOString(),
  });
  const server = await startServer(site, 0, undefined, {
    isolation: false,
    storage: true,
    siteRedirects: redirectsOf(site),
  });
  const base = `http://localhost:${server.port}`;
  const rows: Row[] = [];
  const sizes: string[] = [];
  try {
    for (const [i, dir] of dirs.entries()) {
      const m = readJson(join(dir, "manifest.json")) as Manifest;
      sizes.push(`### ${name(m)}\n\n${sizeTable(m)}\n`);
      for (const stretch of recordingStretches(dir, m))
        for (const profile of values.profiles.split(",") as Profile[])
          for (const speed of values.speeds.split(",").map(Number)) {
            const row = await runOne(base, paths[i] as string, dir, m, { stretch, profile, speed });
            rows.push(row);
            console.log(playbackTable([row]).split("\n")[2]);
          }
    }
  } finally {
    await server.close();
  }
  writeFileSync(join(out, "playback.json"), `${JSON.stringify(rows, null, 1)}\n`);
  writeFileSync(join(out, "playback.md"), `${playbackTable(rows)}\n`);
  writeFileSync(join(out, "sizes.md"), sizes.join("\n"));
  const failed = rows.filter((r) => r.error || r.silent > 0);
  if (values.check && failed.length > 0) {
    console.error(`${failed.length} runs stalled silently or failed`);
    process.exitCode = 1;
  }
} finally {
  rmSync(site, { recursive: true });
}
