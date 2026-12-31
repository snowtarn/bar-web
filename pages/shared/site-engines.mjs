// The engines a site serves, one package per version, newest first. A replay or a battle plays
// only on its own engine version, a game of our own takes the site's default.

// Release tags (2026.09.03) part by part as numbers: < 0 when `a` is older.
export function compareVersions(a, b) {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

export const newestFirst = (versions) => [...versions].sort((a, b) => compareVersions(b, a));

export const siteEngines = (site) => site?.engine?.versions ?? [];

export const engineVersions = (site) => siteEngines(site).map((engine) => engine.version);

// engine.default, else the newest.
export const defaultEngine = (site) =>
  engineOf(site, site?.engine?.default) ?? siteEngines(site)[0] ?? null;

export const engineOf = (site, version) =>
  siteEngines(site).find((engine) => engine.version === version) ?? null;

// The build a page runs of a version: the light engine where the site has one, but for a player on
// BAR's lobby, who keeps the version's own. The light engine has BARb linked, so it is its own
// BARb build. `light` on a build: whether it is that one.
export function engineBuild(engine, { lobbyPlayer = false } = {}) {
  if (!engine?.light) return engine;
  const { light, ...own } = engine;
  return lobbyPlayer ? own : { version: engine.version, ...light, barb: light, light: true };
}

// `version` from the page's engine= parameter.
export const askedEngine = (site, version) =>
  version ? engineOf(site, version) : defaultEngine(site);
