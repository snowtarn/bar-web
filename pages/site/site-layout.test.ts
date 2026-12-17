import assert from "node:assert/strict";
import { test } from "node:test";
import {
  builtPath,
  pageAddressOf,
  REPLAY_PAGES,
  redirectsFile,
  SITE_PAGES,
  START_PAGE,
} from "./site-layout.ts";
import { parseRedirects, redirectFor } from "./site-redirects.ts";

const P = "pages";

test("the pages go under replays/, their code under code/", () => {
  assert.equal(builtPath(`${P}/landing/index.html`), "replays.html");
  assert.equal(builtPath(`${P}/player/viewer/index.html`), "replays/engine.html");
  assert.equal(builtPath(`${P}/player/watch/index.html`), "replays/watch.html");
  assert.equal(builtPath(`${P}/player/skirmish/index.html`), "play.html");
  assert.equal(builtPath(`${P}/player/watch/manifest.webmanifest`), "replays/watch.webmanifest");
  assert.equal(
    builtPath(`${P}/player/watch/watch-2-ABCDEFGH.mjs`),
    "code/player/watch/watch-2-ABCDEFGH.mjs",
  );
  assert.equal(builtPath(`${P}/chunks/c-ABCDEFGH.mjs`), "code/chunks/c-ABCDEFGH.mjs");
  assert.equal(builtPath("site.json"), "site.json");
});

test("a page's source gives its address; any other file none", () => {
  assert.equal(pageAddressOf(`${P}/player/viewer/index.html`), "/replays/engine");
  assert.equal(pageAddressOf(`${P}/landing/index.html`), "/replays");
  assert.equal(pageAddressOf(`${P}/player/skirmish/index.html`), "/play");
  assert.equal(pageAddressOf(`${P}/player/viewer/viewer.css`), null);
});

test("no page's address or file names the repository's folders", () => {
  for (const page of Object.values(SITE_PAGES)) {
    assert.ok(!page.address.includes("tests/"), page.address);
    assert.equal(`/${page.file}`, `${page.address}.html`);
  }
});

test("the root redirects to the landing page, and no page address does", () => {
  const rules = parseRedirects(redirectsFile());
  assert.equal(redirectFor(rules, "/", "?q=a")?.location, `${START_PAGE}?q=a`);
  assert.equal(redirectFor(rules, "/", "")?.status, 302);
  assert.equal(redirectFor(rules, START_PAGE, ""), null);
  for (const page of REPLAY_PAGES) assert.equal(redirectFor(rules, page.address, ""), null);
});

test("a replay's address answers its page: a rewrite, the address and the query kept", () => {
  const rules = parseRedirects(redirectsFile());
  const id = "cbb8086b6cc2a20ac6cf46905768f95d";
  assert.deepEqual(redirectFor(rules, `${SITE_PAGES.watch.address}/${id}`, "?t=8:34"), {
    location: `${SITE_PAGES.watch.address}?t=8:34`,
    status: 200,
  });
  assert.equal(redirectFor(rules, `${SITE_PAGES.engine.address}/${id}`, "")?.status, 200);
});

test("no redirect leads to an address that redirects again", () => {
  const rules = parseRedirects(redirectsFile());
  for (const rule of rules) assert.equal(redirectFor(rules, rule.destination, ""), null);
});

test("with the lobby: /online and /multiplayer go to /lobby for good, a room's address the room page", () => {
  const rules = parseRedirects(redirectsFile(true));
  for (const old of ["/online", "/multiplayer"])
    assert.deepEqual(redirectFor(rules, old, "?relay=x"), {
      location: "/lobby?relay=x",
      status: 301,
    });
  assert.deepEqual(redirectFor(rules, "/room/abcdefghijklmnopqrst", ""), {
    location: "/room",
    status: 200,
  });
  assert.equal(redirectFor(rules, "/room", ""), null);
  assert.equal(redirectFor(rules, "/lobby", ""), null);
  assert.equal(redirectFor(parseRedirects(redirectsFile()), "/online", ""), null, "not without");
});

test("the skirmish's old address goes to Play for good, with or without the lobby", () => {
  for (const online of [false, true])
    assert.deepEqual(redirectFor(parseRedirects(redirectsFile(online)), "/skirmish", "?map=x"), {
      location: "/play?map=x",
      status: 301,
    });
});

test("the open games page is at /games", () => {
  assert.equal(pageAddressOf(`${P}/player/spectate/games.html`), "/games");
  assert.equal(builtPath(`${P}/player/spectate/games.html`), "games.html");
});
