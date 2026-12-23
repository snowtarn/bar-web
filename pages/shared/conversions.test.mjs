import assert from "node:assert/strict";
import { test } from "node:test";
import { markedUnpublished, readConversion, requestConversion } from "./conversions.mjs";

const ID = "cbb8086b6cc2a20ac6cf46905768f95d";
const PATH = "/api/conversions";
const DATE = "Thu, 03 Dec 2026 12:02:00 GMT";
const WAITING = {
  ok: true,
  state: "waiting",
  requested: "2026-12-03T12:00:00Z",
  readyAt: "2026-12-03T12:10:00Z",
  map: "Isidis crack 1.1",
  teams: [["Amy"], ["Bo"]],
};

const answering = (body, init = {}) => {
  const asked = [];
  const fetchFn = async (url, options) => {
    asked.push({ url, ...options });
    return Response.json(body, { headers: { date: DATE }, ...init });
  };
  return { asked, fetchFn, now: () => 5 };
};

test("a waiting replay's times are counted on the server's clock", async () => {
  const waiting = await readConversion(PATH, ID, answering(WAITING));
  assert.deepEqual(waiting, {
    state: "waiting",
    leftMs: 8 * 60_000,
    waitedMs: 2 * 60_000,
    expectedMs: 10 * 60_000,
    answeredAt: 5,
    map: WAITING.map,
    teams: WAITING.teams,
  });
});

test("a failed conversion keeps its reason, asked for again too", async () => {
  const failed = { state: "failed", reason: "desync" };
  assert.deepEqual(await readConversion(PATH, ID, answering({ ok: true, ...failed })), failed);
  assert.deepEqual(await requestConversion(PATH, ID, answering({ ok: true, ...failed })), failed);
});

test("an answer that is no state is none, and texts of another kind are left out", async () => {
  assert.equal(await readConversion(PATH, ID, answering({ state: "odd" })), null);
  assert.equal(await readConversion(PATH, ID, answering({ ...WAITING, readyAt: "soon" })), null);
  assert.equal(
    await readConversion(PATH, ID, answering({ state: "ready" }, { status: 404 })),
    null,
  );
  const odd = answering({ ...WAITING, map: 7, teams: [["Amy", {}], null] });
  const { map, teams } = await readConversion(PATH, ID, odd);
  assert.deepEqual([map, teams], ["", [["Amy"], []]]);
});

test("a request sends the id alone, and a refusal keeps its reason and number", async () => {
  const site = answering({ ok: false, error: "too_short", limit: 5 }, { status: 422 });
  assert.deepEqual(await requestConversion(PATH, ID, site), { error: "too_short", limit: 5 });
  assert.deepEqual([site.asked[0].url, site.asked[0].body], [PATH, JSON.stringify({ id: ID })]);
  const { state } = await requestConversion(PATH, ID, answering(WAITING, { status: 202 }));
  assert.equal(state, "waiting");
});

test("a request that does not arrive, or an answer that is no JSON, failed", async () => {
  const offline = async () => {
    throw new TypeError("offline");
  };
  const page = async () => new Response("<html>", { status: 404 });
  for (const fetchFn of [offline, page]) {
    assert.deepEqual(await requestConversion(PATH, ID, { fetchFn }), { error: "failed" });
    assert.equal(await readConversion(PATH, ID, { fetchFn }), null);
  }
});

test("the Worker's mark on the page says that the replay is not published", () => {
  const marked = { querySelector: (what) => (what.includes("replay-state") ? {} : null) };
  assert.equal(markedUnpublished(marked), true);
  assert.equal(markedUnpublished({ querySelector: () => null }), false);
  assert.equal(markedUnpublished(undefined), false);
});
