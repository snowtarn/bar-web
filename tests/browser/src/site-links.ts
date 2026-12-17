// A site's page addresses for a replay, made the way its landing page makes them
// (pages/shared/page-addresses.mjs) from the site's configuration (/site.json): the watch
// page for a recorded replay (found by its details file), the engine page for a mirrored one of the
// engine index; the check's own parameters added. Also the origins those pages may
// reach (the site's and its data's). For scripts/check-site.sh, on a local or a hosted site.
// CHECK_SITE_HEADERS (a JSON object, from the environment) is sent to the site's own
// origin only, as check-site.ts does: a host's login for automated checks.
// Usage: node src/site-links.ts <site URL> (--landing | --watch ID [--visitor] | --engine ID [--frames N] [--speed N] [--visitor] | --skirmish Q [--frames N])
//   --visitor: the page as a visitor opens it (the watch page without measure=1, the engine page
//   without sync checks and a frame limit); --skirmish: the skirmish page started at once with the
//   address's parameters Q ("default": none), reporting once the game played N frames
//   prints {"page": URL, "origins": [site, data, (Web Analytics' for the watch page with
//   the beacon)], "beacon": true when the watch page loads the beacon, "engineBuild": URL | null (the default engine's)}
import { parseArgs } from "node:util";
import { engineOffered } from "../../../pages/landing/addresses.mjs";
import { engineHref, pagesOf, watchHref } from "../../../pages/shared/page-addresses.mjs";
import { findRecorded } from "../../../pages/shared/replay-lookup.mjs";
import {
  namedOrigins,
  SITE_CONFIG_PATH,
  type SiteConfig,
  siteConfigProblem,
} from "../../../pages/shared/site-config.mjs";
import { defaultEngine } from "../../../pages/shared/site-engines.mjs";
import { LANDING_PAGE } from "../../../pages/site/site-config.ts";
import { SITE_PAGES } from "../../../pages/site/site-layout.ts";
import { WEB_ANALYTICS_ORIGINS } from "../../../pages/usage/web-analytics.mjs";
import { extraHeaders } from "./origins.ts";

// The landing page: the site's home (site.json), else where the repository has it.
const landingOf = (site: string, config: SiteConfig) =>
  new URL(config.home ?? LANDING_PAGE, site).href;

// The landing page as the list check opens it: with the engine replays too where the site
// offers them (the most replays, so the most pages to scroll through).
function landingPage(site: string, config: SiteConfig): string {
  const landing = landingOf(site, config);
  return engineOffered(config) ? `${landing}?all=1` : landing;
}

// The engine page on a mirrored replay, playing its first `frames` frames with sync checked
// (as a visitor opens it: without either).
export function enginePage(
  site: string,
  config: SiteConfig,
  id: string,
  frames: number,
  speed: number,
  visitor = false,
) {
  const pages = pagesOf(new URLSearchParams(), landingOf(site, config), config);
  const url = new URL(engineHref(id, pages));
  // A page that is a file (the repository's) names its replay as a parameter and has the
  // engine index named too; a built site's page takes it from the site.
  if (url.searchParams.has("replay")) url.searchParams.set("index", pages.engineIndex);
  if (!visitor) {
    url.searchParams.set("sync", "1");
    url.searchParams.set("frames", String(frames));
  }
  if (speed > 0) url.searchParams.set("speed", String(speed));
  return url.href;
}

// The watch page on a recorded replay, reporting when measured (unless as a visitor).
export function watchPage(site: string, config: SiteConfig, id: string, visitor = false) {
  const pages = pagesOf(new URLSearchParams(), landingOf(site, config), config);
  const url = new URL(watchHref(id, pages));
  if (!visitor) url.searchParams.set("measure", "1");
  return url.href;
}

// The skirmish page started at once (no setup card, and no start to place: the game chooses
// it) with the parameters of `query` ("default": none), reporting once the game has played
// `frames` frames.
export function skirmishPage(site: string, query: string, frames: number): string {
  const url = new URL(SITE_PAGES.skirmish.address, site);
  const params = new URLSearchParams(query === "default" ? "" : query);
  params.set("start", "1");
  params.set("autoready", "1");
  params.set("frames", String(frames));
  url.search = params.toString();
  return url.href;
}

// The origins the site's pages may reach: its own and those its site.json names (the data's,
// the engine build's and index's), and Web Analytics' two (pages/usage/web-analytics.mjs) when
// the site has its beacon (on the landing and watch pages only; `beacon`).
export function originsOf(site: string, config: SiteConfig, beacon = false): string[] {
  const analytics = beacon && config.usage?.webAnalytics ? WEB_ANALYTICS_ORIGINS : [];
  return [...new Set([new URL(site).origin, ...namedOrigins(config), ...analytics])];
}

async function fetchJson(url: string, headers: Record<string, string> = {}) {
  const response = await fetch(url, { headers: { "accept-encoding": "br", ...headers } });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response.json();
}

// Throws unless the site's engine index lists replay `id`.
async function requireEngineReplay(site: string, config: SiteConfig, id: string) {
  const pages = pagesOf(new URLSearchParams(), landingOf(site, config), config);
  const index = await fetchJson(pages.engineIndex);
  if (!index.replays.some((r: { id: string }) => r.id === id))
    throw new Error(`the engine index has no replay ${id}`);
}

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      watch: { type: "string" },
      engine: { type: "string" },
      skirmish: { type: "string" },
      frames: { type: "string", default: "3000" },
      speed: { type: "string", default: "0" },
      visitor: { type: "boolean", default: false },
      landing: { type: "boolean", default: false },
    },
  });
  const [site] = positionals;
  if (!site || (!values.watch && !values.engine && !values.landing && !values.skirmish))
    throw new Error(
      "usage: site-links.ts <site URL> (--landing | --watch ID [--visitor] | --engine ID [--frames N] [--speed N] [--visitor] | --skirmish Q [--frames N])",
    );
  const login = extraHeaders(process.env.CHECK_SITE_HEADERS) ?? {};
  const config: SiteConfig = await fetchJson(new URL(SITE_CONFIG_PATH, site).href, login);
  const problem = siteConfigProblem(config);
  if (problem !== null) throw new Error(`the site's site.json is refused: ${problem}`);
  let page: string;
  if (values.landing) {
    page = landingPage(site, config);
  } else if (values.skirmish) {
    page = skirmishPage(site, values.skirmish, Number(values.frames));
  } else if (values.engine) {
    page = enginePage(
      site,
      config,
      values.engine,
      Number(values.frames),
      Number(values.speed),
      values.visitor,
    );
    await requireEngineReplay(site, config, values.engine);
  } else {
    const pages = pagesOf(new URLSearchParams(), landingOf(site, config), config);
    const entry = await findRecorded(values.watch, pages);
    if (!entry) throw new Error(`the site has no recording of replay ${values.watch}`);
    page = watchPage(site, config, entry.id, values.visitor);
  }
  const beacon = Boolean((values.watch || values.landing) && config.usage?.webAnalytics);
  const report = {
    page,
    origins: originsOf(site, config, beacon),
    sources: [config.data, ...(config.fallbackData ?? [])].filter((s) => s !== undefined),
    beacon,
    engineBuild: defaultEngine(config)?.build ?? null,
  };
  console.log(JSON.stringify(report));
}

if (import.meta.main) await main();
