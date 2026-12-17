import assert from "node:assert/strict";
import { test } from "node:test";
import { PageProblem } from "../ui/page-problem.mjs";
import { linkAddresses, pageReplayId, readLinkAddresses, storesFor } from "./link-addresses.mjs";

const ID = "cbb8086b6cc2a20ac6cf46905768f95d";
const SITE = { version: 2, data: "https://data.example/" };
const DETAILS = {
  id: ID,
  ahead: [
    { kind: "recording", url: `../recordings/${ID}/e/k/manifest.json`, bytes: 1 },
    { kind: "assets", url: "maps/m.minimap.br", bytes: 1 },
  ],
};

// A fetch that answers the site's configuration and the replay's details file.
function site(details = DETAILS, config = SITE) {
  const asked = [];
  const fetchFn = async (url) => {
    asked.push(`${url}`);
    if (`${url}`.endsWith("/site.json")) return new Response(JSON.stringify(config));
    return `${url}`.endsWith(`/${ID}.json`)
      ? new Response(JSON.stringify(details))
      : new Response("", { status: 404 });
  };
  return { asked, fetchFn };
}

test("the replay is the end of the path, or replay= on a page that is a file", () => {
  assert.equal(pageReplayId(`https://bar.example/replays/watch/${ID}?t=8:34`), ID);
  assert.equal(pageReplayId(`https://bar.example/pages/player/watch/index.html?replay=${ID}`), ID);
  assert.equal(pageReplayId("https://bar.example/replays/watch"), null);
  assert.equal(pageReplayId("https://bar.example/replays/watch/not-an-id"), null);
});

test("the details file names the recording and the minimap, the site the content store", async () => {
  const { asked, fetchFn } = site();
  const here = `https://bar.example/replays/watch/${ID}?t=8:34`;
  assert.deepEqual(await readLinkAddresses(here, fetchFn), {
    rec: `https://data.example/recordings/${ID}/e/k/`,
    content: "https://data.example/content/",
    fallbacks: [],
    minimap: "https://data.example/replays/maps/m.minimap.br",
    details: { fileName: null, players: [] },
  });
  assert.deepEqual(asked, [
    "https://bar.example/site.json",
    `https://data.example/replays/${ID}.json`,
  ]);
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

test("the details file is read once for the page, by every copy of the module", async () => {
  const { asked, fetchFn } = site();
  const saved = globalThis.fetch;
  globalThis.fetch = fetchFn;
  try {
    const here = `https://bar.example/replays/watch/${ID}?once`;
    await readLinkAddresses(here);
    const copy = await import(`./link-addresses.mjs?copy`);
    await copy.readLinkAddresses(here);
  } finally {
    globalThis.fetch = saved;
  }
  assert.equal(asked.filter((url) => url.endsWith(`/${ID}.json`)).length, 1);
});

test("a replay without a minimap has none", () => {
  const pages = {
    list: "https://bar.example/replays/list.json",
    content: "https://bar.example/content/",
    origins: ["https://bar.example"],
  };
  const entry = { rec: "../recordings/a/", id: ID };
  assert.equal(linkAddresses(entry, pages).minimap, null);
});

test("a replay the site has no details for is missing", async () => {
  const { fetchFn } = site();
  await assert.rejects(
    readLinkAddresses(`https://bar.example/replays/watch/${"0".repeat(32)}`, fetchFn),
    (error) => error instanceof PageProblem && error.kind === "missing",
  );
});

test("a page that names no replay is missing", async () => {
  await assert.rejects(readLinkAddresses("https://bar.example/replays/watch", site().fetchFn), {
    kind: "missing",
  });
});

test("details naming an address the site refuses are missing", async () => {
  const evil = {
    ...DETAILS,
    ahead: [{ kind: "recording", url: "https://evil.example/r/manifest.json" }],
  };
  const { fetchFn } = site(evil);
  await assert.rejects(readLinkAddresses(`https://bar.example/replays/watch/${ID}`, fetchFn), {
    kind: "missing",
  });
});
