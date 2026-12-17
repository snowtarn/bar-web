import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import {
  isOurOrigin,
  knownOrigins,
  limitBytes,
  ourOrigins,
  overLimit,
  readOrigins,
  recordOrigin,
} from "./host-profile.ts";
import { tempDir } from "./testing.ts";

test("our origins: the sites and local servers", () => {
  for (const origin of [
    "https://bar.snowtarn.dev",
    "http://localhost:8123",
    "http://127.0.0.1:40123",
  ])
    assert.equal(isOurOrigin(origin), true, origin);
});

test("other origins are never ours", () => {
  for (const origin of [
    "https://example.com",
    "https://bar.snowtarn.dev.evil.com",
    "https://localhost:8123",
    "http://localhost",
    "http://192.168.50.2:80",
    "http://192.168.6.2:80",
    "https://mail.google.com",
  ])
    assert.equal(isOurOrigin(origin), false, origin);
});

test("ourOrigins drops others and duplicates", () => {
  const list = ["http://localhost:1", "https://example.com", "http://localhost:1"];
  assert.deepEqual(ourOrigins(list), ["http://localhost:1"]);
});

test("the limit defaults to 5 GiB and can be overridden", () => {
  assert.equal(limitBytes({}), 5 * 1024 ** 3);
  assert.equal(limitBytes({ BAR_WEB_PROFILE_LIMIT_GB: "0.5" }), 0.5 * 1024 ** 3);
  assert.throws(() => limitBytes({ BAR_WEB_PROFILE_LIMIT_GB: "lots" }));
});

test("cleans only when the total exceeds the limit", () => {
  const usages = [
    { origin: "http://localhost:1", bytes: 60 },
    { origin: "http://localhost:2", bytes: 40 },
  ];
  assert.equal(overLimit(usages, 100), false);
  assert.equal(overLimit(usages, 99), true);
});

test("recorded origins are kept once, and only ours", () => {
  const path = join(tempDir(), "origins");
  recordOrigin(path, "http://localhost:5555");
  recordOrigin(path, "http://localhost:5555");
  recordOrigin(path, "https://example.com");
  assert.deepEqual(readOrigins(path), ["http://localhost:5555"]);
  assert.ok(knownOrigins(path).includes("https://bar.snowtarn.dev"));
});
