import assert from "node:assert/strict";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { fetchGunzipped, gunzip, gunzipStream, gzipText, poolContent } from "./gzip.mjs";

const HELLO = new TextEncoder().encode("hello");
const text = (bytes) => new TextDecoder().decode(bytes);

test("gzipped bytes and a gzipped blob are unpacked", async () => {
  assert.equal(text(await gunzip(gzipSync(HELLO))), "hello");
  assert.equal(text(await gunzip(new Blob([gzipSync(HELLO)]))), "hello");
});

test("a gzipped stream is unpacked", async () => {
  assert.equal(text(await gunzipStream(new Blob([gzipSync(HELLO)]).stream())), "hello");
});

test("a fetched file is unpacked, a failed fetch names the address and status", async (t) => {
  t.mock.method(globalThis, "fetch", async (url) =>
    url === "ok" ? new Response(gzipSync(HELLO)) : new Response("", { status: 404 }),
  );
  assert.equal(text(await fetchGunzipped("ok")), "hello");
  await assert.rejects(fetchGunzipped("missing"), /missing: HTTP 404/);
});

test("text is gzipped", async () => {
  assert.equal(text(await gunzip(await gzipText("hello"))), "hello");
});

test("a pool file's content is read from its gzip file or as a pack has it", async () => {
  assert.equal(text(await poolContent(gzipSync(HELLO))), "hello");
  assert.equal(text(await poolContent(HELLO)), "hello");
  assert.equal(text(await poolContent(new Uint8Array(0))), "");
});
