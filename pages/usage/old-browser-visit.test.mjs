import assert from "node:assert/strict";
import { test } from "node:test";
import { memoryStorage } from "../shared/fake-storage.mjs";
import { remember } from "../shared/settings-store.mjs";
import { INLINE_CONFIG_ID } from "../shared/site-config.mjs";
import { checkedEvent } from "./catalogue.mjs";
import { SETTING } from "./config.mjs";
import { decoded, ORIGIN } from "./fake-page.mjs";
import { tellOldBrowser } from "./old-browser-visit.mjs";

const CHROME_79 =
  "Mozilla/5.0 (Linux; Android 9) AppleWebKit/537.36 Chrome/79.0.3945.93 Safari/537.36";
const SITE = { home: "/", pages: { watch: "/replays/watch" }, usage: { events: "/v1/logs" } };

// What an old browser's page at `path` sends: [address, request] for each.
function told({ site = SITE, path = "/", storage = memoryStorage() } = {}) {
  const sent = [];
  const block = { textContent: JSON.stringify(site) };
  const window = {
    document: { getElementById: (id) => (id === INLINE_CONFIG_ID && site ? block : null) },
    location: { origin: ORIGIN, pathname: path },
    navigator: { userAgent: CHROME_79 },
    crypto,
    fetch: async (url, { body }) => sent.push([url, decoded(JSON.parse(body))]),
  };
  tellOldBrowser(window, storage);
  return sent;
}

test("an old browser's visit is one event with its major version", () => {
  const [[url, { session, context, events }], ...more] = told();
  assert.equal(url, `${ORIGIN}/v1/logs`);
  assert.match(session, /^[0-9a-f]{16}$/);
  assert.deepEqual(context, { page: "landing", seq: 0 });
  assert.deepEqual(events, [{ name: "old_browser", browser_major: 79 }]);
  assert.ok(checkedEvent("old_browser", events[0]), "as the catalogue has it");
  assert.deepEqual(more, []);
});

test("the visit says which page it was", () => {
  const pageAt = (path) => told({ path })[0][1].context.page;
  assert.equal(pageAt("/replays/watch/cbb8086b6cc2a20ac6cf46905768f95d"), "watch");
  assert.equal(pageAt("/play"), "engine");
});

test("nothing is sent with statistics switched off, or on a site without them", () => {
  const storage = memoryStorage();
  remember(SETTING, "off", storage);
  assert.deepEqual(told({ storage }), []);
  assert.deepEqual(told({ site: { home: "/" } }), []);
  assert.deepEqual(told({ site: null }), []);
});
