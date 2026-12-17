import assert from "node:assert/strict";
import { test } from "node:test";
import { SITE_CONFIG_VERSION } from "../../shared/site-config.mjs";
import { destinationName, loadEndpoint, resolveEndpoint } from "./endpoint.mjs";

const ORIGIN = "https://bar.example";

test("a site that names no address takes no feedback", () => {
  assert.equal(resolveEndpoint({}, ORIGIN), null);
  assert.equal(resolveEndpoint({ data: "https://data.example/" }, ORIGIN), null);
});

test("a path on this site is taken", () => {
  assert.equal(resolveEndpoint({ feedback: "/feedback" }, ORIGIN), "https://bar.example/feedback");
});

test("an https address on another origin is taken", () => {
  const url = "https://api.bar.example/feedback";
  assert.equal(resolveEndpoint({ feedback: url }, ORIGIN), url);
});

test("the address is read from the site's configuration; none, or none readable, is off", async () => {
  const urls = [];
  const net = (response) => ({
    fetch: async (url) => {
      urls.push(String(url));
      return response;
    },
  });
  const config = { version: SITE_CONFIG_VERSION, feedback: "/feedback" };
  const found = { ok: true, json: async () => config };
  assert.equal(await loadEndpoint(ORIGIN, net(found)), "https://bar.example/feedback");
  assert.deepEqual(urls, ["https://bar.example/site.json"]);
  assert.equal(await loadEndpoint(ORIGIN, net({ ok: false })), null);
  const refused = { ok: true, json: async () => ({ ...config, feedback: "http://x.example/" }) };
  assert.equal(await loadEndpoint(ORIGIN, net(refused)), null);
  const broken = { ok: true, json: async () => Promise.reject(new Error("not json")) };
  assert.equal(await loadEndpoint(ORIGIN, net(broken)), null);
});

test("the privacy line's receiver is this site or the other host", () => {
  assert.equal(destinationName("https://bar.example/feedback", ORIGIN), "this site");
  assert.equal(destinationName("https://api.bar.example/feedback", ORIGIN), "api.bar.example");
  assert.equal(destinationName(null, ORIGIN), "this site");
});
