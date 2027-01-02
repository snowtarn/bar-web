// The one definition of /site.json: its shape (FIELDS), the reader pages use, and the origins
// pages may fetch from (for own-address.mjs and site-policy.ts). Writers refuse unknown keys,
// a page treats an unreadable or refused configuration as {}.

import { compareVersions } from "./site-engines.mjs";

/**
 * @typedef {object} SiteEngineVersion
 * @property {string} version  the engine version: upstream's release tag (2026.09.03)
 * @property {string} build    where the engine's build is stored (a folder at the data host)
 * @property {string} manifest the engine page's manifest (a path on the site)
 * @property {{build: string, manifest: string}} [barb]  the engine build with BARb linked,
 *                             which a game against BARb loads instead
 * @property {{build: string, manifest: string}} [light]  the light engine of the version, which
 *                             every game but a player's on BAR's lobby runs (shared/site-engines.mjs)
 * @property {{build: string, manifest: string}} [recorder]  the engine with the recorder linked,
 *                             which the contribute page runs
 */

/**
 * @typedef {object} SiteEngine
 * @property {SiteEngineVersion[]} versions  one engine per supported version, newest first
 *                             (shared/site-engines.mjs picks one)
 * @property {string} [default] the version a game of our own runs, one of versions'
 *                             (engine/default-version.txt), absent: the newest
 * @property {string} index    the engine index: the mirrored replays the engine can run
 */

/**
 * @typedef {object} SitePages
 * @property {string} [watch]   the watch page (a path on the site)
 * @property {string} [engine]  the engine page (a path on the site)
 * @property {string} [skirmish]  the skirmish page (a path on the site)
 * @property {string} [online]  the BAR online page (a path on the site)
 * @property {string} [room]  a room by link's address prefix (a path on the site: /room, its /room/<id> answers the online page)
 * @property {string} [games]  the open games page: the listed rooms by link (a path on the site)
 * @property {string} [contribute]  the page where visitors record replays (a path on the site)
 */

/**
 * @typedef {object} SiteUsage
 * @property {string} [events]       where pages post their usage events (OTLP logs)
 * @property {string} [views]        where the landing page reads the counts of views (a path on the site)
 * @property {string} [webAnalytics] the Cloudflare Web Analytics site token
 */

/**
 * @typedef {object} SiteContribute
 * @property {string} api     where the contribute page asks for games (a path on the site)
 * @property {string} upload  the origin that takes the finished recordings
 */

/**
 * @typedef {object} SiteConfig
 * @property {number} version       SITE_CONFIG_VERSION
 * @property {string} [data]        the published data's base address (a folder): the site's
 *                                  first data source
 * @property {string[]} [fallbackData]  the site's other data sources (folders), in order
 *                                  (shared/data-sources.mjs)
 * @property {string} [home]        the landing page (a path on the site)
 * @property {SitePages} [pages]    the other pages, where a built site has them; absent: where
 *                                  the repository has them (shared/page-addresses.mjs)
 * @property {SiteEngine} [engine]  engine replays: on only when given
 * @property {string} [feedback]    where the feedback form posts: off when absent
 * @property {string} [conversions] where the pages ask for a replay to be converted (a path on
 *                                  the site): off when absent (shared/conversions.mjs)
 * @property {string} [replayEvents] where the watch page asks for a replay's events (a path on the
 *                                  site): no Events panel when absent (player/watch/replay-events.mjs)
 * @property {SiteContribute} [contribute]  visitors may record replays in their browser: no such
 *                                  page when absent (pages/contribute/)
 * @property {string} [finerModels] the folder of the Ultra quality's unit models (https): absent,
 *                                  the site's own /finer-models/ (shared/finer-models.mjs)
 * @property {string} [source]      where the site's source is published (https): the landing
 *                                  page's "Source" link; no link when absent
 * @property {SiteUsage} [usage]    usage statistics: off when absent
 * @property {string} [build]       the site build it serves (pages/site/site-build.ts)
 * @property {string} [release]     a hash of what the built site serves, so an open page can
 *                                  spot a newer release (ui/release-watch.mjs)
 */

export const SITE_CONFIG_PATH = "/site.json";
export const SITE_CONFIG_VERSION = 2;
// The id of the JSON script block a built site's pages carry the configuration in, so a page
// needs no request for it (pages/site/site-hints.ts).
export const INLINE_CONFIG_ID = "site-config";

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost"]);
const TOKEN = /^[0-9a-f]{32}$/;
const RELEASE = /^[A-Z2-7]{8}$/;
const BUILD = /^[0-9a-z]{5,12}-[A-Z2-7]{8}$/; // <commit>-<hash of the build's files>
const PLACEHOLDER = "https://site.invalid";
const ENGINE_VERSION = /^[0-9]+(\.[0-9]+)*$/; // upstream's release tags

function absolute(value, base) {
  try {
    return new URL(value, base);
  } catch {
    return null;
  }
}

// Each rule answers a value with why it is refused, or null.

// A path on the site itself (not one a parser would read as another host).
function sitePath(value) {
  if (typeof value !== "string" || !value.startsWith("/")) return "not a path on the site";
  return absolute(value, PLACEHOLDER)?.origin === PLACEHOLDER ? null : "not a path on the site";
}

// An address elsewhere: https, or http on this machine (for checks), without login or fragment.
function served(value) {
  const url = typeof value === "string" ? absolute(value) : null;
  if (!url) return "not an address";
  const local = url.protocol === "http:" && LOCAL_HOSTS.has(url.hostname);
  if (url.protocol !== "https:" && !local) return "not https";
  if (url.username || url.password || url.hash) return "a login or a fragment";
  return null;
}

// As `served`, and https without exception.
const https = (value) =>
  served(value) ?? (absolute(value).protocol === "https:" ? null : "not https");
const folder = (rule) => (value) => rule(value) ?? (value.endsWith("/") ? null : "not a folder");
const origin = (value) =>
  served(value) ?? (new URL(value).origin === value ? null : "not an origin");
const either = (a, b) => (value) => (a(value) === null ? null : b(value));
const token = (value) => (typeof value === "string" && TOKEN.test(value) ? null : "not a token");
const release = (value) =>
  typeof value === "string" && RELEASE.test(value) ? null : "not a release";
const build = (value) => (typeof value === "string" && BUILD.test(value) ? null : "not a build");
const version = (value) => (value === SITE_CONFIG_VERSION ? null : "not this version");
const engineVersion = (value) =>
  typeof value === "string" && ENGINE_VERSION.test(value) ? null : "not an engine version";

function list(rule) {
  return (value) => {
    if (!Array.isArray(value)) return "not a list";
    for (const [i, item] of value.entries()) {
      const problem = problemOf(rule, item);
      if (problem !== null) return { path: [String(i), ...problem.path], reason: problem.reason };
    }
    return null;
  };
}

function engineWithDefault(rule) {
  return (value) => {
    const problem = rule(value);
    if (problem !== null || value.default === undefined) return problem;
    return value.versions.some((engine) => engine.version === value.default)
      ? null
      : { path: ["default"], reason: "not one of the versions" };
  };
}

function newestFirstEngines(rule) {
  return (value) => {
    const problem = list(rule)(value);
    if (problem !== null) return problem;
    if (value.length === 0) return "no engine";
    for (let i = 1; i < value.length; i++)
      if (compareVersions(value[i - 1].version, value[i].version) <= 0)
        return { path: [String(i)], reason: "not newest first, or a version twice" };
    return null;
  };
}

function isObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// A field's rule answers a reason, an object's rule a {path, reason}.
function problemOf(rule, value) {
  const problem = rule(value);
  return typeof problem === "string" ? { path: [], reason: problem } : problem;
}

// An object with only these fields, each keeping its rule; `required` must be there.
function object(fields, required = []) {
  return (value) => {
    if (!isObject(value)) return "not an object";
    for (const key of required) if (!(key in value)) return { path: [key], reason: "missing" };
    for (const [key, field] of Object.entries(value)) {
      const rule = Object.hasOwn(fields, key) ? fields[key] : () => "not a field of site.json";
      const problem = problemOf(rule, field);
      if (problem !== null) return { path: [key, ...problem.path], reason: problem.reason };
    }
    return null;
  };
}

const ADDRESSES = {
  data: folder(served),
  fallbackData: folder(served),
  home: sitePath,
  "pages.watch": sitePath,
  "pages.engine": sitePath,
  "pages.skirmish": sitePath,
  "pages.online": sitePath,
  "pages.room": sitePath,
  "pages.games": sitePath,
  "pages.contribute": sitePath,
  "engine.build": folder(served),
  "engine.manifest": sitePath,
  "engine.index": served,
  "engine.barb.build": folder(served),
  "engine.barb.manifest": sitePath,
  "engine.light.build": folder(served),
  "engine.light.manifest": sitePath,
  "engine.recorder.build": folder(served),
  "engine.recorder.manifest": sitePath,
  feedback: either(sitePath, https),
  conversions: sitePath,
  replayEvents: sitePath,
  "contribute.api": sitePath,
  "contribute.upload": origin,
  finerModels: folder(served),
  source: https,
  "usage.events": either(sitePath, served),
  "usage.views": sitePath,
};

const FIELDS = object(
  {
    version,
    data: ADDRESSES.data,
    fallbackData: list(ADDRESSES.fallbackData),
    home: ADDRESSES.home,
    pages: object({
      watch: ADDRESSES["pages.watch"],
      engine: ADDRESSES["pages.engine"],
      skirmish: ADDRESSES["pages.skirmish"],
      online: ADDRESSES["pages.online"],
      room: ADDRESSES["pages.room"],
      games: ADDRESSES["pages.games"],
      contribute: ADDRESSES["pages.contribute"],
    }),
    engine: engineWithDefault(
      object(
        {
          default: engineVersion,
          versions: newestFirstEngines(
            object(
              {
                version: engineVersion,
                build: ADDRESSES["engine.build"],
                manifest: ADDRESSES["engine.manifest"],
                barb: object(
                  {
                    build: ADDRESSES["engine.barb.build"],
                    manifest: ADDRESSES["engine.barb.manifest"],
                  },
                  ["build", "manifest"],
                ),
                light: object(
                  {
                    build: ADDRESSES["engine.light.build"],
                    manifest: ADDRESSES["engine.light.manifest"],
                  },
                  ["build", "manifest"],
                ),
                recorder: object(
                  {
                    build: ADDRESSES["engine.recorder.build"],
                    manifest: ADDRESSES["engine.recorder.manifest"],
                  },
                  ["build", "manifest"],
                ),
              },
              ["version", "build", "manifest"],
            ),
          ),
          index: ADDRESSES["engine.index"],
        },
        ["versions", "index"],
      ),
    ),
    feedback: ADDRESSES.feedback,
    conversions: ADDRESSES.conversions,
    replayEvents: ADDRESSES.replayEvents,
    contribute: object(
      { api: ADDRESSES["contribute.api"], upload: ADDRESSES["contribute.upload"] },
      ["api", "upload"],
    ),
    finerModels: ADDRESSES.finerModels,
    source: ADDRESSES.source,
    usage: object({
      events: ADDRESSES["usage.events"],
      views: ADDRESSES["usage.views"],
      webAnalytics: token,
    }),
    build,
    release,
  },
  ["version"],
);

// Lets a writer refuse an address before it does any work.
export function checkedAddress(field, value) {
  const problem = ADDRESSES[field](value);
  if (problem !== null) throw new Error(`site.json: ${field}: ${problem}: ${value}`);
  return value;
}

export function siteConfigProblem(value) {
  const problem = problemOf(FIELDS, value);
  if (problem === null) return null;
  return problem.path.length > 0 ? `${problem.path.join(".")}: ${problem.reason}` : problem.reason;
}

export function checkedSiteConfig(fields) {
  const config = { version: SITE_CONFIG_VERSION, ...fields };
  const problem = siteConfigProblem(config);
  if (problem !== null) throw new Error(`site.json: ${problem}`);
  return config;
}

export function siteConfigText(fields) {
  return `${JSON.stringify(checkedSiteConfig(fields))}\n`;
}

function accepted(value) {
  const problem = siteConfigProblem(value);
  if (problem === null) return value;
  console.warn(`site.json refused: ${problem}`);
  return {};
}

async function fetchSite(here, fetchFn) {
  try {
    const response = await fetchFn(new URL(SITE_CONFIG_PATH, here));
    return response.ok ? accepted(await response.json()) : {};
  } catch {
    return {};
  }
}

// A settled promise of the page's data block, or undefined when the page has none.
function carried(doc) {
  const text = doc?.getElementById?.(INLINE_CONFIG_ID)?.textContent;
  if (text === undefined) return undefined;
  try {
    return Promise.resolve(accepted(JSON.parse(text)));
  } catch {
    return Promise.resolve({});
  }
}

const read = new Map(); // site.json's address -> the page's one reading of it

// The page's data block where a built site has one, else fetched once per page. Any other
// `fetchFn` (tests) reads every time.
export function readSite(here, fetchFn = globalThis.fetch, doc = globalThis.document) {
  if (fetchFn !== globalThis.fetch) return fetchSite(here, fetchFn);
  const address = new URL(SITE_CONFIG_PATH, here).href;
  if (!read.has(address)) read.set(address, carried(doc) ?? fetchSite(here, fetchFn));
  return read.get(address);
}

function engineBuilds(site) {
  const versions = Array.isArray(site?.engine?.versions) ? site.engine.versions : [];
  return versions.flatMap((engine) => [
    engine?.build,
    engine?.barb?.build,
    engine?.light?.build,
    engine?.recorder?.build,
  ]);
}

// The other origins a page may fetch from: data sources, engine builds, the engine index and the
// finer models.
// Paths and refused values name none.
export function namedOrigins(site) {
  const fallbacks = Array.isArray(site?.fallbackData) ? site.fallbackData : [];
  const engine = [...engineBuilds(site), site?.engine?.index];
  const named = [site?.data, ...fallbacks, ...engine, site?.finerModels];
  const origins = named.filter((value) => served(value) === null).map((v) => new URL(v).origin);
  return [...new Set(origins)];
}
