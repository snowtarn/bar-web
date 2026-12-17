import assert from "node:assert/strict";
import { test } from "node:test";
import { checkedSiteConfig } from "../../../pages/shared/site-config.mjs";
import { enginePage, originsOf, skirmishPage, watchPage } from "./site-links.ts";

const SITE = "https://site.example/";
const CONFIG = checkedSiteConfig({
  data: "https://data.example/",
  engine: {
    versions: [
      {
        version: "2026.09.03",
        build: "https://data.example/engine/v/",
        manifest: "/engine/v/manifest.json",
      },
    ],
    index: "https://data.example/replays/engine.json",
  },
});
const ID = "516f106bc762ba2c4bd63c6435b4f33a";

test("the engine page is the one a mirrored replay's card opens, with the check's parameters", () => {
  const url = new URL(enginePage(SITE, CONFIG, ID, 3000, 10));
  assert.equal(url.origin, "https://site.example");
  assert.equal(url.pathname, "/pages/player/viewer/index.html");
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    replay: ID,
    index: "https://data.example/replays/engine.json",
    sync: "1",
    frames: "3000",
    speed: "10",
  });
});

test("a built site's engine page takes the replay from its path", () => {
  const built = checkedSiteConfig({
    ...CONFIG,
    pages: { watch: "/replays/watch", engine: "/replays/engine" },
  });
  const url = new URL(enginePage(SITE, built, ID, 3000, 0, true));
  assert.equal(url.pathname, `/replays/engine/${ID}`);
  assert.equal(url.search, "");
});

test("the watch page is the one a recorded replay's card opens, reporting when measured", () => {
  const url = new URL(watchPage(SITE, CONFIG, ID));
  assert.equal(url.searchParams.get("replay"), ID);
  assert.equal(url.searchParams.get("measure"), "1");
  assert.equal(new URL(watchPage(SITE, CONFIG, ID, true)).searchParams.get("measure"), null);
});

test("the pages may reach the site and its data, once each", () => {
  assert.deepEqual(originsOf(SITE, CONFIG), ["https://site.example", "https://data.example"]);
  assert.deepEqual(originsOf(SITE, checkedSiteConfig({})), ["https://site.example"]);
});

test("Web Analytics' hosts are allowed only where the site has the beacon and the page loads it", () => {
  const withBeacon = { ...CONFIG, usage: { webAnalytics: "0123456789abcdef0123456789abcdef" } };
  assert.deepEqual(originsOf(SITE, withBeacon, true), [
    "https://site.example",
    "https://data.example",
    "https://static.cloudflareinsights.com",
    "https://cloudflareinsights.com",
  ]);
  assert.equal(originsOf(SITE, withBeacon, false).length, 2);
  assert.equal(originsOf(SITE, CONFIG, true).length, 2);
});

test("the skirmish check starts the game at once, without placing, and stops after its frames", () => {
  const url = new URL(skirmishPage(SITE, "default", 300));
  assert.equal(url.href, "https://site.example/play?start=1&autoready=1&frames=300");
});

test("the skirmish check keeps the address's own parameters", () => {
  const url = new URL(skirmishPage(SITE, "uistats=1", 300));
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    uistats: "1",
    start: "1",
    autoready: "1",
    frames: "300",
  });
});
