// Serves one directory over HTTP with the headers that make a page cross-origin
// isolated (unless asked not to: a page that must work without them).
// Precompressed files (a recorded stream's chunks, named with their hashes in a
// manifest) may be cached for good, as the storage will serve them.
// With `storage`, also as a storage or CDN would serve the rest (storage-like.ts),
// optionally through a link of limited speed, with a log of every answer.
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, join, normalize } from "node:path";
import { Readable, type Transform } from "node:stream";
import { createBrotliDecompress, createGzip, createZstdDecompress } from "node:zlib";
import { defaultSiteConfig, wantsDefaultConfig } from "../../../pages/site/site-config.ts";
import { type HeaderRule, headersFor } from "../../../pages/site/site-headers.ts";
import {
  parseRedirects,
  type RedirectRule,
  redirectFor,
} from "../../../pages/site/site-redirects.ts";
import type { ContributeStandIn } from "./contribute-stand-in.ts";
import { type DebugLimits, DebugLog } from "./debug-log.ts";
import { EventsStandIn } from "./events-stand-in.ts";
import { Feedback, type FeedbackOptions } from "./feedback.ts";
import { LoginStandIn } from "./login-stand-in.ts";
import type { PassThrough } from "./pass-through.ts";
import {
  acceptsBrotli,
  acceptsEncoding,
  brotliOf,
  compressible,
  type Served,
  storageCacheControl,
  type Throttle,
} from "./storage-like.ts";
import type { Upstream, UpstreamAnswer } from "./upstream.ts";

const ISOLATION_HEADERS = {
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-embedder-policy": "require-corp",
  "cross-origin-resource-policy": "same-origin",
  "cache-control": "no-store",
};

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".wasm": "application/wasm",
  ".wgsl": "text/plain; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json",
};

// Headers of every answer: isolated or not, never cached.
function baseHeaders(isolation: boolean): Record<string, string> {
  return isolation ? ISOLATION_HEADERS : { "cache-control": "no-store" };
}

// no-transform: a proxy or CDN between must not decode or encode a precompressed file again.
export const IMMUTABLE = "public, max-age=31536000, immutable, no-transform";

export interface ServeOptions {
  isolation?: boolean; // the cross-origin isolation headers (default: on)
  storage?: boolean; // text compressed, files kept by the browser (storage-like.ts)
  throttle?: Throttle; // every body through this link
  log?: (served: Served) => void; // told of every answer once it is sent
  // Debug mode: POST /debug/log appends pages' log lines under <root>/debug-logs/,
  // and pages are told it is on. Off unless given: nothing is guessed from the address.
  debug?: { limits?: DebugLimits };
  // The feedback endpoint: POST /feedback writes one file per report under
  // <root>/feedback/ (feedback.ts). Off unless given.
  feedback?: FeedbackOptions;
  // Serve as a data host for pages on other origins, as the bucket does: CORS for
  // exactly these origins (GET and HEAD), refused preflights for any other.
  cors?: string[];
  // The usage statistics endpoint's stand-in: POST /events appends each batch to
  // this file (events-stand-in.ts). Off unless given.
  events?: string;
  // The calls of the contribute page (contribute-stand-in.ts). Off unless given.
  contribute?: ContributeStandIn;
  // A built site's header rules (its _headers, site-headers.ts): each answer gets the
  // headers they give its path, over the server's own, as the site's host does.
  siteHeaders?: HeaderRule[];
  // A login's stand-in (login-stand-in.ts): a request without this cookie ("name=value") is
  // sent to a login page on another origin and appended to the file `refused`.
  login?: { cookie: string; refused: string };
  // A built site's redirect rules (its _redirects, site-redirects.ts): a request they match
  // is answered with the redirect, before any file, as the site's host does.
  siteRedirects?: RedirectRule[];
  // A data host's stand-in: a file not under the root is asked of the data host it stands in
  // for (upstream.ts), kept files served from its cache from then on.
  upstream?: Upstream;
}

// The redirect rules of the built site in `root` (its _redirects), for `siteRedirects`.
export function redirectsOf(root: string): RedirectRule[] {
  return parseRedirects(readFileSync(join(root, "_redirects"), "utf8"));
}

// The CORS headers of an answer to a request from `origin`, for a data host that
// allows `allowed`: none for an origin not allowed (the browser then refuses it).
function corsHeaders(allowed: string[], origin: string | undefined): Record<string, string> {
  const base = { "cross-origin-resource-policy": "cross-origin", vary: "origin" };
  if (!origin || !allowed.includes(origin)) return base;
  return {
    ...base,
    "access-control-allow-origin": origin,
    "access-control-expose-headers": "content-length, content-range, content-encoding, etag",
  };
}

// A CORS preflight: allowed for a listed origin asking for GET or HEAD, else refused.
export function preflight(
  allowed: string[],
  origin: string | undefined,
  method: string | undefined,
): { status: number; headers: Record<string, string> } {
  if (!origin || !allowed.includes(origin) || !["GET", "HEAD"].includes(method ?? ""))
    return { status: 403, headers: {} };
  return {
    status: 204,
    headers: {
      ...corsHeaders(allowed, origin),
      "access-control-allow-methods": "GET, HEAD",
      "access-control-allow-headers": "range",
      "access-control-max-age": "86400",
    },
  };
}

export interface StaticServer {
  port: number;
  close(): Promise<void>;
}

// Precompressed files (a recorded stream's chunks): sent as they are, with the
// encoding the browser undoes; the type is that of the name without it.
const ENCODINGS: Record<string, string> = { ".br": "br", ".zst": "zstd" };

export function contentType(path: string): string {
  const encoded = ENCODINGS[extname(path).toLowerCase()] !== undefined;
  const name = encoded ? path.slice(0, -extname(path).length) : path;
  return CONTENT_TYPES[extname(name).toLowerCase()] ?? "application/octet-stream";
}

// A decompressor for a stored encoding, for a client that does not accept it: browsers
// leave "br" out of Accept-Encoding on plain http to an address that is not localhost.
const DECOMPRESSORS: Record<string, () => Transform> = {
  br: createBrotliDecompress,
  zstd: createZstdDecompress,
};

export function contentEncoding(path: string): string | undefined {
  return ENCODINGS[extname(path).toLowerCase()];
}

// The byte range a "bytes=a-b" (or "a-", "-n") header asks for in a file of
// `size` bytes; null if there is none or it cannot be served.
export function byteRange(header: string | undefined, size: number): [number, number] | null {
  const found = header && /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!found || (found[1] === "" && found[2] === "")) return null;
  const [start, end] =
    found[1] === ""
      ? [Math.max(0, size - Number(found[2])), size - 1]
      : [Number(found[1]), found[2] === "" ? size - 1 : Math.min(Number(found[2]), size - 1)];
  return start <= end && start < size ? [start, end] : null;
}

// Maps a request path to a file under root. Normalising the absolute path first clamps
// any "..", so the result never leaves root.
export function resolveUnder(root: string, urlPath: string): string {
  const pathname = decodeURIComponent(new URL(urlPath, "http://x").pathname);
  const withIndex = pathname.endsWith("/") ? `${pathname}index.html` : pathname;
  return join(root, normalize(withIndex));
}

// The file a request for a page's address names, as the site's host serves a built site
// (site-layout.ts): "/replays" is replays.html when there is no file "replays" (a folder of
// that name, as a site with its data on its own origin has, does not count).
export function pageFile(file: string): string {
  const isFile = existsSync(file) && statSync(file).isFile();
  return extname(file) === "" && !isFile && existsSync(`${file}.html`) ? `${file}.html` : file;
}

// passThrough: fills missing content files from BAR's servers before they are served.
export async function startServer(
  root: string,
  port: number,
  passThrough?: PassThrough,
  options: ServeOptions = {},
): Promise<StaticServer> {
  const headers = baseHeaders(options.isolation ?? true);
  const debug = options.debug ? new DebugLog(root, options.debug.limits) : undefined;
  const feedback = options.feedback ? new Feedback(root, options.feedback) : undefined;
  const events = options.events ? new EventsStandIn(options.events) : undefined;
  const login = options.login
    ? new LoginStandIn(options.login.cookie, options.login.refused)
    : undefined;
  const answering = { base: headers, options, debug, feedback, events, login };
  const server = createServer((req, res) => void serve(root, req, res, answering, passThrough));
  await listen(server, port);
  return {
    port: (server.address() as AddressInfo).port,
    close: () => closeServer(server),
  };
}

// Stops listening and ends every open connection: a client's kept-alive
// connection would otherwise hold the close until the client lets it go.
function closeServer(server: Server): Promise<void> {
  const closed = new Promise<void>((resolve) => server.close(() => resolve()));
  server.closeAllConnections();
  return closed;
}

function listen(server: Server, port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve());
  });
}

interface Answering {
  base: Record<string, string>;
  options: ServeOptions;
  debug?: DebugLog;
  feedback?: Feedback;
  events?: EventsStandIn;
  login?: LoginStandIn;
}

async function serve(
  root: string,
  req: IncomingMessage,
  res: ServerResponse,
  answering: Answering,
  passThrough?: PassThrough,
): Promise<void> {
  if (answering.login?.handle(req, res)) return;
  const cors = answering.options.cors;
  if (cors && req.method === "OPTIONS") {
    const answer = preflight(
      cors,
      req.headers.origin,
      req.headers["access-control-request-method"],
    );
    res.writeHead(answer.status, answer.headers).end();
    return;
  }
  const base = cors
    ? { ...answering.base, ...corsHeaders(cors, req.headers.origin) }
    : answering.base;
  if (await answering.debug?.handle(req, res)) return;
  if (await answering.feedback?.handle(req, res)) return;
  if (await answering.events?.handle(req, res, base)) return;
  if (await answering.options.contribute?.handle(req, res)) return;
  if (wantsDefaultConfig(root, req.method, new URL(req.url ?? "/", "http://x").pathname)) {
    res.writeHead(200, { ...base, "content-type": "application/json" });
    res.end(JSON.stringify(defaultSiteConfig(root)));
    return;
  }
  const url = new URL(req.url ?? "/", "http://x");
  const redirect = redirectOf(url, answering.options.siteRedirects);
  if (redirect && redirect.status !== REWRITE) {
    res.writeHead(redirect.status, { ...base, location: redirect.location }).end();
    return;
  }
  const file = pageFile(resolveUnder(root, redirect?.location ?? req.url ?? "/"));
  try {
    await passThrough?.prepare(decodeURIComponent(url.pathname), url.searchParams, file);
  } catch (error) {
    console.log(
      `pass-through failed for ${req.url}: ${error instanceof Error ? error.message : error}`,
    );
    res.writeHead(502, base).end("pass-through failed");
    return;
  }
  const answer = new Answer(req, res, answering.options);
  const upstream = answering.options.upstream;
  if (upstream && (await fileSize(file)) === null)
    return serveUpstream(upstream, url.pathname, req, answer, base);
  await serveFile(file, req, answer, base);
}

// A file the root does not have, from the data host the server stands in for.
async function serveUpstream(
  upstream: Upstream,
  pathname: string,
  req: IncomingMessage,
  answer: Answer,
  base: Record<string, string>,
): Promise<void> {
  let got: UpstreamAnswer;
  try {
    got = await upstream.answer(decodeURIComponent(pathname), contentEncoding(pathname));
  } catch (error) {
    console.log(
      `upstream failed for ${pathname}: ${error instanceof Error ? error.message : error}`,
    );
    return answer.send(502, base, "upstream failed");
  }
  if (got.kind === "file") return serveFile(got.file, req, answer, base);
  return answer.send(got.status, { ...base, ...got.headers }, got.body);
}

// The status of a rule that answers with another file under the address asked for.
const REWRITE = 200;

// What a built site's redirect rules (its _redirects) make of the request, as its host does.
function redirectOf(url: URL, rules: RedirectRule[] | undefined) {
  return rules ? redirectFor(rules, url.pathname, url.search) : null;
}

// One answer: its headers and body, through the throttle if there is one, logged once sent.
class Answer {
  readonly options: ServeOptions;
  private readonly res: ServerResponse;
  private readonly path: string;
  private readonly headersOnly: boolean;
  private readonly start = Date.now();

  constructor(req: IncomingMessage, res: ServerResponse, options: ServeOptions) {
    this.res = res;
    this.options = options;
    this.path = req.url ?? "/";
    this.headersOnly = req.method === "HEAD";
  }

  // The request's path, without its query.
  get pathname(): string {
    return new URL(this.path, "http://x").pathname;
  }

  async send(
    status: number,
    headers: Record<string, string>,
    body: Readable | Buffer | string,
  ): Promise<void> {
    const throttle = this.options.throttle;
    if (throttle) await new Promise((resolve) => setTimeout(resolve, throttle.latencyMs));
    const bytes = typeof body === "string" || Buffer.isBuffer(body) ? Buffer.from(body) : null;
    const length: Record<string, string> = bytes ? { "content-length": String(bytes.length) } : {};
    const all: Record<string, string> = { ...length, ...headers };
    this.res.writeHead(status, all);
    const sent = this.headersOnly ? 0 : Number(all["content-length"] ?? 0);
    this.res.once("finish", () => this.logged(status, sent));
    if (this.headersOnly) return this.endWithout(body);
    const stream = bytes ? Readable.from([bytes]) : (body as Readable);
    (throttle ? stream.pipe(throttle.transform()) : stream).pipe(this.res);
  }

  abort(): void {
    this.res.destroy();
  }

  // An answer to HEAD: its body takes nothing of the link.
  private endWithout(body: Readable | Buffer | string): void {
    if (body instanceof Readable) body.destroy();
    this.res.end();
  }

  private logged(status: number, bytes: number): void {
    this.options.log?.({ path: this.path, status, bytes, start: this.start, end: Date.now() });
  }
}

async function serveFile(
  file: string,
  req: IncomingMessage,
  answer: Answer,
  base: Record<string, string>,
): Promise<void> {
  const size = await fileSize(file);
  if (size === null) return answer.send(404, base, "not found");
  const encoding = contentEncoding(file);
  const storage = answer.options.storage && !encoding;
  const rules = answer.options.siteHeaders;
  const headers = {
    ...base,
    "content-type": contentType(file),
    "accept-ranges": "bytes",
    ...(encoding
      ? { "content-encoding": encoding, "cache-control": IMMUTABLE, vary: "accept-encoding" }
      : {}),
    ...(storage ? { "cache-control": storageCacheControl(file) } : {}),
    ...(rules ? headersFor(rules, answer.pathname) : {}),
  };
  if (encoding && !acceptsEncoding(req.headers["accept-encoding"], encoding)) {
    // The client cannot take the stored encoding: decompress on the way, as a stream, and
    // send gzip if it takes that (fast level), else the plain bytes. No length, and no
    // ranges (their offsets are the stored bytes'; the player fetches whole files).
    const { "content-encoding": _stored, ...plain } = headers;
    const unpacked = createReadStream(file).pipe((DECOMPRESSORS[encoding] as () => Transform)());
    unpacked.on("error", () => answer.abort()); // a damaged file: end the answer, do not hang
    const gzip = acceptsEncoding(req.headers["accept-encoding"], "gzip");
    return answer.send(
      200,
      { ...plain, "accept-ranges": "none", ...(gzip ? { "content-encoding": "gzip" } : {}) },
      gzip ? unpacked.pipe(createGzip({ level: 5 })) : unpacked,
    );
  }
  if (storage && compressible(file) && acceptsBrotli(req.headers["accept-encoding"]))
    return answer.send(200, { ...headers, "content-encoding": "br" }, await brotliOf(file));
  const part = byteRange(req.headers.range, size);
  if (!part)
    return answer.send(200, { ...headers, "content-length": String(size) }, createReadStream(file));
  const [start, end] = part;
  return answer.send(
    206,
    {
      ...headers,
      "content-range": `bytes ${start}-${end}/${size}`,
      "content-length": String(end - start + 1),
    },
    createReadStream(file, { start, end }),
  );
}

async function fileSize(path: string): Promise<number | null> {
  try {
    const s = await stat(path);
    return s.isFile() ? s.size : null;
  } catch {
    return null;
  }
}
