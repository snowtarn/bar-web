import assert from "node:assert/strict";
import { test } from "node:test";
import {
  framedHostAddress,
  framedSkirmishAddress,
  framedViewerAddress,
  onlinePages,
  withEngine,
} from "./viewer-link.mjs";

const REPO = onlinePages("http://localhost:8141/pages/player/spectate/index.html", {});
const BUILT = onlinePages("https://site.example/online", {
  pages: { engine: "/replays/engine", skirmish: "/skirmish", online: "/online" },
});
const LIST = "http://localhost:8141/pages/player/spectate/index.html?manifest=%2Fmanifest.json";

test("the pages are the repository's, or the built site's", () => {
  assert.equal(REPO.engine, "http://localhost:8141/pages/player/viewer/index.html");
  assert.deepEqual(BUILT, {
    online: "https://site.example/online",
    engine: "https://site.example/replays/engine",
    skirmish: "https://site.example/skirmish",
  });
});

test("a parameter of the page's own is not doubled", () => {
  const address = framedViewerAddress(`${LIST}&net=x&luaui=stub`, REPO);
  assert.equal(new URL(address).searchParams.getAll("net").join(), "parent");
  assert.equal(new URL(address).searchParams.get("luaui"), "stub");
});

test("a room joined as a player names no AI", () => {
  assert.equal(
    framedSkirmishAddress("https://site.example/online", BUILT, {}),
    "https://site.example/skirmish?net=parent&play=1",
  );
});

test("in the online page's frame the game pages take net=parent, no route and no relay", () => {
  const asked = `${LIST}&pick=first&relay=http%3A%2F%2Flocalhost%3A8095&connection`;
  const viewer = new URL(framedViewerAddress(asked, REPO));
  assert.deepEqual(Object.fromEntries(viewer.searchParams), {
    manifest: "/manifest.json",
    net: "parent",
    luaui: "barui",
  });
  const skirmish = new URL(framedSkirmishAddress(LIST, BUILT, { ai: "SimpleAI" }));
  assert.equal(skirmish.pathname, "/skirmish");
  assert.deepEqual(Object.fromEntries(skirmish.searchParams), {
    manifest: "/manifest.json",
    net: "parent",
    play: "1",
    ai: "SimpleAI",
  });
});

test("a room by link's host hosts in the skirmish page; the room's id stays the online page's", () => {
  const here = "https://site.example/online?room=abcdefghijklmnopqrst";
  assert.equal(framedHostAddress(here, BUILT), "https://site.example/skirmish?room=host");
  assert.equal(
    framedSkirmishAddress(here, BUILT, {}),
    "https://site.example/skirmish?net=parent&play=1",
  );
});

test("a framed address names the game's engine version where it is known", () => {
  const address = "https://s.example/replays/engine?net=parent";
  assert.equal(withEngine(address, "2026.09.03"), `${address}&engine=2026.09.03`);
  assert.equal(withEngine(address, undefined), address);
});
