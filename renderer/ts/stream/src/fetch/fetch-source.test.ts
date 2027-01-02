import assert from "node:assert/strict";
import { test } from "node:test";
import { FORMAT_NAME, INDEX_VERSION } from "../format7/index-file.ts";
import { FetchSource } from "./fetch-source.ts";

const file = (name: string, sha256: string) => ({ file: name, bytes: 1, unpacked: 1, sha256 });
const index = {
  format: FORMAT_NAME,
  formatVersion: INDEX_VERSION,
  frames: { first: 0, last: 239, count: 240, perSecond: 30 },
  columns: [],
  start: file("start.bin.br", "aa"),
  heights: { coarse: file("../content/c.br", "cc"), full: file("../content/f.br", "ff") },
  worlds: [file("worlds/0000.bin.br", "dd")],
  chunks: [{ ...file("chunks/000000.bin.br", "bb"), firstFrame: 0, frames: 240, world: 0 }],
};

// A source that read its manifest, and the addresses asked for.
async function opened() {
  const asked: string[] = [];
  globalThis.fetch = (async (url: URL) => {
    asked.push(url.href);
    return new Response(JSON.stringify(index));
  }) as typeof fetch;
  const source = new FetchSource("http://host/recordings/rec/");
  await source.manifest();
  return { source, asked };
}

test("a file the manifest lists is asked for with its hash, others as they are", async () => {
  const { source, asked } = await opened();
  assert.equal(
    source.url("chunks/000000.bin.br").href,
    "http://host/recordings/rec/chunks/000000.bin.br?sha256=bb",
  );
  assert.equal(source.url("start.bin.br").search, "?sha256=aa");
  assert.equal(source.url("worlds/0000.bin.br").search, "?sha256=dd");
  assert.deepEqual(asked, ["http://host/recordings/rec/manifest.json"]);
});

test("the map's height files, outside the recording's folder, are asked for with their hashes", async () => {
  const { source } = await opened();
  assert.equal(source.url("../content/c.br").href, "http://host/recordings/content/c.br?sha256=cc");
  assert.equal(source.url("../content/f.br").search, "?sha256=ff");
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
