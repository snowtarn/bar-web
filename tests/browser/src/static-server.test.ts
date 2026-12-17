import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import http, { type IncomingHttpHeaders } from "node:http";
import { join } from "node:path";
import { test } from "node:test";
import { brotliCompressSync, gunzipSync, gzipSync } from "node:zlib";
import { parseHeaders } from "../../../pages/site/site-headers.ts";
import { parseRedirects } from "../../../pages/site/site-redirects.ts";
import {
  byteRange,
  contentEncoding,
  contentType,
  pageFile,
  resolveUnder,
  type ServeOptions,
} from "./static-server.ts";
import { acceptsEncoding, type Served, Throttle } from "./storage-like.ts";
import { tempDir, tempTree, withServer } from "./testing.ts";

test("serves a file with cross-origin isolation headers", async () => {
  await withServer({ "index.html": "<p>hi</p>" }, async (base) => {
    const res = await fetch(`${base}/index.html?x=1`);
    assert.equal(res.status, 200);
    assert.equal(await res.text(), "<p>hi</p>");
    assert.equal(res.headers.get("content-type"), "text/html; charset=utf-8");
    assert.equal(res.headers.get("cross-origin-opener-policy"), "same-origin");
    assert.equal(res.headers.get("cross-origin-embedder-policy"), "require-corp");
  });
});

test("serves without the isolation headers when asked to", async () => {
  await withServer(
    { "index.html": "<p>hi</p>" },
    async (base) => {
      const res = await fetch(`${base}/index.html`);
      assert.equal(res.headers.get("cross-origin-embedder-policy"), null);
      assert.equal(res.headers.get("cache-control"), "no-store");
    },
    { isolation: false },
  );
});

test("a built site's header file decides each path's headers, over the server's own", async () => {
  const siteHeaders = parseHeaders(
    "/*\n  Cache-Control: no-cache\n/e/*\n  Cross-Origin-Embedder-Policy: require-corp\n",
  );
  const files = { "a.html": "a", "e.js": "", "c.bin.br": "x" };
  await withServer(
    files,
    async (base) => {
      const page = await fetch(`${base}/a.html?x=1`);
      assert.equal(page.headers.get("cache-control"), "no-cache");
      assert.equal(page.headers.get("cross-origin-embedder-policy"), null);
      const encoded = await fetch(`${base}/c.bin.br`, { headers: { "accept-encoding": "br" } });
      assert.equal(encoded.headers.get("cache-control"), "no-cache");
    },
    { isolation: false, siteHeaders },
  );
});

test("a precompressed file may be cached for good", async () => {
  await withServer({ "c.bin.br": "x" }, async (base) => {
    const res = await fetch(`${base}/c.bin.br`, { headers: { "accept-encoding": "br" } });
    assert.equal(
      res.headers.get("cache-control"),
      "public, max-age=31536000, immutable, no-transform",
    );
  });
});

test("serves index.html for a directory path", async () => {
  await withServer({ "index.html": "root" }, async (base) => {
    assert.equal(await (await fetch(`${base}/`)).text(), "root");
  });
});

test("answers 404 for a missing file", async () => {
  await withServer({}, async (base) => {
    assert.equal((await fetch(`${base}/nope.js`)).status, 404);
  });
});

test("resolveUnder keeps paths inside the root", () => {
  assert.equal(resolveUnder("/srv", "/a/b.js"), "/srv/a/b.js");
  assert.equal(resolveUnder("/srv", "/../etc/passwd"), "/srv/etc/passwd");
  assert.equal(resolveUnder("/srv", "/%2e%2e/etc/passwd"), "/srv/etc/passwd");
  assert.equal(resolveUnder("/srv", "/a/"), "/srv/a/index.html");
});

test("contentType knows wasm and falls back to octet-stream", () => {
  assert.equal(contentType("a/b.wasm"), "application/wasm");
  assert.equal(contentType("a/b.bin"), "application/octet-stream");
});

test("a precompressed file keeps its type and names its encoding", () => {
  assert.equal(contentType("rec/chunks/000001.bin.br"), "application/octet-stream");
  assert.equal(contentType("rec/manifest.json.zst"), "application/json");
  assert.equal(contentEncoding("rec/chunks/000001.bin.br"), "br");
  assert.equal(contentEncoding("rec/chunks/000001.bin.zst"), "zstd");
  assert.equal(contentEncoding("rec/manifest.json"), undefined);
});

test("byteRange reads the forms of a Range header", () => {
  assert.deepEqual(byteRange("bytes=2-5", 10), [2, 5]);
  assert.deepEqual(byteRange("bytes=7-", 10), [7, 9]);
  assert.deepEqual(byteRange("bytes=-3", 10), [7, 9]);
  assert.deepEqual(byteRange("bytes=4-99", 10), [4, 9]);
  assert.equal(byteRange("bytes=12-14", 10), null);
  assert.equal(byteRange(undefined, 10), null);
});

test("serves the part of a file a range asks for", async () => {
  await withServer({ "a.bin": "0123456789" }, async (base) => {
    const res = await fetch(`${base}/a.bin`, { headers: { range: "bytes=2-5" } });
    assert.equal(res.status, 206);
    assert.equal(res.headers.get("content-range"), "bytes 2-5/10");
    assert.equal(await res.text(), "2345");
  });
});

// As a storage or CDN would serve the site.
async function withStorage(
  files: Record<string, string>,
  options: Omit<ServeOptions, "storage">,
  fn: (base: string) => Promise<void>,
) {
  await withServer(files, fn, { ...options, storage: true });
}

test("storage: text is sent compressed and kept for an hour, pages are asked again", async () => {
  const code = "export const a = 1;\n".repeat(200);
  await withStorage({ "a.mjs": code, "index.html": "<p>hi</p>" }, {}, async (base) => {
    const res = await fetch(`${base}/a.mjs`, { headers: { "accept-encoding": "br" } });
    assert.equal(res.headers.get("content-encoding"), "br");
    assert.ok(Number(res.headers.get("content-length")) < code.length / 10);
    assert.equal(await res.text(), code);
    assert.equal(res.headers.get("cache-control"), "public, max-age=3600");
    const page = await fetch(`${base}/index.html`);
    assert.equal(page.headers.get("cache-control"), "no-cache");
  });
});

test("storage: every answer is logged with the bytes sent", async () => {
  const log: Served[] = [];
  await withStorage({ "c.bin": "12345" }, { log: (s) => log.push(s) }, async (base) => {
    await (await fetch(`${base}/c.bin?sha256=x`)).arrayBuffer();
    await (await fetch(`${base}/missing`)).arrayBuffer();
  });
  assert.deepEqual(
    log.map(({ path, status, bytes }) => ({ path, status, bytes })),
    [
      { path: "/c.bin?sha256=x", status: 200, bytes: 5 },
      { path: "/missing", status: 404, bytes: 9 },
    ],
  );
});

test("storage: a throttled answer takes its latency and its bytes' time", async () => {
  const body = "x".repeat(20_000);
  await withStorage({ "f.bin": body }, { throttle: new Throttle(200_000, 50) }, async (base) => {
    const before = performance.now();
    assert.equal((await (await fetch(`${base}/f.bin`)).text()).length, body.length);
    assert.ok(performance.now() - before >= 140); // 50 ms + 100 ms, less timer slack
  });
});

// A precompressed file as the recorder's encoder writes it, and what it holds.
const PLAIN = "chunk bytes ".repeat(200);

async function withStoredFile(
  name: string,
  stored: Buffer,
  options: ServeOptions,
  fn: (base: string) => Promise<void>,
) {
  const dir = tempDir({});
  writeFileSync(join(dir, name), stored);
  await withServer(dir, fn, options);
}

async function withBrotliFile(fn: (base: string, stored: Buffer) => Promise<void>) {
  const stored = brotliCompressSync(PLAIN);
  await withStoredFile("chunk.bin.br", stored, {}, (base) => fn(base, stored));
}

// Nothing stored compressed is compressed a second time, also as a storage serves it.
test("storage: a precompressed file is sent as stored, never compressed again", async () => {
  const stored = brotliCompressSync(PLAIN);
  await withStoredFile("chunk.bin.br", stored, { storage: true }, async (base) => {
    const res = await get(`${base}/chunk.bin.br`, { "accept-encoding": "gzip, br" });
    assert.equal(res.headers["content-encoding"], "br");
    assert.deepEqual(res.body, stored);
  });
});

test("storage: a file stored gzipped (BAR's pool) is sent as its bytes, with no encoding", async () => {
  const stored = gzipSync(PLAIN);
  await withStoredFile("cd.gz", stored, { storage: true }, async (base) => {
    const res = await get(`${base}/cd.gz`, { "accept-encoding": "gzip, br" });
    assert.equal(res.headers["content-encoding"], undefined);
    assert.deepEqual(res.body, stored);
  });
});

// Node's fetch adds its own Accept-Encoding unless one is given, so these ask with http.
function get(url: string, headers: Record<string, string>) {
  return new Promise<{ status: number; headers: IncomingHttpHeaders; body: Buffer }>((resolve) =>
    http.get(url, { headers, agent: false }, (res) => {
      const parts: Buffer[] = [];
      res.on("data", (c) => parts.push(c));
      res.on("end", () =>
        resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(parts) }),
      );
    }),
  );
}

test("a client that accepts br gets the stored bytes with their encoding", async () => {
  await withBrotliFile(async (base, stored) => {
    const res = await get(`${base}/chunk.bin.br`, { "accept-encoding": "gzip, br" });
    assert.equal(res.headers["content-encoding"], "br");
    assert.equal(res.headers.vary, "accept-encoding");
    assert.deepEqual(res.body, stored);
  });
});

test("a client that takes gzip but not br gets the file as gzip", async () => {
  await withBrotliFile(async (base) => {
    for (const accept of ["gzip", "gzip, br;q=0"]) {
      const res = await get(`${base}/chunk.bin.br`, { "accept-encoding": accept });
      assert.equal(res.headers["content-encoding"], "gzip", accept);
      assert.equal(res.headers.vary, "accept-encoding");
      assert.equal(gunzipSync(res.body).toString(), PLAIN);
    }
  });
});

test("a client that takes neither gets the plain bytes", async () => {
  await withBrotliFile(async (base) => {
    for (const accept of ["", "identity", "br;q=0, gzip;q=0"]) {
      const res = await get(`${base}/chunk.bin.br`, { "accept-encoding": accept });
      assert.equal(res.headers["content-encoding"], undefined, accept);
      assert.equal(res.headers.vary, "accept-encoding");
      assert.equal(res.body.toString(), PLAIN);
    }
  });
});

test("a range request on a file sent without its encoding is answered whole, without ranges", async () => {
  await withBrotliFile(async (base) => {
    const res = await get(`${base}/chunk.bin.br`, {
      "accept-encoding": "identity",
      range: "bytes=0-9",
    });
    assert.equal(res.status, 200);
    assert.equal(res.headers["accept-ranges"], "none");
    assert.equal(res.body.toString(), PLAIN);
  });
});

test("acceptsEncoding reads the header's codings and their q", () => {
  assert.equal(acceptsEncoding("gzip, br", "br"), true);
  assert.equal(acceptsEncoding("gzip", "br"), false);
  assert.equal(acceptsEncoding("br;q=0", "br"), false);
  assert.equal(acceptsEncoding("br;q=0.5", "br"), true);
  assert.equal(acceptsEncoding("*", "br"), true);
  assert.equal(acceptsEncoding("*;q=0, gzip", "br"), false);
  assert.equal(acceptsEncoding(undefined, "br"), false);
});

const withDataHost = (fn: (base: string) => Promise<void>) =>
  withServer({ "index.json": "{}" }, fn, { isolation: false, cors: ["http://pages.example"] });

const preflightFrom = (base: string, origin: string, method = "GET") =>
  fetch(`${base}/index.json`, {
    method: "OPTIONS",
    headers: { origin, "access-control-request-method": method },
  });

test("a data host allows exactly the listed page origin", async () => {
  await withDataHost(async (base) => {
    const allowed = await fetch(`${base}/index.json`, {
      headers: { origin: "http://pages.example" },
    });
    assert.equal(allowed.headers.get("access-control-allow-origin"), "http://pages.example");
    assert.equal(allowed.headers.get("cross-origin-resource-policy"), "cross-origin");
    const other = await fetch(`${base}/index.json`, {
      headers: { origin: "http://other.example" },
    });
    assert.equal(other.headers.get("access-control-allow-origin"), null);
  });
});

test("a data host answers preflights for the listed origin only, for reading", async () => {
  await withDataHost(async (base) => {
    const ok = await preflightFrom(base, "http://pages.example");
    assert.equal(ok.status, 204);
    assert.equal(ok.headers.get("access-control-allow-methods"), "GET, HEAD");
    assert.equal((await preflightFrom(base, "http://other.example")).status, 403);
    assert.equal((await preflightFrom(base, "http://pages.example", "PUT")).status, 403);
  });
});

test("a page's address is its .html file where no file has that name", () => {
  const root = tempTree({ "replays.html": "<p>", "replays/list.json": "{}", "data/x": "x" });
  assert.equal(pageFile(join(root, "replays")), join(root, "replays.html"));
  assert.equal(pageFile(join(root, "data/x")), join(root, "data/x"));
  assert.equal(pageFile(join(root, "none")), join(root, "none"));
});

test("a built site's redirect rules are answered before any file, the query kept", async () => {
  const siteRedirects = parseRedirects("/old/* /replays 301\n");
  await withServer(
    { "replays.html": "<p>landing" },
    async (base) => {
      const old = await fetch(`${base}/old/index.html?q=bob`, { redirect: "manual" });
      assert.equal(old.status, 301);
      assert.equal(old.headers.get("location"), "/replays?q=bob");
      assert.equal(await (await fetch(`${base}/replays?q=bob`)).text(), "<p>landing");
    },
    { siteRedirects },
  );
});

test("a rewrite rule answers with its destination's file under the address asked for", async () => {
  const siteRedirects = parseRedirects("/replays/watch/* /watch 200\n");
  await withServer(
    { "watch.html": "<p>watch" },
    async (base) => {
      const answer = await fetch(`${base}/replays/watch/abc?t=1:00`);
      assert.equal(answer.status, 200);
      assert.equal(await answer.text(), "<p>watch");
    },
    { siteRedirects },
  );
});
