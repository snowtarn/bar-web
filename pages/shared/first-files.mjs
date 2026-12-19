// The files a recording's first picture needs after its manifest, at the URLs the decoder asks
// for them (renderer/ts/stream FetchSource: the hash as the query), so that fetching them ahead
// fills the HTTP cache it reads: the header, the map's coarse heights, the chunk at `frame` with
// its terrain, and the assets list (asked for without a hash). Made from the manifest, which a
// migration keeps true, not from a details file written at upload.

export function chunkAt(manifest, frame) {
  let found = manifest.chunks[0];
  for (const c of manifest.chunks) if (c.firstFrame <= frame) found = c;
  return found;
}

// `rec`: the recording's folder URL, ending in "/".
export function firstFiles(manifest, rec, frame = manifest.frames.first) {
  const hashed = (file) => {
    const url = new URL(file.file, rec);
    url.search = `sha256=${file.sha256}`;
    return { url: url.href, bytes: file.bytes };
  };
  const chunk = chunkAt(manifest, frame);
  const terrain = chunk?.tracks?.terrain;
  const coarse = manifest.heights?.coarse;
  return [
    hashed(manifest.header),
    ...(coarse ? [hashed(coarse)] : []),
    ...(chunk ? [hashed(chunk)] : []),
    ...(terrain ? [hashed(terrain)] : []),
    ...(manifest.assets
      ? [{ url: new URL(manifest.assets.file, rec).href, bytes: manifest.assets.bytes }]
      : []),
  ];
}
