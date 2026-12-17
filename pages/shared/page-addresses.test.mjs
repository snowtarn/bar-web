import assert from "node:assert/strict";
import { test } from "node:test";
import { AddressRefused } from "./own-address.mjs";
import { engineHref, entryAt, pageAddress, pagesOf, watchHref } from "./page-addresses.mjs";

const HERE = "http://site/pages/landing/index.html";

test("a built site's pages are where its configuration names them", () => {
  const pages = { watch: "/replays/watch", engine: "/replays/engine" };
  const site = { pages };
  assert.equal(
    pageAddress(site, "watch", "https://s.example/replays?q=a"),
    "https://s.example/replays/watch",
  );
  assert.equal(
    pageAddress(site, "engine", "https://s.example/replays/watch"),
    "https://s.example/replays/engine",
  );
});

test("without them, the pages are where the repository has them, under /pages/", () => {
  const here = "http://127.0.0.1:1/pages/landing/index.html";
  assert.equal(
    pageAddress({}, "engine", here),
    "http://127.0.0.1:1/pages/player/viewer/index.html",
  );
  const watch = "http://127.0.0.1:1/pages/player/watch/index.html";
  assert.equal(pageAddress({}, "watch", watch), watch);
});

test("the pages' addresses default to the dev tree's", () => {
  const pages = pagesOf(new URLSearchParams(), HERE);
  assert.equal(pages.list, "http://site/replays/list.json");
  assert.equal(pages.engineList, "http://site/replays/engine-list.json");
  assert.equal(pages.watch, "http://site/pages/player/watch/index.html");
  assert.equal(pages.engine, "http://site/pages/player/viewer/index.html");
  assert.equal(pages.content, "http://site/content/");
});

test("the site's data address sets the lists and the content store", () => {
  const pages = pagesOf(new URLSearchParams(), HERE, { data: "https://data.example/" });
  assert.equal(pages.list, "https://data.example/replays/list.json");
  assert.equal(pages.engineList, "https://data.example/replays/engine-list.json");
  assert.equal(pages.content, "https://data.example/content/");
  assert.equal(pages.engineIndex, "https://data.example/replays/engine.json");
  assert.equal(pages.watch, "http://site/pages/player/watch/index.html");
  assert.deepEqual(pages.contentFallbacks, []);
});

test("the content stores of the site's other data sources come after its own", () => {
  const site = { data: "https://dev.example/", fallbackData: ["https://data.example/"] };
  const pages = pagesOf(new URLSearchParams(), HERE, site);
  assert.equal(pages.content, "https://dev.example/content/");
  assert.deepEqual(pages.contentFallbacks, ["https://data.example/content/"]);
});

const TWO_SOURCES = { data: "https://dev.example/", fallbackData: ["https://data.example/"] };

test("the replay lists and engine indexes are each data source's, the site's first", () => {
  const pages = pagesOf(new URLSearchParams(), HERE, TWO_SOURCES);
  assert.deepEqual(pages.lists, [
    "https://dev.example/replays/list.json",
    "https://data.example/replays/list.json",
  ]);
  assert.deepEqual(pages.engineIndexes, [
    "https://dev.example/replays/engine.json",
    "https://data.example/replays/engine.json",
  ]);
  assert.deepEqual(pages.engineLists, [
    "https://dev.example/replays/engine-list.json",
    "https://data.example/replays/engine-list.json",
  ]);
});

test("a list or engine index named by the address is the only one", () => {
  const params = new URLSearchParams({
    list: "https://dev.example/l.json",
    "engine-index": "https://dev.example/e.json",
  });
  const pages = pagesOf(params, HERE, TWO_SOURCES);
  assert.deepEqual(pages.lists, ["https://dev.example/l.json"]);
  assert.deepEqual(pages.engineIndexes, ["https://dev.example/e.json"]);
  assert.deepEqual(pages.engineLists, ["https://dev.example/engine-list.json"]);
});

test("an entry's addresses are made whole against the list it came from", () => {
  const entry = { id: "a", rec: "../recordings/a/", thumb: "thumbs/m.jpg", map: "M" };
  assert.deepEqual(entryAt(entry, "https://data.example/replays/list.json"), {
    id: "a",
    rec: "https://data.example/recordings/a/",
    thumb: "https://data.example/replays/thumbs/m.jpg",
    map: "M",
  });
});

const ID = "cbb8086b6cc2a20ac6cf46905768f95d";
const BUILT = { pages: { watch: "/replays/watch", engine: "/replays/engine" } };

test("a built site's watch and engine pages take the replay as the end of their path", () => {
  const pages = pagesOf(new URLSearchParams(), "https://s.example/replays", BUILT);
  assert.equal(watchHref(ID, pages), `https://s.example/replays/watch/${ID}`);
  assert.equal(engineHref(ID, pages), `https://s.example/replays/engine/${ID}`);
});

test("a page that is a file takes the replay as replay=", () => {
  const pages = pagesOf(new URLSearchParams(), HERE);
  assert.equal(watchHref(ID, pages), `http://site/pages/player/watch/index.html?replay=${ID}`);
  assert.equal(engineHref(ID, pages), `http://site/pages/player/viewer/index.html?replay=${ID}`);
});

test("an engine replay that is not mirrored is named on the page itself, for BAR's API", () => {
  const pages = pagesOf(new URLSearchParams(), "https://s.example/replays", BUILT);
  const href = engineHref(ID, pages, { mirrored: false });
  assert.equal(href, `https://s.example/replays/engine?replay=${ID}`);
});

test("an engine link names the replay's engine version where it is known", () => {
  const pages = pagesOf(new URLSearchParams(), "https://s.example/replays", BUILT);
  const engine = "2026.09.03";
  assert.equal(
    engineHref(ID, pages, { engine }),
    `https://s.example/replays/engine/${ID}?engine=${engine}`,
  );
  assert.equal(
    engineHref(ID, pages, { mirrored: false, engine }),
    `https://s.example/replays/engine?replay=${ID}&engine=${engine}`,
  );
});

test("a link names the replay alone, whatever the data's address", () => {
  const site = { ...BUILT, data: "https://data.example/" };
  const pages = pagesOf(new URLSearchParams(), "https://s.example/replays", site);
  assert.equal(new URL(watchHref(ID, pages)).search, "");
  assert.equal(new URL(engineHref(ID, pages)).search, "");
});

test("the engine index is the site's when it names one", () => {
  const site = {
    data: "https://data.example/",
    engine: { index: "https://mirror.example/e.json" },
  };
  const pages = pagesOf(new URLSearchParams(), HERE, site);
  assert.equal(pages.engineIndex, site.engine.index);
  assert.equal(pages.engineList, "https://mirror.example/engine-list.json");
});

const refused = (query, site = {}) =>
  assert.throws(() => pagesOf(new URLSearchParams(query), HERE, site), AddressRefused);

test("a landing link's watch= or engine= cannot make the cards' links run script", () => {
  refused("watch=javascript:alert(document.domain)//");
  refused("engine=javascript:alert(document.domain)//");
  refused("watch=data:text/html,x");
});

test("the watch and engine pages only on the site's own origin, not even the data's", () => {
  const site = { data: "https://data.example/" };
  refused("watch=https://evil.example/watch/", site);
  refused("engine=https://data.example/viewer/index.html", site);
  refused("watch=//evil.example/", site);
});

test("the data's addresses only on the origins the site names", () => {
  const site = { data: "https://data.example/" };
  refused("list=https://evil.example/replays/list.json", site);
  refused("engine-list=https://evil.example/replays/engine-list.json", site);
  refused("engine-index=https://evil.example/e.json", site);
});
