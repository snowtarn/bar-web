import assert from "node:assert/strict";
import { test } from "node:test";
import { refuseStorage } from "../../shared/fake-storage.mjs";
import {
  addressSpace,
  checkedRelay,
  connectionShown,
  contentProgress,
  DEFAULT_RELAY,
  gameSocketOf,
  relayContent,
  relayFromAddress,
  storedRelay,
  storeRelay,
} from "./relay-client.mjs";

// A localStorage stand-in.
function storage(items = {}) {
  const kept = new Map(Object.entries(items));
  return {
    getItem: (k) => kept.get(k) ?? null,
    setItem: (k, v) => kept.set(k, String(v)),
    removeItem: (k) => kept.delete(k),
    kept,
  };
}

test("the relay's address is https, or http on this machine", () => {
  assert.equal(checkedRelay(" https://relay.example/ "), "https://relay.example");
  assert.equal(checkedRelay("http://localhost:8095"), "http://localhost:8095");
  assert.throws(() => checkedRelay("http://relay.example"), /https/);
  assert.throws(() => checkedRelay("wss://relay.example"), /https/);
  assert.throws(() => checkedRelay("https://relay.example/x"), /host/);
  assert.throws(() => checkedRelay("nope"), /like/);
});

test("the relay is kept in the browser; the default is not", () => {
  const kept = storage();
  assert.equal(storedRelay(kept), DEFAULT_RELAY);
  storeRelay("http://127.0.0.1:8095", kept);
  assert.equal(storedRelay(kept), "http://127.0.0.1:8095");
  storeRelay(DEFAULT_RELAY, kept);
  assert.equal(kept.kept.has("bar-online.relay"), false);
  assert.equal(storedRelay(storage({ "bar-online.relay": "garbage" })), DEFAULT_RELAY);
});

test("the game socket is the relay's /game to the game server", () => {
  assert.equal(
    gameSocketOf("https://relay.example", { host: "1.2.3.4", port: 8452 }),
    "wss://relay.example/game?host=1.2.3.4&port=8452",
  );
  assert.equal(
    gameSocketOf("http://localhost:8095", { host: "1.2.3.4", port: 8452 }),
    "ws://localhost:8095/game?host=1.2.3.4&port=8452",
  );
});

test("the files step says what is still coming", () => {
  assert.equal(contentProgress({ game: { state: "ready" }, map: { state: "ready" } }), null);
  assert.equal(
    contentProgress({
      game: { state: "fetching", done: 1200, total: 18355 },
      map: { state: "queued" },
    }),
    "game: 1,200 of 18,355 files · map: waiting",
  );
});

// A relay's content service as a fetch: each GET answers the next of `answers`.
function fakeContent(answers) {
  const asked = [];
  const fetchPage = async (url, init = {}) => {
    asked.push(`${init.method ?? "GET"} ${new URL(url).pathname}`);
    const body = answers.shift();
    return { ok: true, status: 200, json: async () => body, text: async () => "" };
  };
  return { asked, fetchPage };
}

test("content already there is not asked for", async () => {
  const { asked, fetchPage } = fakeContent([{ game: { state: "ready" }, map: { state: "ready" } }]);
  await relayContent("http://localhost:8095", fetchPage).ensure({ game: "g", map: "m" });
  assert.deepEqual(asked, ["GET /content"]);
});

test("missing content is asked for and followed until it is there", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const fetching = { game: { state: "fetching", done: 1, total: 2 }, map: { state: "ready" } };
  const { asked, fetchPage } = fakeContent([
    { game: { state: "missing" }, map: { state: "ready" } },
    fetching,
    { game: { state: "ready" }, map: { state: "ready" } },
  ]);
  const seen = [];
  const done = relayContent("http://localhost:8095", fetchPage).ensure(
    { game: "g", map: "m" },
    (text) => seen.push(text),
  );
  for (let i = 0; i < 5; i++) {
    await new Promise(setImmediate);
    t.mock.timers.tick(2000);
  }
  await done;
  assert.deepEqual(asked, ["GET /content", "POST /content", "GET /content"]);
  assert.deepEqual(seen, ["game: 1 of 2 files"]);
});

test("a failed fetch says the relay's reason", async () => {
  const failed = { game: { state: "failed", reason: "not a recent test version" } };
  const { fetchPage } = fakeContent([{ game: { state: "missing" } }, failed]);
  await assert.rejects(
    relayContent("http://localhost:8095", fetchPage).ensure({ game: "g", map: "m" }),
    /not a recent test version/,
  );
});

const params = (query) => new URLSearchParams(query);

test("the address's relay= is kept; relay=default forgets it", () => {
  const kept = storage();
  assert.equal(
    relayFromAddress(params("relay=http://localhost:8095"), kept),
    "http://localhost:8095",
  );
  assert.equal(storedRelay(kept), "http://localhost:8095");
  assert.equal(relayFromAddress(params("relay=default"), kept), DEFAULT_RELAY);
  assert.equal(storedRelay(kept), DEFAULT_RELAY);
  assert.equal(relayFromAddress(params("x=1"), kept), null);
  assert.throws(() => relayFromAddress(params("relay=http://relay.example"), kept), /https/);
});

test("a visitor on the hosted relay is not shown the connection; a tester is", () => {
  assert.equal(connectionShown(params(""), storage()), false);
  assert.equal(connectionShown(params("connection"), storage()), true);
  assert.equal(connectionShown(params("relay=default"), storage()), true);
  const local = storage({ "bar-online.relay": "http://localhost:8095" });
  assert.equal(connectionShown(params(""), local), true);
});

test("a relay on this machine is asked for as Chrome's loopback address space", () => {
  assert.deepEqual(addressSpace("http://localhost:8095"), { targetAddressSpace: "loopback" });
  assert.deepEqual(addressSpace("http://127.0.0.1:8095"), { targetAddressSpace: "loopback" });
  assert.deepEqual(addressSpace(DEFAULT_RELAY), {});
});

test("with blocked site data a tester's relay holds for the page", (t) => {
  refuseStorage(t);
  const relay = relayFromAddress(new URLSearchParams("relay=https://relay.example"));
  assert.equal(storedRelay(), relay);
  assert.equal(connectionShown(new URLSearchParams()), true);
  relayFromAddress(new URLSearchParams("relay=default"));
});
