// Gzip in a page: unpacked by the browser's DecompressionStream.

export async function gunzipStream(stream) {
  const unpacked = stream.pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(unpacked).arrayBuffer());
}

export const gunzip = (data) => gunzipStream(new Blob([data]).stream());

export async function fetchGunzipped(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return gunzipStream(response.body);
}

export async function gzipText(text) {
  const packed = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(packed).arrayBuffer());
}
