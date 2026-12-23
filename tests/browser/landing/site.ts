// A site of links as the publish command would lay it out (docs/pipeline.md): the pages and the renderer's bundles from this checkout, each
// recording under recordings/<replay id>/<engine version>/<key>/, the content
// store (BAR's pool and the maps' files by hash), and the index made by
// tools/replay/src/index.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { siteConfigText } from "../../../pages/shared/site-config.mjs";
import { configuredPages } from "../../../pages/site/build-site.ts";
import { bundlePages, writeAll } from "../../../pages/site/site-build.ts";
import {
  pageAddresses,
  redirectsFile,
  SITE_PAGES,
  START_PAGE,
} from "../../../pages/site/site-layout.ts";
import { sha256Hex } from "../../../tools/replay/src/common/hash.ts";
import { writeLocalList } from "../../../tools/replay/src/index/local-list.ts";
import { tagsOf } from "../../../tools/replay/src/index/tags.ts";
import { barWebRoot } from "../src/config.ts";

export const REPO = resolve(import.meta.dirname, "../../..");
const PACKAGES = ["scene", "webgpu", "webgl2", "assets", "stream"];

interface ManifestHead {
  formatVersion: number;
  interfaceVersion: number;
  tier: string;
  replay: { id: string; engineVersion: string };
}

// recordings/<replay id>/<engine version>/i<interface>-f<format>-<tier>-<manifest hash>/
export function recordingPath(manifestText: string): string {
  const m = JSON.parse(manifestText) as ManifestHead;
  const hash = sha256Hex(manifestText).slice(0, 8);
  const key = `i${m.interfaceVersion}-f${m.formatVersion}-${m.tier}-${hash}`;
  return `recordings/${m.replay.id}/${m.replay.engineVersion}/${key}/`;
}

function link(target: string, path: string): void {
  mkdirSync(dirname(path), { recursive: true });
  symlinkSync(resolve(target), path);
}

// Where the site answers with how often replays were watched (the Worker's route at a host).
const VIEWS_PATH = "/views";

// Made-up counts for some of `entries`: every fifth replay, more for the earlier ones.
export function madeUpCounts(entries: { id: string }[]): Map<string, number> {
  const counted = entries.filter((_, i) => i % 5 === 0);
  return new Map(counted.map((e, i) => [e.id, 5 + ((i * 37) % 200)]));
}

// (Tests and screenshots only) the site's counts of views, for its index's replays.
export function addViews(root: string): void {
  const index = JSON.parse(readFileSync(join(root, "replays/index.json"), "utf8"));
  const counts = Object.fromEntries(madeUpCounts(index.replays));
  writeFileSync(join(root, VIEWS_PATH.slice(1)), `${JSON.stringify({ updated: "", counts })}\n`);
}

interface SiteSpec {
  root: string; // a new directory
  recordings: string[];
  store: string; // the maps' files by hash (sha256/)
  generated: string;
}

// Makes the site; returns each recording's directory in it, from the site's root.
export async function makeSite(spec: SiteSpec): Promise<string[]> {
  const { root, recordings, store, generated } = spec;
  mkdirSync(root, { recursive: true });
  for (const p of PACKAGES)
    link(join(REPO, "renderer/ts", p, "dist"), join(root, "renderer/ts", p, "dist"));
  // the pages bundled and laid out as a deployed site has them (build-site.ts)
  // the data on the site's own origin; the pages' addresses as the build names them
  const config = siteConfigText({
    home: START_PAGE,
    pages: pageAddresses(false),
    usage: { views: VIEWS_PATH },
  });
  const { files, pages } = await bundlePages(REPO, () => "");
  files.delete(pages.online.path);
  for (const [path, html] of configuredPages(files, pages, config))
    files.set(path, new TextEncoder().encode(html));
  writeAll(root, files);
  writeFileSync(join(root, "site.json"), config);
  writeFileSync(join(root, "_redirects"), redirectsFile());
  link(join(barWebRoot(), "data/content/pool"), join(root, "content/pool"));
  link(join(store, "sha256"), join(root, "content/sha256"));
  const paths = recordings.map((dir) => {
    const path = recordingPath(readFileSync(join(dir, "manifest.json"), "utf8"));
    link(dir, join(root, path.slice(0, -1)));
    return path;
  });
  execFileSync(process.execPath, [
    join(REPO, "tools/replay/src/cli.ts"),
    "index",
    root,
    "--content",
    join(root, "content"),
    "--generated",
    generated,
  ]);
  return paths;
}

// The pages' addresses in the site, without their leading "/".
export const LANDING_PAGE = SITE_PAGES.landing.address.slice(1);
export const WATCH_PAGE = SITE_PAGES.watch.address.slice(1);
export const ENGINE_PAGE = SITE_PAGES.engine.address.slice(1);

// The replay a recording's path names (recordings/<replay id>/...).
export const replayOfPath = (path: string): string => path.split("/")[1] ?? "";

// The watch page's address for replay `id`, as the landing page links it.
export const watchAddress = (id: string): string => `${WATCH_PAGE}/${id}`;

const MADE_UP_MAPS = [
  "Glacier Pass",
  "Red Rock Desert",
  "Tundra Lakes",
  "Comet Catcher",
  "Eye of Horus",
];

// The manual tags of every sixth made-up entry.
export const MADE_UP_TAGS = ["fight-night", "knockout"];

// The details file of the made-up `entry`: its original's, under the new id.
function copyDetails(root: string, like: { details?: string } | undefined, entry: { id: string }) {
  if (!like?.details) return;
  const details = JSON.parse(readFileSync(join(root, "replays", like.details), "utf8"));
  const text = `${JSON.stringify({ ...details, id: entry.id, entry })}\n`;
  writeFileSync(join(root, "replays", `${entry.id}.json`), text);
}

// (Tests and screenshots only) `count` made-up entries added to the site's
// index and its paged list, marked `madeUp`, each a copy of a real entry (so that it plays)
// with another map name, players, date and length, and its tags (every sixth with
// MADE_UP_TAGS); no thumbnail (the placeholder).
export function addMadeUp(root: string, count: number, now: number): void {
  const path = join(root, "replays/index.json");
  const index = JSON.parse(readFileSync(path, "utf8"));
  const real = [...index.replays] as { interest: number; id: string; details?: string }[];
  for (let i = 0; i < count; i++) {
    const like = real[i % real.length];
    const side = 1 + (i % 4);
    const teams = [0, 1].map((t) =>
      Array.from({ length: side }, (_, p) => `made-up ${String.fromCharCode(65 + t)}${p + 1}`),
    );
    const map = `${MADE_UP_MAPS[i % MADE_UP_MAPS.length]} (made up)`;
    const id = `${String(i).padStart(4, "0")}${"f".repeat(28)}`;
    const entry = {
      ...like,
      id,
      map,
      teams,
      tags: tagsOf({ map, teams }, i % 6 === 0 ? MADE_UP_TAGS : []),
      date: `${new Date(now - (i + 1) * 9 * 3600_000).toISOString().slice(0, 19)}Z`,
      uploaded: `${new Date(now - ((i * 7) % count) * 3600_000).toISOString().slice(0, 19)}Z`,
      durationS: 300 + ((i * 637) % 3600),
      interest: Number(((like?.interest ?? 0.5) * (0.5 + ((i * 37) % 50) / 100)).toFixed(3)),
      thumb: undefined,
      madeUp: true,
    };
    copyDetails(root, like, entry);
    index.replays.push(entry);
  }
  writeFileSync(path, `${JSON.stringify(index)}\n`);
  writeLocalList(join(root, "replays"), index.replays, index.generated);
}
