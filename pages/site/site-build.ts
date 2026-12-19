// A site build: everything a site serves that does not depend on where it is served
// (docs/site.md, "One build, configured per site").
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { checkedAddress } from "../shared/site-config.mjs";
import { newestFirst } from "../shared/site-engines.mjs";
import type { EngineManifest } from "./engine-package.ts";
import {
  type FetchedEngine,
  fetchEngine,
  type SiteEngine,
  type WrittenEngine,
  writeEngineScripts,
} from "./engine-site.ts";
import { PAGES, SiteBundler } from "./site-bundle.ts";
import { contentHash } from "./site-hash.ts";
import { staticImports } from "./site-hints.ts";
import { enginePolicy, siteConfig, workerPolicy } from "./site-json.ts";
import { builtPath, type PageName, SITE_PAGES, type SitePage } from "./site-layout.ts";
import { type BuiltPage, PageBuilder, watchCodeDefine } from "./site-pages.ts";

const BUILD_FORMAT = "bar-web site build 1";
const BUILD_JSON = "build.json";
export const BUILD_SITE = "site";
export const BUILD_MAPS = "maps";

// The picture a link to a page shows (link-preview.ts), 1200 by 630: tools/replay's
// drawSiteCard over a map.
export const LINK_CARD = `${PAGES}/ui/link-card.jpg`;

export interface BuildPage {
  path: string;
  code: string[];
}

export interface BuildEngine {
  stored: EngineManifest;
  manifest: string;
}

export interface SiteBuild {
  format: string;
  id: string;
  source: string; // the commit it was made from ("local" outside a checkout)
  pages: Record<PageName, BuildPage>;
  engines: BuildEngineVersion[]; // newest first
  defaultEngine?: string; // the version a game of our own runs, when the build has its engine
  card?: string; // the link preview's picture (LINK_CARD), as built
}

export interface BuildEngineVersion {
  version: string;
  build: BuildEngine;
  barb?: BuildEngine;
}

// One stored engine per supported version, and beside some the build with BARb linked, which only
// a skirmish against BARb loads.
export interface EngineBuilds {
  builds?: string[];
  barbs?: string[];
}

export interface FetchedVersion {
  version: string;
  engine: FetchedEngine;
  barb?: FetchedEngine;
}

const NEUTRAL_DATA = "https://data.invalid/";
const NEUTRAL_USAGE = { events: "/v1/logs", views: "/views", webAnalytics: "0".repeat(32) };

// Workers and the engine's folder are named by the hash of their policy on this neutral site, so
// a change of the policy's rules renames them and an environment's configuration does not.
const neutralConfig = (engine?: SiteEngine) =>
  siteConfig({
    data: NEUTRAL_DATA,
    usage: NEUTRAL_USAGE,
    engine,
    feedback: "/feedback",
    online: true,
  });

const encoded = (text: string) => new TextEncoder().encode(text);

const laidOut = (files: Map<string, Uint8Array>) =>
  new Map([...files].map(([path, bytes]) => [builtPath(path), bytes]));

// The watch page is built first because the landing page fetches its code ahead, by name.
export async function bundlePages(repo: string, workerSalt: (path: string) => string) {
  const bundler = new SiteBundler(repo, workerSalt);
  const builder = new PageBuilder(repo, bundler);
  const watch = await builder.page(SITE_PAGES.watch.source);
  const watchFiles = laidOut(bundler.files);
  const imports = watch.code
    .filter((path) => path.endsWith(".mjs"))
    .flatMap((path) => staticImports(watchFiles, path));
  const built = { watch } as Record<PageName, BuiltPage>;
  for (const [name, { source }] of Object.entries(SITE_PAGES) as [PageName, SitePage][]) {
    if (name === "watch") continue;
    const define = name === "landing" ? watchCodeDefine(watch, imports) : {};
    built[name] = await builder.page(source, define);
  }
  const card = builtPath(bundler.asset(LINK_CARD));
  const files = laidOut(bundler.files);
  for (const page of Object.values(built)) files.set(page.path, encoded(page.html));
  const pages = Object.fromEntries(
    Object.entries(built).map(([name, page]) => [name, { path: page.path, code: page.code }]),
  ) as Record<PageName, BuildPage>;
  return { files, maps: laidOut(bundler.maps), pages, card };
}

const BARB_ALONE = "an engine with BARb needs the engine of its version too";

export function checkEngineBuilds(builds: EngineBuilds) {
  if ((builds.barbs?.length ?? 0) > 0 && (builds.builds?.length ?? 0) === 0)
    throw new Error(BARB_ALONE);
}

const fetchedEngines = (builds: string[] = []) =>
  Promise.all(builds.map((build) => fetchEngine(checkedAddress("engine.build", build))));

export function engineVersionsOf(
  engines: FetchedEngine[],
  barbs: FetchedEngine[],
): FetchedVersion[] {
  const byVersion = new Map<string, FetchedVersion>();
  for (const engine of engines) {
    const version = engine.manifest.engineVersion;
    if (byVersion.has(version)) throw new Error(`two engines of version ${version}`);
    byVersion.set(version, { version, engine });
  }
  for (const barb of barbs) {
    const entry = byVersion.get(barb.manifest.engineVersion);
    if (!entry) throw new Error(BARB_ALONE);
    if (entry.barb) throw new Error(`two engines with BARb of version ${entry.version}`);
    entry.barb = barb;
  }
  const newest = newestFirst([...byVersion.keys()]);
  return newest.map((version) => byVersion.get(version) as FetchedVersion);
}

const neutralEntry = (engine: FetchedEngine): WrittenEngine => ({
  build: `${NEUTRAL_DATA}engine/${engine.manifest.id}/`,
  manifest: `/engine/${engine.manifest.id}/manifest.json`,
});

function neutralEnginePolicy(versions: FetchedVersion[]): string {
  const named = versions.map(({ version, engine, barb }) => ({
    version,
    ...neutralEntry(engine),
    ...(barb ? { barb: neutralEntry(barb) } : {}),
  }));
  return enginePolicy(neutralConfig({ versions: named }));
}

async function writeEngines(site: string, builds: EngineBuilds): Promise<BuildEngineVersion[]> {
  const [engines, barbs] = await Promise.all([
    fetchedEngines(builds.builds),
    fetchedEngines(builds.barbs),
  ]);
  const versions = engineVersionsOf(engines, barbs);
  if (versions.length === 0) return [];
  const policy = neutralEnginePolicy(versions);
  const written = (f: FetchedEngine) => ({
    stored: f.manifest,
    manifest: writeEngineScripts(site, f, policy),
  });
  return versions.map(({ version, engine, barb }) => ({
    version,
    build: written(engine),
    ...(barb ? { barb: written(barb) } : {}),
  }));
}

export function writeAll(root: string, files: Map<string, Uint8Array>) {
  for (const [path, bytes] of files) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), bytes);
  }
}

function commitOf(repo: string): string {
  try {
    return execFileSync("git", ["-C", repo, "rev-parse", "--short=12", "HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "local";
  }
}

export function buildId(commit: string, files: Map<string, Uint8Array>, engines: object): string {
  const lines = [...files].map(([path, bytes]) => `${path} ${contentHash(bytes)}`).sort();
  return `${commit}-${contentHash(`${lines.join("\n")}\n${JSON.stringify(engines)}`)}`;
}

// Undefined when the build lacks that version: the site then defaults to its newest engine.
export function defaultEngineOf(repo: string, engines: BuildEngineVersion[]): string | undefined {
  const file = join(repo, "engine", "default-version.txt");
  const version = existsSync(file) ? readFileSync(file, "utf8").trim() : "";
  return engines.some((engine) => engine.version === version) ? version : undefined;
}

export async function makeBuild(
  repo: string,
  out: string,
  builds: EngineBuilds = {},
  commit = commitOf(repo),
): Promise<SiteBuild> {
  checkEngineBuilds(builds);
  mkdirSync(out);
  const site = join(out, BUILD_SITE);
  mkdirSync(site);
  const engines = await writeEngines(site, builds);
  const { files, maps, pages, card } = await bundlePages(repo, workerPolicy(neutralConfig()));
  writeAll(site, files);
  writeAll(join(out, BUILD_MAPS), maps);
  const ids = engines.map(({ build, barb }) => [build.stored.id, barb?.stored.id ?? null]);
  const defaultEngine = defaultEngineOf(repo, engines);
  const build = {
    format: BUILD_FORMAT,
    id: buildId(commit, files, { ids, defaultEngine: defaultEngine ?? null }),
    source: commit,
    pages,
    engines,
    ...(defaultEngine ? { defaultEngine } : {}),
    card,
  };
  writeFileSync(join(out, BUILD_JSON), `${JSON.stringify(build, null, 1)}\n`);
  return build;
}

export function readBuild(dir: string): SiteBuild {
  const build = JSON.parse(readFileSync(join(dir, BUILD_JSON), "utf8")) as SiteBuild;
  if (build.format !== BUILD_FORMAT) throw new Error(`${dir}: not a site build (${build.format})`);
  return build;
}
