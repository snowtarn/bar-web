import assert from "node:assert/strict";
import { test } from "node:test";
import { type Answer, encodingProblems, type Get, negotiatedProblems } from "./encoding-check.ts";

const STORED: Answer = { status: 200, encoding: "br", bytes: 100 };
const DECODED: Answer = { status: 200, encoding: null, bytes: 1000 };
const acceptsBrotli = (ae: string | null) => ae?.includes("br") ?? false;

// A host whose cache key holds the accepted encoding apart (or caches only Brotli).
const goodHost: Get = async (_url, ae) => (acceptsBrotli(ae) ? STORED : DECODED);

// A host that caches whatever the first request of a key got, for everyone.
function firstWinsHost(): Get {
  const cached = new Map<string, Answer>();
  return async (url, ae) => {
    const kept = cached.get(url);
    if (kept) return kept;
    const answer = acceptsBrotli(ae) ? STORED : DECODED;
    cached.set(url, answer);
    return answer;
  };
}

test("a host that keeps encodings apart passes", async () => {
  assert.deepEqual(await encodingProblems("https://data.example/c.br", goodHost), []);
});

test("a cache that keeps the first request's encoding fails", async () => {
  const problems = await encodingProblems("https://data.example/c.br", firstWinsHost());
  assert.ok(problems.some((p) => p.includes("changed what a Brotli request gets")));
  assert.ok(problems.some((p) => p.includes("without Brotli got Brotli bytes")));
});

test("each order is tried on its own fresh key", async () => {
  const seen: string[] = [];
  await encodingProblems("https://data.example/c.br?x=1", async (url, ae) => {
    seen.push(url);
    return goodHost(url, ae);
  });
  assert.equal(new Set(seen).size, 2);
  for (const url of seen) assert.equal(new URL(url).searchParams.get("x"), "1");
});

test("an object the edge compresses itself is told to use --negotiated", async () => {
  const edgeZstd: Get = async (_url, ae) => ({
    status: 200,
    encoding: ae ? "zstd" : null,
    bytes: 300,
  });
  const problems = await encodingProblems("https://data.example/list.json", edgeZstd);
  assert.ok(problems.some((p) => p.includes("got 200 zstd") && p.includes("--negotiated")));
});

// A site host that compresses each answer for the request (zstd where offered).
const negotiating: Get = async (_url, ae) =>
  ae ? { status: 200, encoding: "zstd", bytes: 300 } : { status: 200, encoding: null, bytes: 3000 };

test("a site host that compresses for each request passes", async () => {
  assert.deepEqual(await negotiatedProblems("https://site.example/a.mjs", negotiating), []);
});

test("a site host that leaves a browser's answer uncompressed fails, unless it is tiny", async () => {
  const plain: Get = async () => ({ status: 200, encoding: null, bytes: 3000 });
  assert.equal((await negotiatedProblems("https://site.example/a.mjs", plain)).length, 2);
  const tiny: Get = async () => ({ status: 200, encoding: null, bytes: 18 });
  assert.deepEqual(await negotiatedProblems("https://site.example/c.json", tiny), []);
});

test("a picture is sent as it is: its own format compresses it", async () => {
  const plain: Get = async () => ({ status: 200, encoding: null, bytes: 107_000 });
  assert.deepEqual(await negotiatedProblems("https://site.example/ui/card-A1.jpg", plain), []);
});

test("a site host that sends an encoding nobody asked for fails", async () => {
  const always: Get = async () => ({ status: 200, encoding: "br", bytes: 300 });
  assert.equal((await negotiatedProblems("https://site.example/a.mjs", always)).length, 2);
});
