import assert from "node:assert/strict";
import { test } from "node:test";
import { sessionId, switchedOff, usageConfig } from "./config.mjs";

const ORIGIN = "https://site.example";
const TOKEN = "0123456789abcdef0123456789abcdef";

test("an events address is made whole against the page's origin", () => {
  const events = (address) => usageConfig({ usage: { events: address } }, ORIGIN).events;
  assert.equal(events("https://api.example/events"), "https://api.example/events");
  assert.equal(events("/events"), "https://site.example/events");
});

test("statistics are on only where the site names an events address or a Web Analytics token", () => {
  assert.deepEqual(usageConfig({ usage: { webAnalytics: TOKEN } }, ORIGIN), {
    events: null,
    webAnalytics: TOKEN,
  });
  assert.equal(usageConfig({}, ORIGIN), null);
  assert.equal(usageConfig(null, ORIGIN), null);
  assert.deepEqual(usageConfig({ usage: { events: "https://api.example/events" } }, ORIGIN), {
    events: "https://api.example/events",
    webAnalytics: null,
  });
});

test("only the device's choice turns statistics off", () => {
  assert.equal(switchedOff(null), false);
  assert.equal(switchedOff("on"), false);
  assert.equal(switchedOff("off"), true);
});

test("a session id is 16 random hexadecimal digits", () => {
  const crypto = { getRandomValues: (a) => a.fill(171) };
  assert.equal(sessionId(crypto), "abababababababab");
  assert.match(sessionId(), /^[0-9a-f]{16}$/);
  assert.notEqual(sessionId(), sessionId());
});
