// A data host's files that a local data host does not have, asked of the data host it stands
// in for (serve.ts --upstream): a built site served on this machine then reads the published
// game content and lists through a local origin with CORS for the site's origin only, as
// the bucket's, with no change to the real host's CORS. A file the data host keeps for good
// (Cache-Control immutable: content by hash, maps, recordings) is stored in the cache folder
// and served from there from then on; any other answer (the lists) is passed on as it came.
// A file stored with an encoding (*.br) is asked for in that encoding and kept as stored.
import { existsSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { get as httpGet, type IncomingHttpHeaders } from "node:http";
import { get as httpsGet } from "node:https";
import { dirname } from "node:path";

export interface Fetched {
  status: number;
  headers: IncomingHttpHeaders;
  body: Buffer;
}

// One GET of `url`, its body as it came (nothing decoded).
export type RawFetch = (url: string, acceptEncoding: string) => Promise<Fetched>;

const rawFetch: RawFetch = (url, acceptEncoding) =>
  new Promise((resolve, reject) => {
    const get = url.startsWith("https:") ? httpsGet : httpGet;
    // the zone refuses requests without a user agent
    const headers = { "accept-encoding": acceptEncoding, "user-agent": "bar-web-check/1" };
    get(url, { headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () =>
        resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }),
      );
      res.on("error", reject);
    }).on("error", reject);
  });

const TRIES = 4;
const PAUSE_MS = 1000;

// `fetch` with further tries: a request without an answer says something about the line, not
// about the site being checked.
export function patient(fetch: RawFetch, pauseMs = PAUSE_MS): RawFetch {
  const ask = async (url: string, encoding: string, left: number): Promise<Fetched> => {
    try {
      return await fetch(url, encoding);
    } catch (error) {
      if (left === 0) throw error;
      await new Promise((resolve) => setTimeout(resolve, pauseMs));
      return ask(url, encoding, left - 1);
    }
  };
  return (url, encoding) => ask(url, encoding, TRIES - 1);
}

// What the local server sends for a path it does not have: the cached file to serve, or the
// data host's answer to pass on.
export type UpstreamAnswer =
  | { kind: "file"; file: string }
  | { kind: "answer"; status: number; headers: Record<string, string>; body: Buffer };

// The headers of a passed-on answer that the page may see.
const PASSED_HEADERS = ["content-type", "cache-control", "content-encoding", "etag"];

const keptForGood = (cacheControl: string | undefined) => /\bimmutable\b/.test(cacheControl ?? "");

export class Upstream {
  private readonly pending = new Map<string, Promise<UpstreamAnswer>>();
  private readonly base: string;
  readonly cached: (pathname: string) => string;
  private readonly fetch: RawFetch;

  // `base`: the data host's address (ending in /); `cached(pathname)`: where a kept file goes.
  constructor(
    base: string,
    cached: (pathname: string) => string,
    fetch: RawFetch = patient(rawFetch),
  ) {
    this.base = base;
    this.cached = cached;
    this.fetch = fetch;
  }

  // The answer for `pathname` (with the request's `encoding`: the stored one of a *.br file, else
  // none), asked of the data host once at a time per path.
  answer(pathname: string, encoding?: string): Promise<UpstreamAnswer> {
    const file = this.cached(pathname);
    if (existsSync(file)) return Promise.resolve({ kind: "file", file });
    let answer = this.pending.get(pathname);
    if (!answer) {
      answer = this.fetched(pathname, encoding).finally(() => this.pending.delete(pathname));
      this.pending.set(pathname, answer);
    }
    return answer;
  }

  private async fetched(pathname: string, encoding?: string): Promise<UpstreamAnswer> {
    const url = new URL(pathname.replace(/^\//, ""), this.base).href;
    const got = await this.fetch(url, encoding ?? "identity");
    if (got.status === 200 && keptForGood(got.headers["cache-control"] as string | undefined)) {
      const file = this.cached(pathname);
      store(file, got.body);
      return { kind: "file", file };
    }
    return { kind: "answer", status: got.status, headers: passed(got.headers), body: got.body };
  }
}

function passed(headers: IncomingHttpHeaders): Record<string, string> {
  return Object.fromEntries(
    PASSED_HEADERS.flatMap((name) => {
      const value = headers[name];
      return typeof value === "string" ? [[name, value]] : [];
    }),
  );
}

// Writes `bytes` to `file` whole or not at all (a reader never sees half a file).
function store(file: string, bytes: Buffer) {
  mkdirSync(dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.part`;
  writeFileSync(temporary, bytes);
  renameSync(temporary, file);
}
