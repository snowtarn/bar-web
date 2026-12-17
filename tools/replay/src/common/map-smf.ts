// The map's SMF file among an asset list's files: the "map" group also holds the map
// archive's mapinfo.lua, which sorts before it.
export function mapSmf<F extends { path: string; group: string }>(files: F[]): F | undefined {
  return files.find((f) => f.group === "map" && f.path.endsWith(".smf"));
}
