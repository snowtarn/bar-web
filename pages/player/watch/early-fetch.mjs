// The recording's first files (manifest, header, the map's coarse heights, first chunk, minimap),
// fetched as soon as the HTML is read so the decoder finds them in the HTTP cache; URLs as the
// decoder uses (renderer/ts/stream FetchSource).

import { parseTime } from "../ui/share-link.mjs";
import { leaveEarly } from "./early-files.mjs";
import { readLinkAddresses } from "./link-addresses.mjs";

export function chunkAt(manifest, frame) {
  let found = manifest.chunks[0];
  for (const c of manifest.chunks) if (c.firstFrame <= frame) found = c;
  return found;
}

export function earlyFiles(manifest, rec, params) {
  const frame = parseTime(params.get("t")) ?? manifest.frames.first;
  const chunk = chunkAt(manifest, frame);
  const at = (file) => {
    const url = new URL(file.file, rec);
    url.search = `sha256=${file.sha256}`;
    return url.href;
  };
  const coarse = manifest.heights?.coarse;
  return [at(manifest.header), ...(coarse ? [at(coarse)] : []), ...(chunk ? [at(chunk)] : [])];
}

const read = (response) => (response.ok ? response.blob() : null);
const bytesOf = async (response) =>
  response.ok ? new Uint8Array(await response.arrayBuffer()) : null;

const minimapOf = async (url, fetchFn) => {
  const bytes = await bytesOf(await fetchFn(url));
  return bytes ? { url, bytes } : null;
};

// Failures and refused addresses are left to the page.
export async function fetchEarly(params, base, fetchFn = fetch) {
  const reading = readLinkAddresses(base, fetchFn).catch(() => null);
  const minimapFile = reading.then((a) => (a?.minimap ? minimapOf(a.minimap, fetchFn) : null));
  leaveEarly("minimap", minimapFile); // the page takes it (watch.mjs)
  const addresses = await reading;
  if (!addresses) return [];
  const { rec } = addresses;
  const jobs = [minimapFile];
  try {
    const manifest = await (await fetchFn(new URL("manifest.json", rec))).json();
    jobs.push(...earlyFiles(manifest, rec, params).map((url) => fetchFn(url).then(read)));
  } catch {
    // the page reports what fails when it asks itself
  }
  return Promise.allSettled(jobs);
}
