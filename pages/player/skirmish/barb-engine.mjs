// Which engine build has BARb linked, and which build a game runs.

// The BARb engine's manifest: the address's `barbmanifest=`, else the site's, else the dev
// server's root one. null when the site has none.
export function barbManifestOf(param, site, engine) {
  if (param) return param;
  if (site.engine) return engine?.barb?.manifest ?? null;
  return "/manifest-barb.json";
}

// Whether the site config settles if a BARb build exists, so nothing needs fetching to know.
export const barbListed = (param, site) => !param && Boolean(site.engine);

// The BARb build whenever it exists, since any later game, also a server's or a friend's room,
// may ask for BARb. The plain build plays only games without BARb.
export function gameEngine({ barb, barbManifest, manifest, withBarb }) {
  if (barb) return barbManifest;
  if (withBarb) throw new Error("this site has no engine with BARb");
  return manifest;
}
