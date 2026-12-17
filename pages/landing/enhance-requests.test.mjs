import assert from "node:assert/strict";
import { test } from "node:test";
import { memoryStorage } from "../shared/fake-storage.mjs";
import { enhanceRequests, requestStates, STORAGE_KEY } from "./enhance-requests.mjs";

const AT = new Date("2026-12-01T10:00:00Z");

test("a request is kept once, with its link and time", () => {
  const storage = memoryStorage();
  const requests = enhanceRequests(storage);
  assert.ok(requests.add({ id: "a", link: "https://x/a" }, AT));
  requests.add({ id: "a", link: "https://x/a" }, AT);
  assert.deepEqual(requests.list(), [{ id: "a", link: "https://x/a", at: AT.toISOString() }]);
  assert.ok(storage.items.has(STORAGE_KEY));
});

test("storage that refuses or holds nonsense does not break the page", () => {
  const full = {
    getItem: () => "{not json",
    setItem: () => {
      throw new Error("quota");
    },
  };
  const requests = enhanceRequests(full);
  assert.deepEqual(requests.list(), []);
  assert.equal(requests.add({ id: "a", link: "a" }, AT), false);
  assert.deepEqual(enhanceRequests(undefined).list(), []);
});

test("a request is ready once its replay is in the index", () => {
  const states = requestStates(
    [
      { id: "a", link: "a", at: "t" },
      { id: "b", link: "b", at: "t" },
    ],
    [{ id: "a", enhanced: true }],
  );
  assert.equal(states[0].entry.id, "a");
  assert.equal(states[1].entry, null);
});
