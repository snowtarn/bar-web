import assert from "node:assert/strict";
import { test } from "node:test";
import { contentFallbacks, fallbackFetch, sourceFetch, storesFor } from "./data-sources.mjs";
import { LIVE_CONTENT } from "./online-use.mjs";

// A fetch that answers 200 with the address for each address in `held`, else 404, and keeps
// what it was asked.
function storage(held) {
  const asked = [];
  const fetchFn = async (url) => {
    asked.push(String(url));
    return held.includes(String(url))
      ? new Response(String(url))
      : new Response("", { status: 404 });
  };
  return { fetchFn, asked };
}

const DEV = "https://dev.example/content";
const PROD = "https://prod.example/content";

test("a file the first store has is read from it alone", async () => {
  const { fetchFn, asked } = storage([`${DEV}/pool/a`]);
  const answer = await fallbackFetch(DEV, [PROD], fetchFn)(`${DEV}/pool/a`);
  assert.equal(await answer.text(), `${DEV}/pool/a`);
  assert.deepEqual(asked, [`${DEV}/pool/a`]);
});

test("a file the first store lacks is read from the next that has it", async () => {
  const { fetchFn, asked } = storage([`${PROD}/maps/m.sd7`]);
  const answer = await fallbackFetch(DEV, [PROD], fetchFn)(`${DEV}/maps/m.sd7`);
  assert.equal(await answer.text(), `${PROD}/maps/m.sd7`);
  assert.deepEqual(asked, [`${DEV}/maps/m.sd7`, `${PROD}/maps/m.sd7`]);
});

test("BAR's live store is not asked for what is made for the site's stores", async () => {
  const { fetchFn, asked } = storage([`${PROD}/packs/a.pack.br`, `${PROD}/preview/512/pool/b`]);
  const get = fallbackFetch(LIVE_CONTENT, [PROD], fetchFn);
  assert.equal((await get(`${LIVE_CONTENT}packs/a.pack.br`)).status, 200);
  assert.equal((await get(`${LIVE_CONTENT}preview/512/pool/b`)).status, 200);
  assert.deepEqual(asked, [`${PROD}/packs/a.pack.br`, `${PROD}/preview/512/pool/b`]);
});

test("the live store is asked first for the game's own files, and a site's store for its packs", async () => {
  const { fetchFn, asked } = storage([`${LIVE_CONTENT}pool/a`, `${DEV}/packs/a.pack.br`]);
  await fallbackFetch(LIVE_CONTENT, [PROD], fetchFn)(`${LIVE_CONTENT}pool/a`);
  await fallbackFetch(DEV, [PROD], fetchFn)(`${DEV}/packs/a.pack.br`);
  assert.deepEqual(asked, [`${LIVE_CONTENT}pool/a`, `${DEV}/packs/a.pack.br`]);
});

test("a file no store has answers the last 404", async () => {
  const { fetchFn } = storage([]);
  const answer = await fallbackFetch(DEV, [PROD], fetchFn)(`${DEV}/pool/x`);
  assert.equal(answer.status, 404);
});

test("another answer than 404, and an address outside the store, are not asked again", async () => {
  const failing = async () => new Response("", { status: 500 });
  assert.equal((await fallbackFetch(DEV, [PROD], failing)(`${DEV}/pool/a`)).status, 500);
  const { fetchFn, asked } = storage([]);
  await fallbackFetch(DEV, [PROD], fetchFn)("https://dev.example/replays/list.json");
  assert.deepEqual(asked, ["https://dev.example/replays/list.json"]);
});

test("one source is the plain fetch; the stores of a site's other sources are in order", () => {
  const { fetchFn } = storage([]);
  assert.equal(fallbackFetch(DEV, [], fetchFn), fetchFn);
  assert.equal(sourceFetch({ kind: "folder" }, fetchFn), fetchFn);
  assert.deepEqual(
    contentFallbacks({ fallbackData: ["https://a.example/", "https://b.example/d/"] }),
    ["https://a.example/content/", "https://b.example/d/content/"],
  );
  assert.deepEqual(contentFallbacks({}), []);
});

test("the content store of the data source holding the recording is asked first", () => {
  const stores = ["https://dev.example/content/", "https://prod.example/content/"];
  assert.deepEqual(storesFor("https://prod.example/recordings/a/e/k/", stores), [
    "https://prod.example/content/",
    "https://dev.example/content/",
  ]);
  assert.deepEqual(storesFor("https://dev.example/recordings/a/e/k/", stores), stores);
});

test("a recording no data source holds keeps the site's order of stores", () => {
  const stores = ["https://dev.example/content/", "https://prod.example/content/"];
  assert.deepEqual(storesFor("https://other.example/recordings/a/", stores), stores);
});
