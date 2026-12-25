// Gzip in a page: unpacked by the browser's DecompressionStream.

export async function gunzipStream(stream) {
  const unpacked = stream.pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(unpacked).arrayBuffer());
}

export const gunzip = (data) => gunzipStream(new Blob([data]).stream());

async function isGzip(blob) {
  const [a, b] = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
  return a === 0x1f && b === 0x8b;
}

// A pool file's content: the pool has it gzipped, a pack (bundles.mjs) unpacked. No game file is
// a gzip file itself (the packs' maker refuses one).
export async function poolContent(data) {
  const blob = new Blob([data]);
  return (await isGzip(blob)) ? gunzip(blob) : new Uint8Array(await blob.arrayBuffer());
}

export async function fetchGunzipped(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return gunzipStream(response.body);
}

export async function gzipText(text) {
  const packed = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(packed).arrayBuffer());
}
