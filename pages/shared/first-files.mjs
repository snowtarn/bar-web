// The files a recording's first picture needs after its manifest, at the URLs the decoder asks
// for them (renderer/ts/stream FetchSource: the hash as the query), so that fetching them ahead
// fills the HTTP cache it reads: the header, the map's coarse heights, the chunk at `frame` with
// its terrain, and the assets list (asked for without a hash). Made from the manifest, which a
// migration keeps true, not from a details file written at upload.

export const chunkAt = (manifest, frame) =>
  manifest.chunks.findLast((c) => c.firstFrame <= frame) ?? manifest.chunks[0];

// What is read together for the picture at `frame`: format 7 has a world file beside the chunk, which
// several share, format 6 a terrain file of the chunk's own.
function chunkFiles(manifest, frame) {
  const chunk = chunkAt(manifest, frame);
  return [manifest.worlds?.[chunk?.world], chunk, chunk?.tracks?.terrain].filter(Boolean);
}

// `rec`: the recording's folder URL, ending in "/".
export function firstFiles(manifest, rec, frame = manifest.frames.first) {
  const hashed = (file) => {
    const url = new URL(file.file, rec);
    url.search = `sha256=${file.sha256}`;
    return { url: url.href, bytes: file.bytes };
  };
  const coarse = manifest.heights?.coarse;
  return [
    hashed(manifest.header ?? manifest.start),
    ...(coarse ? [hashed(coarse)] : []),
    ...chunkFiles(manifest, frame).map(hashed),
    ...(manifest.assets
      ? [{ url: new URL(manifest.assets.file, rec).href, bytes: manifest.assets.bytes }]
      : []),
  ];
}
