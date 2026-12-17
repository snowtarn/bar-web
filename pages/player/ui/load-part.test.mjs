import assert from "node:assert/strict";
import { test } from "node:test";
import { loadPart } from "./load-part.mjs";
import { PageProblem } from "./page-problem.mjs";

const online = { navigator: { onLine: true } };
const gone = () => Promise.reject(new TypeError("Failed to fetch dynamically imported module"));

test("a part that loads is handed back", async () => {
  assert.deepEqual(await loadPart(async () => ({ part: 1 }), online), { part: 1 });
});

test("a part gone since the page opened means the site was updated", async () => {
  await assert.rejects(
    loadPart(gone, online),
    (e) => e instanceof PageProblem && e.kind === "updated",
  );
});

test("offline, it says so instead", async () => {
  const offline = { navigator: { onLine: false } };
  await assert.rejects(
    loadPart(gone, offline),
    (e) => e instanceof PageProblem && e.kind === "offline",
  );
});
