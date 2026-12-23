import assert from "node:assert/strict";
import { test } from "node:test";
import { tourBuild } from "./tour-build.ts";

const PAGE = "https://site.example/online";
const pause = async () => {};

// A site that serves these builds, one per read, then the last again.
function site(...builds: string[]) {
  const asked: string[] = [];
  const fetchFn = async (url: URL | RequestInfo) => {
    asked.push(String(url));
    return Response.json({ build: builds[Math.min(asked.length, builds.length) - 1] });
  };
  return { asked, wait: { fetchFn, pause, tries: 3 } };
}

test("without an expected build the site's own is read once", async () => {
  const { asked, wait } = site("abc-1");
  assert.equal(await tourBuild(PAGE, wait), "abc-1");
  assert.deepEqual(asked, ["https://site.example/site.json"]);
});

test("an expected build is waited for", async () => {
  const { asked, wait } = site("old-1", "abc-1");
  assert.equal(await tourBuild(PAGE, { ...wait, expected: "abc" }), "abc-1");
  assert.equal(asked.length, 2);
});

test("a site that keeps serving another build fails the tour", async () => {
  const { asked, wait } = site("old-1");
  await assert.rejects(tourBuild(PAGE, { ...wait, expected: "abc" }), /old-1, not abc/);
  assert.equal(asked.length, 3);
});

test("a site that does not say its build has none", async () => {
  const fetchFn = async () => new Response("", { status: 404 });
  assert.equal(await tourBuild(PAGE, { fetchFn }), null);
});
