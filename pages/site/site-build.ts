// A site build: everything a site serves that does not depend on where it is served
// (docs/site.md, "One build, configured per site").
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { checkedAddress } from "../shared/site-config.mjs";
import { newestFirst } from "../shared/site-engines.mjs";
import { type EnginePack, type KnownFiles, writeEngineFiles } from "./engine-files.ts";
import type { EngineManifest } from "./engine-package.ts";
import {
  type FetchedEngine,
  fetchEngine,
  fetchEngineFiles,
  type SiteEngine,
  type WrittenEngine,
  writeEngineScripts,
} from "./engine-site.ts";
import { PAGES, SiteBundler } from "./site-bundle.ts";
import { contentHash } from "./site-hash.ts";
import { staticImports } from "./site-hints.ts";
import { enginePolicy, siteConfig, workerPolicy } from "./site-json.ts";
import {
  builtPath,
  EMBED_MODULE,
  type PageName,
  SITE_PAGES,
  type SitePage,
} from "./site-layout.ts";
import { type BuiltPage, PageBuilder, recordingKeyDefine, watchCodeDefine } from "./site-pages.ts";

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
  pack?: EnginePack;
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
  light?: BuildEngine;
  recorder?: BuildEngine;
}

// One stored engine per supported version, and beside some the build with BARb linked, which only
// a game against BARb loads, the light engine, which every game but a player's on BAR's lobby
// runs, and the one with the recorder for the contribute page.
export interface EngineBuilds {
  builds?: string[];
  barbs?: string[];
  lights?: string[];
  recorders?: string[];
}

export interface FetchedVersion {
  version: string;
  engine: FetchedEngine;
  barb?: FetchedEngine;
  light?: FetchedEngine;
  recorder?: FetchedEngine;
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
    contribute: { api: "/contribute", upload: "https://upload.invalid" },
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
  const defines: Partial<Record<PageName, Record<string, string>>> = {
    landing: watchCodeDefine(watch, imports),
    contribute: recordingKeyDefine(),
  };
  const built = { watch } as Record<PageName, BuiltPage>;
  for (const [name, { source }] of Object.entries(SITE_PAGES) as [PageName, SitePage][]) {
    if (name === "watch") continue;
    built[name] = await builder.page(source, defines[name]);
  }
  const card = builtPath(bundler.asset(LINK_CARD));
  const files = laidOut(bundler.files);
  files.set(EMBED_MODULE.file, await bundler.standalone(EMBED_MODULE.source));
  for (const page of Object.values(built)) files.set(page.path, encoded(page.html));
  const pages = Object.fromEntries(
    Object.entries(built).map(([name, page]) => [name, { path: page.path, code: page.code }]),
  ) as Record<PageName, BuildPage>;
  return { files, maps: laidOut(bundler.maps), pages, card };
}

// What a version may have beside its engine.
const VARIANTS = {
  barb: "engine with BARb",
  light: "light engine",
  recorder: "engine with the recorder",
};
type Variant = keyof typeof VARIANTS;

const alone = (variant: Variant) =>
  new Error(`the ${VARIANTS[variant]} needs the engine of its version too`);

export function checkEngineBuilds(engines: EngineBuilds) {
  const { builds = [], barbs = [], lights = [], recorders = [] } = engines;
  if (builds.length > 0) return;
  if (barbs.length > 0) throw alone("barb");
  if (lights.length > 0) throw alone("light");
  if (recorders.length > 0) throw alone("recorder");
}

async function fetchedEngine(address: string, known: KnownFiles): Promise<FetchedEngine> {
  const build = checkedAddress("engine.build", address);
  const engine = await fetchEngine(build);
  return { ...engine, files: await fetchEngineFiles(build, engine.manifest, known) };
}

// One after the other: each asks for many files at once (engine-files.ts AT_ONCE).
async function fetchedEngines(builds: string[] = [], known: KnownFiles) {
  const engines: FetchedEngine[] = [];
  for (const build of builds) engines.push(await fetchedEngine(build, known));
  return engines;
}

export function engineVersionsOf(
  engines: FetchedEngine[],
  barbs: FetchedEngine[],
  lights: FetchedEngine[] = [],
  recorders: FetchedEngine[] = [],
): FetchedVersion[] {
  const byVersion = new Map<string, FetchedVersion>();
  for (const engine of engines) {
    const version = engine.manifest.engineVersion;
    if (byVersion.has(version)) throw new Error(`two engines of version ${version}`);
    byVersion.set(version, { version, engine });
  }
  const addVariant = (variant: Variant, engine: FetchedEngine) => {
    const entry = byVersion.get(engine.manifest.engineVersion);
    if (!entry) throw alone(variant);
    if (entry[variant]) throw new Error(`${VARIANTS[variant]} twice for version ${entry.version}`);
    entry[variant] = engine;
  };
  for (const barb of barbs) addVariant("barb", barb);
  for (const light of lights) addVariant("light", light);
  for (const recorder of recorders) addVariant("recorder", recorder);
  const newest = newestFirst([...byVersion.keys()]);
  return newest.map((version) => byVersion.get(version) as FetchedVersion);
}

const neutralEntry = (engine: FetchedEngine): WrittenEngine => ({
  build: `${NEUTRAL_DATA}engine/${engine.manifest.id}/`,
  manifest: `/engine/${engine.manifest.id}/manifest.json`,
});

function neutralEnginePolicy(versions: FetchedVersion[]): string {
  const named = versions.map(({ version, engine, barb, light, recorder }) => ({
    version,
    ...neutralEntry(engine),
    ...(barb ? { barb: neutralEntry(barb) } : {}),
    ...(light ? { light: neutralEntry(light) } : {}),
    ...(recorder ? { recorder: neutralEntry(recorder) } : {}),
  }));
  return enginePolicy(neutralConfig({ versions: named }));
}

async function writeEngines(site: string, builds: EngineBuilds): Promise<BuildEngineVersion[]> {
  const known: KnownFiles = new Map();
  const engines = await fetchedEngines(builds.builds, known);
  const barbs = await fetchedEngines(builds.barbs, known);
  const lights = await fetchedEngines(builds.lights, known);
  const recorders = await fetchedEngines(builds.recorders, known);
  const versions = engineVersionsOf(engines, barbs, lights, recorders);
  if (versions.length === 0) return [];
  const policy = neutralEnginePolicy(versions);
  const written = (f: FetchedEngine) => ({
    stored: f.manifest,
    manifest: writeEngineScripts(site, f, policy),
    ...(f.files ? { pack: writeEngineFiles(site, f.files) } : {}),
  });
  return versions.map(({ version, engine, barb, light, recorder }) => ({
    version,
    build: written(engine),
    ...(barb ? { barb: written(barb) } : {}),
    ...(light ? { light: written(light) } : {}),
    ...(recorder ? { recorder: written(recorder) } : {}),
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
  const ids = engines.map(({ build, barb, light, recorder }) => [
    build.stored.id,
    barb?.stored.id ?? null,
    light?.stored.id ?? null,
    recorder?.stored.id ?? null,
  ]);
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
