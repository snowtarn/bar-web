import assert from "node:assert/strict";
import { test } from "node:test";
import { elsewhere, extraHeaders, forbiddenRequest } from "./origins.ts";

const ORIGINS = ["http://pages.example", "https://data.example"];

test("requests to the named origins are fine", () => {
  assert.equal(elsewhere("http://pages.example/a.js", ORIGINS), null);
  assert.equal(elsewhere("https://data.example/replays/index.json", ORIGINS), null);
});

test("local addresses are fine", () => {
  assert.equal(elsewhere("data:text/plain,x", ORIGINS), null);
  assert.equal(elsewhere("blob:http://pages.example/0a1b", ORIGINS), null);
});

test("a request to any other origin is named", () => {
  assert.equal(
    elsewhere("https://cdn.example/x.js", ORIGINS),
    "request to another origin: https://cdn.example/x.js",
  );
});

test("extra headers are a JSON object of strings", () => {
  assert.equal(extraHeaders(undefined), null);
  assert.deepEqual(extraHeaders('{"X-Login":"a"}'), { "X-Login": "a" });
  assert.throws(() => extraHeaders("{}"));
  assert.throws(() => extraHeaders('{"X":1}'));
});

test("a request for a forbidden part of an address is named", () => {
  const engines = ["/engine/barb-1/"];
  assert.equal(forbiddenRequest("http://a.example/engine/1/x.wasm", engines), null);
  assert.match(
    forbiddenRequest("http://a.example/engine/barb-1/x.wasm", engines) ?? "",
    /must not touch/,
  );
});
