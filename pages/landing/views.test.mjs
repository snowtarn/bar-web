import assert from "node:assert/strict";
import { test } from "node:test";
import { compareWatched, parseCounts, readViews, viewsAddress, viewsLabel } from "./views.mjs";

const HERE = "https://site.example/replays";
const A = "a".repeat(32);
const B = "b".repeat(32);
const site = { usage: { views: "/views" } };

test("the address is the site's path on the page's own origin, or none", () => {
  assert.equal(viewsAddress(site, HERE), "https://site.example/views");
  assert.equal(viewsAddress({}, HERE), null);
  assert.equal(viewsAddress({ usage: { views: "https://other.example/views" } }, HERE), null);
});

test("counts keep valid replay ids with positive whole numbers", () => {
  const body = { counts: { [A]: 12, [B]: 0, nope: 5, [`c${"c".repeat(31)}`]: 1.5 } };
  assert.deepEqual([...parseCounts(body)], [[A, 12]]);
  assert.equal(parseCounts({}), null);
  assert.equal(parseCounts({ counts: [] }), null);
});

test("a failed or malformed answer gives no counts", async () => {
  const answer = (response) => async () => response;
  const ok = (body) => ({ ok: true, json: async () => body });
  assert.deepEqual(
    [...(await readViews(site, HERE, answer(ok({ counts: { [A]: 7 } }))))],
    [[A, 7]],
  );
  assert.equal(await readViews(site, HERE, answer({ ok: false })), null);
  assert.equal(await readViews(site, HERE, answer(ok("text"))), null);
  assert.equal(await readViews(site, HERE, async () => Promise.reject(new Error("offline"))), null);
  assert.equal(await readViews({}, HERE, answer(ok({ counts: {} }))), null);
});

test("the counts are asked for as the page preloads them", async () => {
  const asked = [];
  await readViews(site, HERE, async (_, options) => asked.push(options));
  assert.deepEqual(asked, [{ credentials: "include", mode: "no-cors" }]);
});

test("a count is named short", () => {
  const labels = [1, 7, 999, 1000, 1234, 9999, 12_345, 1_500_000].map(viewsLabel);
  assert.deepEqual(labels, [
    "1 view",
    "7 views",
    "999 views",
    "1k views",
    "1.2k views",
    "9.9k views",
    "12k views",
    "1.5M views",
  ]);
});

test("most watched first, the rest in the fallback's order", () => {
  const counts = new Map([[B, 9]]);
  const entries = [{ id: A }, { id: B }, { id: "c" }];
  const byId = (x, y) => (x.id < y.id ? -1 : 1);
  assert.deepEqual(
    entries.sort(compareWatched(counts, byId)).map((e) => e.id),
    [B, A, "c"],
  );
});
