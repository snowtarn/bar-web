// The content security policy of a built site and the hardening headers beside it (docs/site.md,
// "Content security policy and other headers"). Every other origin is named exactly.
import { DEFAULT_RELAY, LIVE_CONTENT } from "../shared/online-use.mjs";
import { namedOrigins, type SiteConfig } from "../shared/site-config.mjs";
import { BEACON, BEACON_REPORTS } from "../usage/web-analytics.mjs";
import { CODE, type PageName, SITE_PAGES } from "./site-layout.ts";

export type PageKind =
  | "landing"
  | "watch"
  | "engine"
  | "online"
  | "embed"
  | "embedSkirmish"
  | "contribute";
type Directives = Record<string, string[]>;

const SELF = "'self'";
const NONE = "'none'";
// WebAssembly compilation without JavaScript's eval (CSP Level 3).
const WASM = "'wasm-unsafe-eval'";

// The skirmish page runs the engine too, so its paths share the engine page's policy.
export const PAGE_PATHS: Record<PageKind, string[]> = {
  landing: [SITE_PAGES.landing.address, `/${CODE}/landing/*`],
  watch: [SITE_PAGES.watch.address, `${SITE_PAGES.watch.address}/*`, `/${CODE}/player/watch/*`],
  engine: [
    SITE_PAGES.engine.address,
    `${SITE_PAGES.engine.address}/*`,
    `/${CODE}/player/viewer/*`,
    `/${CODE}/player/replay/*`,
    SITE_PAGES.skirmish.address,
    `/${CODE}/player/skirmish/*`,
    "/engine/*",
  ],
  online: [
    SITE_PAGES.online.address,
    SITE_PAGES.room.address,
    `${SITE_PAGES.room.address}/*`,
    SITE_PAGES.games.address,
    `/${CODE}/player/spectate/*`,
  ],
  embed: [SITE_PAGES.embed.address, `/${CODE}/player/embed/*`],
  embedSkirmish: [SITE_PAGES.embedSkirmish.address, `/${CODE}/player/embed-skirmish/*`],
  contribute: [SITE_PAGES.contribute.address, `/${CODE}/contribute/*`],
};

// The pages at a kind's addresses.
export const KIND_PAGES: Record<PageKind, PageName[]> = {
  landing: ["landing"],
  watch: ["watch"],
  engine: ["engine", "skirmish"],
  online: ["online", "room", "games"],
  embed: ["embed"],
  embedSkirmish: ["embedSkirmish"],
  contribute: ["contribute"],
};

// The pages that any website may frame.
const EMBED_KINDS: PageKind[] = ["embed", "embedSkirmish"];

// BAR online uses the hosted relay (tools/bar-relay) and bar-live, or the bridge and gateway on
// the user's own machine (tools/bar-net). Only loopback is named: an https page may reach it as
// potentially trustworthy, and nothing else of the user's network is exposed.
const LOOPBACK_HTTP = ["http://localhost:*", "http://127.0.0.1:*"];
const LOOPBACK_WS = ["ws://localhost:*", "ws://127.0.0.1:*"];
const RELAY = [DEFAULT_RELAY, DEFAULT_RELAY.replace(/^https:/, "wss:")];
const LIVE = new URL(LIVE_CONTENT).origin;

function online(kind: PageKind, site: SiteConfig): string[] {
  if (site.pages?.online === undefined) return [];
  if (kind === "online") return [...RELAY, LIVE, ...LOOPBACK_HTTP, ...LOOPBACK_WS];
  if (kind === "engine") return [RELAY[1] as string, LIVE, ...LOOPBACK_HTTP, ...LOOPBACK_WS];
  return [];
}

// The embedded pages are for any website's page. The online page frames the engine pages
// (player/spectate/game-frame.mjs). No other page is framed.
function frames(kind: PageKind, site: SiteConfig): Directives {
  if (EMBED_KINDS.includes(kind)) return { "frame-ancestors": ["*"] };
  if (site.pages?.online === undefined) return {};
  if (kind === "online") return { "frame-src": [SELF] };
  if (kind === "engine") return { "frame-ancestors": [SELF] };
  return {};
}

const UNUSED_FEATURES = [
  "accelerometer",
  "camera",
  "display-capture",
  "geolocation",
  "gyroscope",
  "hid",
  "idle-detection",
  "magnetometer",
  "microphone",
  "midi",
  "payment",
  "publickey-credentials-get",
  "serial",
  "usb",
  "xr-spatial-tracking",
];

export const HARDENING = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": UNUSED_FEATURES.map((feature) => `${feature}=()`).join(", "),
};

const originOf = (address: string | undefined) =>
  address !== undefined && /^https?:/.test(address) ? [new URL(address).origin] : [];

// What the embedded player knows of the site: where the games' files are, and nothing that leads to
// the site's other pages or tells anyone anything.
export function embedConfig({
  version,
  data,
  fallbackData,
  finerModels,
  build,
  release,
}: SiteConfig): SiteConfig {
  return { version, data, fallbackData, finerModels, build, release };
}

// What a page of this kind knows of the site. The embedded skirmish has the engine too.
export function configOf(kind: PageKind | undefined, site: SiteConfig): SiteConfig {
  if (!kind || !EMBED_KINDS.includes(kind)) return site;
  const { engine } = site;
  return { ...embedConfig(site), ...(kind === "embedSkirmish" && engine ? { engine } : {}) };
}

function postOrigins(site: SiteConfig): string[] {
  return [...originOf(site.feedback), ...originOf(site.usage?.events)];
}

// Where the contribute page sends its recordings.
const uploads = (kind: PageKind, site: SiteConfig) =>
  kind === "contribute" && site.contribute ? [site.contribute.upload] : [];

function beacon(kind: PageKind, site: SiteConfig) {
  const on = (kind === "landing" || kind === "watch") && site.usage?.webAnalytics !== undefined;
  return on ? { script: [new URL(BEACON).origin], connect: [BEACON_REPORTS] } : null;
}

// Music tracks read from the game's files play from blob: addresses (player/sound/music-player.mjs).
const BLOB = "blob:";
const playsMusic = (kind: PageKind) => ["watch", "engine", ...EMBED_KINDS].includes(kind);

// Map thumbnails from the data hosts. Play is of the engine kind.
const showsThumbs = (kind: PageKind) =>
  ["landing", "engine", "online", "embedSkirmish"].includes(kind);

const runsEngine = (kind: PageKind, site: SiteConfig) =>
  ["engine", "embedSkirmish", "contribute"].includes(kind) && site.engine !== undefined;

export function basePolicy(): Directives {
  return {
    "default-src": [NONE],
    "style-src": [SELF],
    "img-src": [SELF],
    "base-uri": [NONE],
    "form-action": [SELF],
    "frame-ancestors": [NONE],
  };
}

// `inline`: the hashes of the page's inline scripts (page-html.ts inlineScriptHashes).
export function pagePolicy(kind: PageKind, config: SiteConfig, inline: string[] = []): Directives {
  const site = configOf(kind, config);
  const fetched = [SELF, ...namedOrigins(site)];
  const analytics = beacon(kind, site);
  return {
    ...basePolicy(),
    "script-src": [
      SELF,
      ...inline,
      ...(runsEngine(kind, site) ? [WASM] : []),
      ...(analytics?.script ?? []),
    ],
    ...(kind === "landing" ? {} : { "worker-src": [SELF] }),
    "connect-src": unique([
      ...fetched,
      ...postOrigins(site),
      ...(analytics?.connect ?? []),
      ...online(kind, site),
      ...uploads(kind, site),
    ]),
    ...frames(kind, site),
    ...(showsThumbs(kind) ? { "img-src": fetched } : {}),
    ...(kind === "watch" ? { "manifest-src": [SELF] } : {}),
    ...(playsMusic(kind) ? { "media-src": [BLOB] } : {}),
  };
}

const unique = (values: string[]) => [...new Set(values)];

function matches(paths: string[], path: string): boolean {
  return paths.some((pattern) => {
    const parts = pattern.split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"));
    return new RegExp(`^${parts.join(".*")}$`).test(path);
  });
}

// The last matching page wins, as the header file's rules apply.
export function policyAt(path: string, site: SiteConfig): Directives {
  const kinds = Object.keys(PAGE_PATHS) as PageKind[];
  const kind = kinds.findLast((k) => matches(PAGE_PATHS[k], path));
  return kind === undefined ? basePolicy() : pagePolicy(kind, site);
}

export function policyText(policy: Directives): string {
  return Object.entries(policy)
    .map(([name, sources]) => `${name} ${sources.join(" ")}`)
    .join("; ");
}
