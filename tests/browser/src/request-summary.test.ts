import assert from "node:assert/strict";
import { test } from "node:test";
import { summarizeRequests } from "./request-summary.ts";

test("requests are counted in all, by origin and by engine package", () => {
  const get = (url: string) => ({ url, method: "GET" });
  const summary = summarizeRequests([
    get("https://site.example/a.js"),
    get("https://site.example/b.js"),
    get("https://data.example/x?y=1"),
    get("https://data.example/engine/e1/spring-headless.wasm"),
    get("https://site.example/engine/e1-ABCDEFGH/spring-headless.js"),
  ]);
  assert.deepEqual(summary, {
    total: 5,
    byOrigin: { "https://site.example": 3, "https://data.example": 2 },
    byEngine: { e1: 2 },
  });
});
