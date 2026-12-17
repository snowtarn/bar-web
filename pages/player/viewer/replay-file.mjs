// The replay file's bytes on the page, for chat and cameras (player/data/replay-messages.mjs). The
// engine's worker does not hand its copy back, so the page reads it where the worker found it:
// a local replay's /demo mount, or a link's demos/<file name> from the source. Gunzipped, or null.

import { gunzip } from "../data/gzip.mjs";
import { resolvedManifest } from "../replay/mounts.mjs";
import { demoPath } from "../replay/replay-content.mjs";
import { requestInfo } from "../replay/replay-link.mjs";
import { directoryAt, entryUrl, fileListSource, folderSource } from "../replay/sources.mjs";
import { storeFetch } from "../replay/store-fetch.mjs";

// The URL of the demo a manifest mounts (scripts/browser-replay.sh), by the worker's own rule
// (player/replay/mounts.mjs); rule: {here, origins}.
export function manifestDemoUrl(manifest, manifestUrl, rule) {
  if (!manifest.demoFile) return null;
  const [, mount, ...rest] = manifest.demoFile.split("/");
  const files = manifest.mounts?.[`/${mount}`] ?? [];
  const mounts = { [`/${mount}`]: files.filter((f) => f.path === rest.join("/")) };
  const [entry] = resolvedManifest({ mounts }, manifestUrl, rule).mounts[`/${mount}`];
  return entry?.url ?? null;
}

async function fetchBytes(url, fetchFn = fetch) {
  const response = await fetchFn(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

async function fromManifest(manifestUrl, origins) {
  const manifest = await (await fetch(manifestUrl)).json();
  const url = manifestDemoUrl(manifest, manifestUrl, { here: location.href, origins });
  return url ? fetchBytes(url) : null;
}

async function sourceOf(spec) {
  if (spec.kind === "folder") return folderSource(spec.handle);
  if (spec.kind === "files") return fileListSource(spec.files);
  if (spec.kind === "opfs")
    return folderSource(await directoryAt(await navigator.storage.getDirectory(), spec.path));
  return null;
}

async function fromLink(request) {
  const info = await requestInfo(request);
  const entry = { path: demoPath(info) };
  const spec = request.source;
  if (spec.kind === "http") return fetchBytes(entryUrl(spec.base, entry), storeFetch(spec));
  const source = await sourceOf(spec);
  if (!source) return null;
  const [file] = await source.files([entry]);
  return new Uint8Array(await file.arrayBuffer());
}

export async function replayFileBytes(manifestUrl, request) {
  const packed = request.replay
    ? await fromLink(request)
    : await fromManifest(manifestUrl, request.origins);
  return packed ? gunzip(packed) : null;
}
