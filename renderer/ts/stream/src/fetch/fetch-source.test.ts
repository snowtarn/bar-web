import assert from "node:assert/strict";
import { test } from "node:test";
import { FetchSource } from "./fetch-source.ts";

test("a file the manifest lists is asked for with its hash, others as they are", async () => {
  const manifest = {
    header: { file: "header.bin.br", bytes: 1, sha256: "aa" },
    chunks: [
      {
        file: "chunks/000000.bin.br",
        bytes: 1,
        sha256: "bb",
        tracks: { view: { file: "chunks/000000.view.bin.br", bytes: 1, sha256: "cc" } },
      },
    ],
  };
  const asked: string[] = [];
  globalThis.fetch = (async (url: URL) => {
    asked.push(url.href);
    return new Response(JSON.stringify(manifest));
  }) as typeof fetch;
  const source = new FetchSource("http://host/rec/");
  await source.manifest();
  assert.equal(
    source.url("chunks/000000.bin.br").href,
    "http://host/rec/chunks/000000.bin.br?sha256=bb",
  );
  assert.equal(source.url("chunks/000000.view.bin.br").search, "?sha256=cc");
  assert.equal(asked[0], "http://host/rec/manifest.json");
});

test("the map's height files, outside the recording's folder, are asked for with their hashes", async () => {
  const file = (name: string, sha256: string) => ({ file: name, bytes: 1, sha256 });
  const manifest = {
    header: file("header.bin.br", "aa"),
    heights: { coarse: file("../content/c.br", "cc"), full: file("../content/f.br", "ff") },
    chunks: [],
  };
  globalThis.fetch = (async () => new Response(JSON.stringify(manifest))) as typeof fetch;
  const source = new FetchSource("http://host/recordings/rec/");
  await source.manifest();
  assert.equal(source.url("../content/c.br").href, "http://host/recordings/content/c.br?sha256=cc");
  assert.equal(source.url("../content/f.br").search, "?sha256=ff");
});

test("a chunk is read piece by piece, each piece valid until the next", async () => {
  const body = new Uint8Array(200_000).map((_, i) => i % 251);
  let asked = 0;
  globalThis.fetch = (async () => {
    asked++;
    return new Response(body);
  }) as typeof fetch;
  const source = new FetchSource("http://host/rec/");
  const pieces = source.stream("chunks/000000.bin.br");
  const read: number[] = [];
  let count = 0;
  for (let r = await pieces.next(); !r.done; r = await pieces.next()) {
    read.push(...r.value); // copied before the next piece
    count++;
  }
  assert.ok(count >= 3);
  assert.deepEqual(Uint8Array.from(read), body);
  assert.equal(asked, 1);
});

test("the report counts requests in flight, the last answer and the failures", async () => {
  let answer: (r: Response) => void = () => {};
  globalThis.fetch = (() => new Promise<Response>((resolve) => (answer = resolve))) as typeof fetch;
  const source = new FetchSource("http://host/rec/");
  const reading = source.file("chunks/000000.bin.br");
  assert.equal(source.report().inFlight, 1);
  answer(new Response("abcd", { headers: { "content-length": "4" } }));
  await reading;
  assert.deepEqual(
    { ...source.report(), inFlightMs: 0, lastMs: 0 },
    {
      requests: 1,
      failed: 0,
      inFlight: 0,
      inFlightMs: 0,
      lastName: "chunks/000000.bin.br",
      lastMs: 0,
      lastBytes: 4,
      lastError: null,
    },
  );
  globalThis.fetch = (async () => new Response("", { status: 503 })) as typeof fetch;
  await assert.rejects(source.file("chunks/000001.bin.br"));
  assert.equal(source.report().failed, 1);
  assert.match(source.report().lastError ?? "", /HTTP 503/);
});
