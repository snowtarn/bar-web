// A map archive's files read over HTTP from an extracted copy (scripts/lib.sh
// extracted_map: the files as the archive has them, and files.txt listing them):
// for drawing a dumped frame with the map's own rocks and ground textures
// without an engine. Nothing of the map is stored with the tests.

async function download(fetchFn, url) {
  const response = await fetchFn(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

// A function from a path in the map (any case, as the engine's file system takes
// it) to the file's bytes, or null if the map has no such file.
export async function mapFiles(base, fetchFn = fetch) {
  const listing = new TextDecoder().decode(await download(fetchFn, `${base}/files.txt`));
  const byName = new Map(
    listing
      .split("\n")
      .filter((line) => line !== "")
      .map((path) => [path.toLowerCase(), path]),
  );
  return async (path) => {
    const stored = byName.get(path.toLowerCase());
    return stored
      ? download(fetchFn, `${base}/${stored.split("/").map(encodeURIComponent).join("/")}`)
      : null;
  };
}

// The first reader's file that exists: the game's, else the map's (as the engine's
// file system has both).
export function firstFound(...readers) {
  return async (path, options) => {
    for (const read of readers) {
      const bytes = await read(path, options);
      if (bytes) return bytes;
    }
    return null;
  };
}
