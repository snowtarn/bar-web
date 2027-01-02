// A recording on a web server: the
// manifest and every file by its own request; the browser undoes each file's
// Content-Encoding. Chunks ahead
// are fetched by the playback buffer, which keeps them in memory (buffered-source.ts);
// what it let go is read here again, from the browser's HTTP cache (recording files
// never change: their names are in a manifest with their hashes, and the storage
// serves them as immutable).
// A file the manifest lists is asked for with its hash in the URL's query, so
// that a cache never answers with another recording's file of the same name
// (every recording has a chunks/000000.bin.br).
import type { Manifest, ManifestFile } from "../format/manifest.ts";
import { readManifest } from "../format7/index-file.ts";
import type { FetchFn } from "./port-fetch.ts";
import type { FetchReport, Source } from "./source.ts";

export class FetchSource implements Source {
  readonly base: URL;
  requests = 0;
  private readonly hashes = new Map<string, string>(); // file -> its SHA-256, from the manifest
  private readonly asked = new Map<number, number>(); // requests in flight -> when started
  private readonly last = { name: null, ms: null, bytes: null, error: null } as {
    name: string | null;
    ms: number | null;
    bytes: number | null;
    error: string | null;
  };
  private failed = 0;
  private nextRequest = 0;

  private readonly fetchFn: FetchFn;

  constructor(base: string | URL, fetchFn: FetchFn = (url, init) => fetch(url, init)) {
    this.fetchFn = fetchFn;
    const url = new URL(base, globalThis.location?.href);
    this.base = url.pathname.endsWith("/") ? url : new URL(`${url.pathname}/`, url);
  }

  async manifest(): Promise<Manifest> {
    const m = readManifest(new TextDecoder().decode(await this.file("manifest.json")));
    for (const f of filesOf(m)) this.hashes.set(f.file, f.sha256);
    return m;
  }

  async file(name: string): Promise<Uint8Array> {
    const response = await this.fetch(name);
    return new Uint8Array(await response.arrayBuffer());
  }

  private async fetch(name: string): Promise<Response> {
    this.requests++;
    const id = this.nextRequest++;
    const started = performance.now();
    this.asked.set(id, started);
    try {
      const response = await this.fetchFn(this.url(name).href);
      if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
      this.answered(name, started, response);
      return response;
    } catch (error) {
      this.failed++;
      this.last.error = `${error instanceof Error ? error.message : error}`;
      throw error;
    } finally {
      this.asked.delete(id);
    }
  }

  private answered(name: string, started: number, response: Response): void {
    const length = response.headers.get("content-length");
    Object.assign(this.last, {
      name,
      ms: Math.round(performance.now() - started),
      bytes: length === null ? null : Number(length),
    });
  }

  report(): FetchReport {
    const now = performance.now();
    return {
      requests: this.requests,
      failed: this.failed,
      inFlight: this.asked.size,
      inFlightMs: Math.round(Math.max(0, ...[...this.asked.values()].map((t) => now - t))),
      lastName: this.last.name,
      lastMs: this.last.ms,
      lastBytes: this.last.bytes,
      lastError: this.last.error,
    };
  }

  // The file's URL, with its hash as the query when the manifest lists it.
  url(name: string): URL {
    const url = new URL(name, this.base);
    const hash = this.hashes.get(name);
    if (hash) url.search = `sha256=${hash}`;
    return url;
  }
}

function filesOf({ start, assets, heights, chunks }: Manifest): ManifestFile[] {
  return [
    start,
    ...(assets ? [assets] : []),
    heights.coarse,
    heights.full,
    ...chunks.flatMap((c) => [c.world, c]),
  ];
}
