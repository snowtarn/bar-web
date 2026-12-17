// For development only: fills the dev server's content directory from BAR's own
// servers, which a page cannot fetch from directly (they send no CORS headers).
// A request under the prefix for a content file that is missing is fetched
// upstream, checked, stored under the content directory (where it stays, as if
// pr-downloader had fetched it) and then served as a local file.
//
// Upstream requests go one at a time with a pause between them, with Node's
// default user agent. Only BAR's layout is passed through: rapid versions,
// packages and pool files, maps (by the name the page gives as ?springname=)
// and replay files. Never deploy this publicly: it re-serves BAR's content.
import { createHash } from "node:crypto";
import { mkdir, rename, stat, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { gunzipSync } from "node:zlib";

const RAPID = "https://repos-cdn.beyondallreason.dev";
const MAP_FIND = "https://files-cdn.beyondallreason.dev/find";
const REPLAYS =
  "https://storage.uk.cloud.ovh.net/v1/AUTH_10286efc0d334efd917d476d7183232e/BAR/demos";
const GAME_REPO = "byar";

// What to fetch for one content path, and how to check it.
export interface Upstream {
  url: string;
  // md5 of the gunzipped body (pool files), or of the body (maps).
  gunzippedMd5?: string;
  md5?: string;
  // A map is found by name first: its URL and md5 come from BAR's file finder.
  mapName?: string;
  mapFile?: string;
  // An index that changes (versions.gz): fetched again once it is older than this.
  maxAgeMs?: number;
}

const VERSIONS_MAX_AGE_MS = 10 * 60 * 1000;

// The upstream of a content path ("pool/ab/cdef….gz"), or undefined if it is not
// part of BAR's layout. query: the request's search parameters.
export function upstreamOf(path: string, query: URLSearchParams): Upstream | undefined {
  let m = /^rapid\/repos-cdn\.beyondallreason\.dev\/([a-z-]+)\/versions\.gz$/.exec(path);
  if (m) return { url: `${RAPID}/${m[1]}/versions.gz`, maxAgeMs: VERSIONS_MAX_AGE_MS };
  m = /^packages\/([0-9a-f]{32})\.sdp$/.exec(path);
  if (m) return { url: `${RAPID}/${GAME_REPO}/packages/${m[1]}.sdp` };
  m = /^pool\/([0-9a-f]{2})\/([0-9a-f]{30})\.gz$/.exec(path);
  if (m) return { url: `${RAPID}/${GAME_REPO}/pool/${m[1]}/${m[2]}.gz`, gunzippedMd5: m[1] + m[2] };
  m = /^maps\/([^/]+\.sd[7z])$/.exec(path);
  const name = query.get("springname");
  if (m && name) return { url: mapFindUrl(name), mapName: name, mapFile: m[1] };
  m = /^demos\/([^/]+\.sdfz)$/.exec(path);
  if (m) return { url: `${REPLAYS}/${encodeURIComponent(m[1])}` };
  return undefined;
}

function mapFindUrl(name: string): string {
  return `${MAP_FIND}?category=map&springname=${encodeURIComponent(name)}`;
}

interface FoundMap {
  filename: string;
  md5: string;
  mirrors: string[];
}

// The finder's answer for a map, checked against the file name the page asked for.
function mapDownload(found: FoundMap[], upstream: Upstream): Upstream {
  const map = found.find((f) => f.filename === upstream.mapFile);
  if (!map?.mirrors[0])
    throw new Error(`BAR's file finder has no ${upstream.mapFile} for "${upstream.mapName}"`);
  return { url: map.mirrors[0], md5: map.md5 };
}

export function md5(bytes: Uint8Array): string {
  return createHash("md5").update(bytes).digest("hex");
}

// Throws if the body is not what its path or the finder promised.
export function checkBody(body: Uint8Array, expect: Upstream): void {
  if (expect.gunzippedMd5 && md5(gunzipSync(body)) !== expect.gunzippedMd5)
    throw new Error(`content does not match its hash ${expect.gunzippedMd5}`);
  if (expect.md5 && md5(body) !== expect.md5)
    throw new Error(`file does not match md5 ${expect.md5}`);
}

interface PassThroughOptions {
  pauseMs?: number;
  fetch?: typeof fetch;
  log?: (line: string) => void;
}

export interface PassThrough {
  // Makes sure the file for a request is present before it is served. Returns
  // false if the request is not one the pass-through handles.
  prepare(urlPath: string, query: URLSearchParams, file: string): Promise<boolean>;
  stats(): { requests: number; bytes: number };
}

// prefix: the URL path of the content directory ("/content/").
export function createPassThrough(prefix: string, options: PassThroughOptions = {}): PassThrough {
  const { pauseMs = 500, fetch: fetchFn = fetch, log = console.log } = options;
  const totals = { requests: 0, bytes: 0 };
  const inFlight = new Map<string, Promise<void>>();
  let queue: Promise<unknown> = Promise.resolve();

  // One upstream request at a time, with a pause after each.
  const fetchSequentially = (url: string): Promise<Uint8Array> => {
    const next = queue.then(async () => {
      try {
        const started = Date.now();
        const response = await fetchFn(url);
        if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
        const body = new Uint8Array(await response.arrayBuffer());
        totals.requests++;
        totals.bytes += body.length;
        log(`pass-through: ${url} ${body.length} B ${Date.now() - started} ms`);
        return body;
      } finally {
        await new Promise((resolve) => setTimeout(resolve, pauseMs));
      }
    });
    queue = next.catch(() => {});
    return next;
  };

  const download = async (upstream: Upstream, file: string) => {
    let target = upstream;
    if (upstream.mapName) {
      const found = JSON.parse(new TextDecoder().decode(await fetchSequentially(upstream.url)));
      target = mapDownload(found, upstream);
    }
    const body = await fetchSequentially(target.url);
    checkBody(body, target);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(`${file}.part`, body);
    await rename(`${file}.part`, file);
  };

  return {
    stats: () => ({ ...totals }),
    async prepare(urlPath, query, file) {
      if (!urlPath.startsWith(prefix)) return false;
      const upstream = upstreamOf(urlPath.slice(prefix.length), query);
      if (!upstream) return false;
      if (await isFresh(file, upstream.maxAgeMs)) return true;
      let pending = inFlight.get(file);
      if (!pending) {
        pending = download(upstream, file).finally(() => inFlight.delete(file));
        inFlight.set(file, pending);
      }
      await pending;
      return true;
    },
  };
}

async function isFresh(file: string, maxAgeMs?: number): Promise<boolean> {
  try {
    const info = await stat(file);
    return info.isFile() && (maxAgeMs === undefined || Date.now() - info.mtimeMs < maxAgeMs);
  } catch {
    return false;
  }
}
