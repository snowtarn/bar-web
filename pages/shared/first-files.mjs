// The files a recording's first picture needs after its manifest, at the URLs the decoder asks
// for them (renderer/ts/stream FetchSource: the hash as the query), so that fetching them ahead
// fills the HTTP cache it reads: the start file, the map's coarse heights, the chunk at
// `frame` with its world file, and the assets list (asked for without a hash). Made from the manifest, which a
// migration keeps true, not from a details file written at upload.

export const chunkAt = (manifest, frame) =>
  manifest.chunks.findLast((c) => c.firstFrame <= frame) ?? manifest.chunks[0];

// What is read together for the picture at `frame`: the chunk and the world file it shares.
function chunkFiles(manifest, frame) {
  const chunk = chunkAt(manifest, frame);
  return chunk ? [manifest.worlds[chunk.world], chunk] : [];
}

// `rec`: the recording's folder URL, ending in "/".
export function firstFiles(manifest, rec, frame = manifest.frames.first) {
  const hashed = (file) => {
    const url = new URL(file.file, rec);
    url.search = `sha256=${file.sha256}`;
    return { url: url.href, bytes: file.bytes };
  };
  const files = [manifest.start, manifest.heights.coarse, ...chunkFiles(manifest, frame)];
  return [
    ...files.map(hashed),
    ...(manifest.assets
      ? [{ url: new URL(manifest.assets.file, rec).href, bytes: manifest.assets.bytes }]
      : []),
  ];
}
