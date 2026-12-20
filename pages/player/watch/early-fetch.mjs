// The recording's first files (manifest, then shared/first-files.mjs's, and the minimap),
// fetched as soon as the HTML is read so the decoder finds them in the HTTP cache; URLs as the
// decoder uses (renderer/ts/stream FetchSource).

import { firstFiles } from "../../shared/first-files.mjs";
import { parseTime } from "../../shared/link-time.mjs";
import { leaveEarly } from "./early-files.mjs";
import { readLinkAddresses } from "./link-addresses.mjs";

// The URLs to fetch after the manifest, from a share link's time (t=) or the start.
export function earlyFiles(manifest, rec, params) {
  const frame = parseTime(params.get("t")) ?? manifest.frames.first;
  return firstFiles(manifest, rec, frame).map((f) => f.url);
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
