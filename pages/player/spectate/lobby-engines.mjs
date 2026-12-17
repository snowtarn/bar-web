// The engine versions the lobby page runs, the default first. Battles on another version cannot
// be joined, and a room we open runs the default.

import { defaultEngine, engineVersions } from "../../shared/site-engines.mjs";

// `wanted` comes from the testers' engine= parameter. A dev server without site config falls back
// to its /manifest.json.
export async function lobbyEngines(site, here, fetchFn = globalThis.fetch, wanted = null) {
  const versions = engineVersions(site);
  const first = versions.includes(wanted) ? wanted : defaultEngine(site)?.version;
  if (first) return [first, ...versions.filter((version) => version !== first)];
  const response = await fetchFn(new URL("/manifest.json", here));
  if (!response.ok) throw new Error(`no engine to play with: /manifest.json ${response.status}`);
  return [(await response.json()).engineVersion];
}
