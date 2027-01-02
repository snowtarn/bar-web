import assert from "node:assert/strict";
import { test } from "node:test";
import { GUEST_RECORDING, GUEST_STORE, guestFetch, guestName } from "./guest-files.mjs";

const STORE = "https://data.example/content/";
const MODEL = `pool/0a/${"b".repeat(30)}.gz`;
const SHA = `sha256/0a/${"c".repeat(64)}.br`;

test("a recording's files are called as they are in its folder", () => {
  const name = (path) => guestName(new URL(path, GUEST_RECORDING).href);
  assert.equal(name("manifest.json"), "manifest.json");
  assert.equal(name("chunks/0001.bin.br?sha256=ab"), "chunks/0001.bin.br");
  assert.equal(name(`../../../../content/${MODEL}`), `content/${MODEL}`);
});

test("a file of the game is called by its hash, and by nothing else", () => {
  const name = (path) => guestName(GUEST_STORE + path);
  assert.equal(name(SHA), `content/${SHA}`);
  for (const path of ["versions.gz", `pool/0a/${"B".repeat(30)}.gz`, `${MODEL}/x`, "pool/../a.gz"])
    assert.equal(name(path), null, path);
});

test("no address leads out of the recording", () => {
  for (const path of [
    "https://evil.example/a",
    "//evil.example/a",
    "../../other/a",
    "/a",
    "javascript:alert(1)",
    "a/%2e%2e/%2e%2e/b",
    ".hidden",
    "a b",
  ])
    assert.equal(guestName(new URL(path, GUEST_RECORDING).href), null, path);
});

/** A fetch for a page that has `files`, with what it asked of whom. */
function guest(files = {}) {
  const asked = [];
  const fetched = [];
  const ask = async (name) => {
    asked.push(name);
    if (files[name] instanceof Error) throw files[name];
    return files[name] ?? null;
  };
  const fetchFn = async (url) => {
    fetched.push(url);
    return new Response(null, { status: 404 });
  };
  return { fetch: guestFetch({ ask, stores: [STORE], fetchFn }), asked, fetched };
}

const encoded = (text) => new TextEncoder().encode(text).buffer;

test("the page is asked for the recording, our store for the game's files", async () => {
  const { fetch, asked, fetched } = guest({ "manifest.json": encoded("{}") });
  const response = await fetch(`${GUEST_RECORDING}manifest.json`);
  assert.equal(await response.text(), "{}");
  await fetch(STORE + MODEL);
  assert.deepEqual(asked, ["manifest.json"]);
  assert.deepEqual(fetched, [STORE + MODEL]);
});

test("nobody else is asked for anything", async () => {
  const { fetch, asked, fetched } = guest();
  assert.equal((await fetch("https://evil.example/content/a")).status, 404);
  assert.equal((await fetch("https://data.example/other")).status, 404);
  assert.deepEqual([asked, fetched], [[], []]);
});

test("a missing file is a 404, one that could not be got is asked for again", async (t) => {
  t.mock.method(console, "warn", () => {});
  const { fetch } = guest({ "start.bin": new Error("offline") });
  assert.equal((await fetch(`${GUEST_RECORDING}other.bin`)).status, 404);
  assert.equal((await fetch(`${GUEST_RECORDING}start.bin`)).status, 503);
});

test("a side file that is not as it should be counts as not there", async (t) => {
  t.mock.method(console, "warn", () => {});
  const { fetch } = guest({ "stats.json": encoded('{"teams": 5}') });
  assert.equal((await fetch(`${GUEST_RECORDING}stats.json`)).status, 404);
});
