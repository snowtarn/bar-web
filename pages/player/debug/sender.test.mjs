import assert from "node:assert/strict";
import { test } from "node:test";
import { createSender, endpointUrl } from "./sender.mjs";

const ORIGIN = "http://192.168.1.5:8141";

test("the endpoint is the page's own origin, with the session", () => {
  assert.equal(endpointUrl(ORIGIN, "/debug/log", "abc123456"), `${ORIGIN}/debug/log?s=abc123456`);
});

test("an endpoint on another origin is refused when the sender is made", () => {
  for (const other of [
    "http://evil.example/debug/log",
    "//evil.example/x",
    "https://192.168.1.5:8141/x",
  ])
    assert.throws(
      () => createSender({ origin: ORIGIN, endpoint: other, session: "abc123456" }),
      /origin/,
    );
});

test("a batch is posted with keepalive, with the credentials of the page's own origin", async () => {
  const asked = [];
  const net = {
    fetch: async (url, init) => {
      asked.push({ url, init });
      return { ok: true, status: 204 };
    },
  };
  const sender = createSender({ origin: ORIGIN, session: "abc123456", net });
  assert.deepEqual(await sender.send('{"a":1}\n'), { ok: true, status: 204, refused: false });
  assert.equal(asked[0].url, `${ORIGIN}/debug/log?s=abc123456`);
  assert.equal(asked[0].init.keepalive, true);
  assert.equal(asked[0].init.credentials, "same-origin");
});

test("a 404 or 413 is a refusal, a network error is not", async () => {
  const answering = (status) => ({ fetch: async () => ({ ok: false, status }) });
  const sender = (net) => createSender({ origin: ORIGIN, session: "abc123456", net });
  assert.equal((await sender(answering(404)).send("x")).refused, true);
  assert.equal((await sender(answering(413)).send("x")).refused, true);
  assert.equal((await sender(answering(500)).send("x")).refused, false);
  const broken = { fetch: async () => Promise.reject(new Error("offline")) };
  assert.deepEqual(await sender(broken).send("x"), { ok: false, status: 0, refused: false });
});

test("the last batch goes by sendBeacon to the same URL", () => {
  const beacons = [];
  const net = { navigator: { sendBeacon: (url, blob) => beacons.push([url, blob.size]) || true } };
  createSender({ origin: ORIGIN, session: "abc123456", net }).last("12345");
  assert.deepEqual(beacons, [[`${ORIGIN}/debug/log?s=abc123456`, 5]]);
});
