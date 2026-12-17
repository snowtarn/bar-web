import assert from "node:assert/strict";
import { test } from "node:test";
import { mountSiteNav, navTabs } from "./site-nav.mjs";

const HERE = "https://site.example/play";
const BUILT = {
  home: "/replays",
  pages: { skirmish: "/play", online: "/lobby", games: "/games", room: "/room" },
};

const labels = (tabs) => tabs.map((tab) => tab.label);

test("a built site with the lobby: four tabs at the site's addresses", () => {
  const tabs = navTabs(BUILT, HERE, "skirmish");
  assert.deepEqual(labels(tabs), ["Replays", "Play", "Open games", "Lobby"]);
  assert.deepEqual(
    tabs.map((tab) => new URL(tab.href).pathname),
    ["/replays", "/play", "/games", "/lobby"],
  );
});

test("only the page's own tab is current", () => {
  const tabs = navTabs(BUILT, HERE, "games");
  assert.deepEqual(
    tabs.filter((tab) => tab.current).map((tab) => tab.label),
    ["Open games"],
  );
});

test("a built site without the lobby has no Open games or Lobby tab", () => {
  const site = { home: "/replays", pages: { skirmish: "/play" } };
  assert.deepEqual(labels(navTabs(site, HERE, null)), ["Replays", "Play"]);
});

test("a development server shows every tab at the repository's pages", () => {
  const tabs = navTabs({}, "http://localhost:8000/pages/landing/index.html", "home");
  assert.deepEqual(labels(tabs), ["Replays", "Play", "Open games", "Lobby"]);
  assert.equal(new URL(tabs[3].href).pathname, "/pages/player/spectate/index.html");
  assert.equal(new URL(tabs[0].href).pathname, "/pages/landing/index.html");
});

// A parent that already has the header drawn early (site-nav-early.mjs), as mountSiteNav asks it.
function parentWithHeader() {
  const slot = { name: "slot" };
  const header = { querySelector: (selector) => (selector === ".site-nav-slot" ? slot : null) };
  return { header, slot, parent: { querySelector: () => header } };
}

test("the page's script takes the header drawn early instead of adding another", () => {
  const { header, slot, parent } = parentWithHeader();
  const nav = mountSiteNav(parent, { site: BUILT, here: HERE, current: "home" });
  assert.equal(nav.element, header);
  assert.equal(nav.slot, slot);
});
