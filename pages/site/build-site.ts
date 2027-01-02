// The static site a host serves (docs/site.md): a build made once (site-build.ts), then
// configured for each site without bundling again, so every environment serves the same build.
// Usage: node site/build-site.ts [--build-only | --from-build DIR] --data URL... --out DIR [options in USAGE]
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, extname, join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import type { SiteConfig } from "../shared/site-config.mjs";
import { ENGINE_SCRIPT, MANIFEST } from "./engine-package.ts";
import { ENGINE_DIR, type SiteEngine, writeEngineManifest } from "./engine-site.ts";
import { FILE_RULES, siteFileProblems } from "./file-rules.ts";
import { cardAddress, pagePreview, previewTags } from "./link-preview.ts";
import { inlineScriptHashes } from "./page-html.ts";
import {
  BUILD_MAPS,
  BUILD_SITE,
  type BuildEngine,
  type BuildPage,
  checkEngineBuilds,
  type EngineBuilds,
  makeBuild,
  readBuild,
  type SiteBuild,
} from "./site-build.ts";
import { isHashed } from "./site-hash.ts";
import { matches } from "./site-headers.ts";
import { configBlock, landingHints, staticImports, watchHints, withHead } from "./site-hints.ts";
import { checkedOrigin, NOINDEX, robotsTxt, sitemapXml, withCanonical } from "./site-indexing.ts";
import { releaseOf, siteConfig, type UsageOptions } from "./site-json.ts";
import {
  CODE,
  EMBED_MODULE,
  type PageName,
  pagesLeftOut,
  redirectsFile,
  SITE_PAGES,
} from "./site-layout.ts";
import {
  basePolicy,
  configOf,
  HARDENING,
  KIND_PAGES,
  PAGE_PATHS,
  type PageKind,
  pagePolicy,
  policyText,
} from "./site-policy.ts";

const IMMUTABLE = "public, max-age=31536000, immutable";

// Patterns kept for good, matching exactly the hashed files (keptLayoutProblems). A few patterns
// stay under the host's limit of 100 rules. bar-main's releases find the hashed files by these.
const KEPT_PATTERNS = [`/${CODE}/*`, `/${ENGINE_DIR}/*/${ENGINE_SCRIPT}`];

const kept = (path: string) => KEPT_PATTERNS.some((pattern) => matches(pattern, `/${path}`));

// Content types come from file-rules.ts so they do not depend on the host's guess.
function keptRules(hashed: string[]): string[] {
  return KEPT_PATTERNS.flatMap((pattern) => [
    pattern,
    "  ! Cache-Control",
    `  Cache-Control: ${IMMUTABLE}`,
    ...typeLine(extname(pattern)),
    ...(pattern.endsWith("*") ? kindsUnder(pattern, hashed).flatMap(kindRule(pattern)) : []),
  ]);
}

const kindsUnder = (pattern: string, hashed: string[]) => {
  const under = hashed.filter((path) => matches(pattern, `/${path}`));
  return [...new Set(under.map((path) => extname(path).toLowerCase()))].sort();
};

const typeLine = (kind: string): string[] => {
  const type = FILE_RULES[kind]?.type;
  return kind && type ? [`  Content-Type: ${type}`] : [];
};

const kindRule = (pattern: string) => (kind: string) => {
  const line = typeLine(kind);
  return line.length > 0 ? [`${pattern}${kind}`, ...line] : [];
};

// Exactly the hashed files must be kept for good: a kept file that is not hashed is never asked again.
export function keptLayoutProblems(files: string[]): string[] {
  return [
    ...files.filter((p) => isHashed(p) && !kept(p)).map((p) => `hashed but not kept: ${p}`),
    ...files.filter((p) => kept(p) && !isHashed(p)).map((p) => `kept but not hashed: ${p}`),
  ];
}

// Cross-origin isolated, as the engine needs shared memory. The online page is too because it
// frames the engine. Other pages are not, so they may embed what they like.
export const ISOLATED = PAGE_PATHS.engine;

const isolatedPaths = (site: SiteConfig) => [
  ...ISOLATED,
  ...(site.pages?.online === undefined ? [] : PAGE_PATHS.online),
  ...(site.contribute === undefined ? [] : PAGE_PATHS.contribute),
];

function everyResponse(indexable: boolean): string[] {
  const headers = {
    ...HARDENING,
    ...(indexable ? {} : { "X-Robots-Tag": NOINDEX }),
    "Content-Security-Policy": policyText(basePolicy()),
  };
  return Object.entries(headers).map(([name, value]) => `  ${name}: ${value}`);
}

// The hashes of the pages' inline scripts, by the page's kind.
export type InlineScripts = Partial<Record<PageKind, string[]>>;

// `html`: a page's HTML by its name, "" for one the site has not.
function inlineScripts(html: (page: PageName) => string): InlineScripts {
  const hashes = (names: PageName[]) => [
    ...new Set(names.flatMap((name) => inlineScriptHashes(html(name)))),
  ];
  return Object.fromEntries(
    Object.entries(KIND_PAGES).map(([kind, names]) => [kind, hashes(names)]),
  );
}

// A page's own address allows its inline scripts, its code's paths have no use for them.
function pageRules(site: SiteConfig, inline: InlineScripts): string[] {
  return Object.entries(PAGE_PATHS).flatMap(([name, paths]) => {
    const kind = name as PageKind;
    const allowed = (path: string) => (path.startsWith(`/${CODE}/`) ? [] : inline[kind]);
    return paths.flatMap((path) => [
      path,
      "  ! Content-Security-Policy",
      `  Content-Security-Policy: ${policyText(pagePolicy(kind, site, allowed(path)))}`,
    ]);
  });
}

// The embedded skirmish is isolated whatever the page around it is: by its own policy where the
// browser has one, else by the page's headers, which then want all three of ours
// (docs/embedding.md).
const embedSkirmishRules = () => [
  SITE_PAGES.embedSkirmish.address,
  "  Cross-Origin-Opener-Policy: same-origin",
  "  Cross-Origin-Embedder-Policy: require-corp",
  "  Cross-Origin-Resource-Policy: cross-origin",
  "  Document-Isolation-Policy: isolate-and-require-corp",
];

// Any website may load the module, one that is cross-origin isolated too.
const embedModuleRules = () => [
  `/${EMBED_MODULE.file}`,
  ...typeLine(extname(EMBED_MODULE.file)),
  "  Access-Control-Allow-Origin: *",
  "  Cross-Origin-Resource-Policy: cross-origin",
];

// The host's _headers file (docs/site.md, "Cache lifetimes").
export function headersFile(
  hashed: string[],
  site: SiteConfig,
  indexable = false,
  inline: InlineScripts = {},
): string {
  const isolated = isolatedPaths(site).flatMap((path) => [
    path,
    "  Cross-Origin-Opener-Policy: same-origin",
    "  Cross-Origin-Embedder-Policy: require-corp",
  ]);
  return [
    "/*",
    "  Cache-Control: no-cache",
    ...everyResponse(indexable),
    ...keptRules(hashed),
    ...pageRules(site, inline),
    ...isolated,
    ...embedSkirmishRules(),
    ...embedModuleRules(),
    "",
  ].join("\n");
}

export interface SiteOptions {
  data: string[]; // data source folders, in the order they are asked
  usage?: UsageOptions;
  feedback?: string;
  conversions?: string;
  replayEvents?: string;
  contribute?: { api: string; upload: string };
  finerModels?: string;
  source?: string;
  indexable?: string; // the site's public origin, when search engines may index it
  online?: boolean;
}

// Package `id` is stored under the first data source that has its manifest.
export async function storedAt(id: string, sources: string[], fetchFn = fetch): Promise<string> {
  for (const source of sources) {
    const build = new URL(`engine/${id}/`, source).href;
    const answer = await fetchFn(new URL(MANIFEST, build)).catch(() => null);
    await answer?.body?.cancel();
    if (answer?.ok) return build;
  }
  throw new Error(`engine ${id} is under none of the data sources: ${sources.join(", ")}`);
}

async function configuredEngine(
  out: string,
  engine: BuildEngine,
  sources: string[],
  fetchFn = fetch,
) {
  const build = await storedAt(engine.stored.id, sources, fetchFn);
  return writeEngineManifest(out, engine.manifest, engine.stored, build, engine.pack);
}

// site.json's engine field (versions newest first). Writes the engines' manifests into the site.
async function siteEngines(
  out: string,
  build: SiteBuild,
  sources: string[],
  fetchFn = fetch,
): Promise<SiteEngine | undefined> {
  if (build.engines.length === 0) return undefined;
  const configured = (engine: BuildEngine) => configuredEngine(out, engine, sources, fetchFn);
  const versions = await Promise.all(
    build.engines.map(async ({ version, build: engine, barb, light, recorder }) => ({
      version,
      ...(await configured(engine)),
      ...(barb ? { barb: await configured(barb) } : {}),
      ...(light ? { light: await configured(light) } : {}),
      ...(recorder ? { recorder: await configured(recorder) } : {}),
    })),
  );
  return { ...(build.defaultEngine ? { default: build.defaultEngine } : {}), versions };
}

export function siteFiles(root: string): string[] {
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(root, join(entry.parentPath, entry.name)).split("\\").join("/"));
}

const readTree = (root: string) =>
  new Map(siteFiles(root).map((path) => [path, new Uint8Array(readFileSync(join(root, path)))]));

// A page's link preview tags, on a site with a public origin and a build with the card. The
// watch page's come from the site's Worker, one replay at a time.
const NO_PREVIEW: PageName[] = ["watch", "embed", "embedSkirmish"];

function previewOf(name: PageName, html: string, origin?: string, card?: string): string[] {
  if (origin === undefined || card === undefined || NO_PREVIEW.includes(name)) return [];
  return previewTags(pagePreview(html), cardAddress(origin, card));
}

function hintsOf(
  name: PageName,
  { path, code }: BuildPage,
  files: Map<string, Uint8Array>,
  site: SiteConfig,
): string[] {
  if (name === "watch" || name === "embed") return watchHints(site);
  if (name !== "landing") return [];
  const scripts = code.filter((p) => p.endsWith(".mjs"));
  return landingHints(
    path,
    scripts.flatMap((p) => staticImports(files, p)),
    site,
  );
}

const kindOf = (name: PageName) =>
  (Object.keys(KIND_PAGES) as PageKind[]).find((kind) => KIND_PAGES[kind].includes(name));

// Each served page's html with `config` in its head. On an indexable site every page but the
// watch page gets its link preview, and the landing page its canonical link. The landing and
// watch pages also get load hints.
export function configuredPages(
  files: Map<string, Uint8Array>,
  pages: Record<PageName, BuildPage>,
  config: string,
  {
    without = [],
    origin,
    card,
  }: { without?: readonly PageName[]; origin?: string; card?: string } = {},
): Map<string, string> {
  const names = (Object.keys(pages) as PageName[]).filter((name) => !without.includes(name));
  return new Map(
    names.map((name) => {
      const { path } = pages[name];
      const html = new TextDecoder().decode(files.get(path));
      const hints = hintsOf(name, pages[name], files, JSON.parse(config));
      const preview = previewOf(name, html, origin, card);
      const known = JSON.stringify(configOf(kindOf(name), JSON.parse(config)));
      const configured = withHead(html, [...preview, ...hints, configBlock(known)]);
      const canonical = name === "landing" && origin !== undefined;
      return [path, canonical ? withCanonical(configured, origin) : configured];
    }),
  );
}

// Configures the build in `dir` into the new folder `out`, without bundling again.
export async function configureSite(
  dir: string,
  options: SiteOptions,
  out: string,
  fetchFn = fetch,
): Promise<string[]> {
  const build = readBuild(dir);
  const [data, ...fallbackData] = options.data;
  if (data === undefined) throw new Error("a site needs a data source");
  const { usage, feedback, conversions, replayEvents, finerModels, source } = options;
  const { online = false, contribute } = options;
  const without = pagesLeftOut({ online, contribute: contribute !== undefined });
  const origin = options.indexable === undefined ? undefined : checkedOrigin(options.indexable);
  const site = {
    usage,
    feedback,
    conversions,
    replayEvents,
    contribute,
    finerModels,
    source,
    online,
  };
  const fields = { data, fallbackData, ...site, build: build.id };
  siteConfig(fields); // refused before anything is written
  if (contribute && !build.engines.some(({ recorder }) => recorder))
    throw new Error("the contribute page needs an engine with the recorder (--engine-recorder)");
  if (existsSync(out)) throw new Error(`${out} exists: a site goes into a new folder`);
  cpSync(join(dir, BUILD_SITE), out, { recursive: true });
  for (const name of without) rmSync(join(out, build.pages[name].path));
  const engine = await siteEngines(out, build, options.data, fetchFn);
  const config = (release?: string) => siteConfig({ ...fields, engine, release });
  const files = readTree(out);
  const configured = config(releaseOf(files, config()));
  const pages = configuredPages(files, build.pages, configured, {
    without,
    origin,
    card: build.card,
  });
  for (const [path, html] of pages) writeFileSync(join(out, path), html);
  writeFileSync(join(out, "site.json"), configured);
  mkdirSync(join(out, "debug"), { recursive: true });
  writeFileSync(join(out, "debug/config.json"), '{"enabled":false}\n'); // asked on every load
  const placed = keptLayoutProblems(siteFiles(out));
  if (placed.length > 0) throw new Error(`kept for good wrongly: ${placed.join("; ")}`);
  const hashed = siteFiles(out).filter(isHashed);
  const inline = inlineScripts((name) => pages.get(build.pages[name].path) ?? "");
  writeFileSync(
    join(out, "_headers"),
    headersFile(hashed, JSON.parse(configured), !!origin, inline),
  );
  writeFileSync(join(out, "robots.txt"), robotsTxt(origin));
  if (origin !== undefined) writeFileSync(join(out, "sitemap.xml"), sitemapXml(origin));
  writeFileSync(join(out, "_redirects"), redirectsFile(online));
  checkFileRules(out);
  return siteFiles(out);
}

export interface BuildOptions extends SiteOptions {
  builds?: EngineBuilds;
  maps?: string;
}

export async function buildSite(
  repo: string,
  out: string,
  options: BuildOptions,
): Promise<string[]> {
  const { builds = {}, maps = `${out}.maps`, ...site } = options;
  const { indexable } = site;
  siteConfig({ ...site, data: site.data[0] ?? "" }); // refused before anything is written
  if (indexable !== undefined) checkedOrigin(indexable);
  checkEngineBuilds(builds);
  if (existsSync(out) || existsSync(maps)) throw new Error("--out and --maps must be new folders");
  const temporary = mkdtempSync(join(dirname(resolve(out)), ".site-build-"));
  try {
    const dir = join(temporary, "build");
    await makeBuild(repo, dir, builds);
    const written = await configureSite(dir, site, out);
    renameSync(join(dir, BUILD_MAPS), maps);
    return written;
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

export function checkFileRules(root: string) {
  const problems = siteFileProblems(siteFiles(root));
  if (problems.length > 0)
    throw new Error(`the site's files break their rules (file-rules.ts):\n${problems.join("\n")}`);
}

const USAGE =
  "usage: build-site.ts [--build-only | --from-build DIR] --data URL [--data URL...] --out DIR [--maps DIR] [--engine URL... [--engine-barb URL...] [--engine-light URL...] [--engine-recorder URL...]] [--feedback URL] [--conversions PATH] [--replay-events PATH] [--contribute PATH --contribute-upload ORIGIN] [--finer-models URL] [--source URL] [--events URL] [--views URL] [--web-analytics TOKEN] [--indexable ORIGIN] [--online]";

function parsed() {
  return parseArgs({
    options: {
      "build-only": { type: "boolean" },
      "from-build": { type: "string" },
      data: { type: "string", multiple: true },
      out: { type: "string" },
      maps: { type: "string" },
      engine: { type: "string", multiple: true },
      "engine-barb": { type: "string", multiple: true },
      "engine-light": { type: "string", multiple: true },
      "engine-recorder": { type: "string", multiple: true },
      feedback: { type: "string" },
      conversions: { type: "string" },
      "replay-events": { type: "string" },
      contribute: { type: "string" },
      "contribute-upload": { type: "string" },
      "finer-models": { type: "string" },
      source: { type: "string" },
      events: { type: "string" },
      views: { type: "string" },
      "web-analytics": { type: "string" },
      indexable: { type: "string" },
      online: { type: "boolean" },
    },
  }).values;
}

async function main() {
  const values = parsed();
  if (!values.out) throw new Error(USAGE);
  const repo = resolve(import.meta.dirname, "../..");
  const out = resolve(values.out);
  const builds = {
    builds: values.engine,
    barbs: values["engine-barb"],
    lights: values["engine-light"],
    recorders: values["engine-recorder"],
  };
  if (values["build-only"]) {
    const build = await makeBuild(repo, out, builds);
    console.log(build.id);
    return;
  }
  const data = values.data ?? [];
  if (data.length === 0) throw new Error(USAGE);
  const usage = {
    events: values.events,
    views: values.views,
    webAnalytics: values["web-analytics"],
  };
  const { feedback, conversions, source, indexable, online } = values;
  const finerModels = values["finer-models"];
  const replayEvents = values["replay-events"];
  const contribute =
    values.contribute === undefined
      ? undefined
      : { api: values.contribute, upload: values["contribute-upload"] ?? "" };
  const options = {
    data,
    usage,
    feedback,
    conversions,
    replayEvents,
    contribute,
    finerModels,
    source,
    indexable,
    online,
  };
  if (values["from-build"]) {
    const written = await configureSite(resolve(values["from-build"]), options, out);
    console.log(`site in ${values.out}: ${written.length} files; data at ${data.join(", ")}`);
    return;
  }
  const maps = resolve(values.maps ?? `${values.out}.maps`);
  const written = await buildSite(repo, out, { ...options, builds, maps });
  console.log(
    `site in ${values.out}: ${written.length} files; source maps in ${maps}; data at ${data.join(", ")}`,
  );
}

if (import.meta.main) await main();
