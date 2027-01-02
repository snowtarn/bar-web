// The site's configuration as a built site writes it (defined in pages/shared/site-config.mjs),
// its release, and the policies that worker and engine names are hashed with.
import { checkedAddress, type SiteConfig, siteConfigText } from "../shared/site-config.mjs";
import { ENGINE_SCRIPT } from "./engine-package.ts";
import { ENGINE_DIR, type SiteEngine } from "./engine-site.ts";
import { contentHash } from "./site-hash.ts";
import { builtPath, pageAddresses, START_PAGE } from "./site-layout.ts";
import { policyAt, policyText } from "./site-policy.ts";

// Usage statistics (pages/usage/config.mjs). The Web Analytics token alone gives the beacon
// without the page's own events.
export interface UsageOptions {
  events?: string;
  views?: string;
  webAnalytics?: string;
}

// The mirrored replays the engine page can run, under the data.
export const ENGINE_INDEX = "replays/engine.json";

function usageFields({ events, views, webAnalytics }: UsageOptions) {
  const usage = {
    ...(events ? { events } : {}),
    ...(views ? { views } : {}),
    ...(webAnalytics ? { webAnalytics } : {}),
  };
  return Object.keys(usage).length > 0 ? { usage } : {};
}

export interface SiteFields {
  data: string;
  fallbackData?: string[]; // asked in order for what `data` lacks
  usage?: UsageOptions;
  engine?: SiteEngine; // also adds the engine index, which switches the engine offers on
  feedback?: string; // a path on the site, or https
  conversions?: string; // where replays are asked to be converted (a path on the site)
  replayEvents?: string; // where a replay's events are asked for (a path on the site)
  contribute?: { api: string; upload: string }; // the contribute page's API and the recordings' host
  finerModels?: string; // the folder of the Ultra quality's unit models, when not the site's own
  source?: string; // the landing page's "Source" link (https)
  online?: boolean; // the site has the lobby
  build?: string;
  release?: string;
}

export function siteConfig(fields: SiteFields): string {
  const { data, fallbackData = [], usage = {}, engine, online = false } = fields;
  const { feedback, conversions, replayEvents, contribute, finerModels, source } = fields;
  const { build, release } = fields;
  const index = engine ? new URL(ENGINE_INDEX, checkedAddress("data", data)).href : undefined;
  return siteConfigText({
    data,
    ...(fallbackData.length > 0 ? { fallbackData } : {}),
    ...(build === undefined ? {} : { build }),
    home: START_PAGE,
    pages: pageAddresses(online, contribute !== undefined),
    ...(engine && index ? { engine: { ...engine, index } } : {}),
    ...(feedback === undefined ? {} : { feedback }),
    ...(conversions === undefined ? {} : { conversions }),
    ...(replayEvents === undefined ? {} : { replayEvents }),
    ...(contribute === undefined ? {} : { contribute }),
    ...(finerModels === undefined ? {} : { finerModels }),
    ...(source === undefined ? {} : { source }),
    ...usageFields(usage),
    ...(release === undefined ? {} : { release }),
  });
}

// A hash of the files and the configuration, so any change to what a visitor gets gives another
// release.
export function releaseOf(files: Map<string, Uint8Array>, config: string): string {
  const lines = [...files]
    .map(([path, bytes]) => `${path} ${contentHash(bytes)}`)
    .sort()
    .join("\n");
  return contentHash(`${lines}\n${config}`);
}

// The policy of the worker's built path, which its name is hashed with (SiteBundler).
export const workerPolicy = (config: string) => (path: string) =>
  policyText(policyAt(`/${builtPath(path)}`, JSON.parse(config) as SiteConfig));

// The engine folder's name is not in the policy, so it can be hashed with it.
export const enginePolicy = (config: string) =>
  policyText(policyAt(`/${ENGINE_DIR}/${ENGINE_SCRIPT}`, JSON.parse(config) as SiteConfig));
