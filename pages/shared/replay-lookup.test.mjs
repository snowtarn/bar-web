import assert from "node:assert/strict";
import { test } from "node:test";
import { pagesOf } from "./page-addresses.mjs";
import { findMirrored, findRecorded, recordedOf } from "./replay-lookup.mjs";

const ID = "cbb8086b6cc2a20ac6cf46905768f95d";
const REC = `../recordings/${ID}/2026.09.03/i12-f4-full-8d169b4e/`;

// A details file as tools/replay/src/index writes it (the fields the lookup reads).
const DETAILS = {
  id: ID,
  fileName: "2026-12-16_04-40-54-941_Isidis Crack 1.1_2026.09.03.sdfz",
  teams: [{ team: 0, allyTeam: 1, name: "Amy" }],
  ahead: [
    { url: `${REC}manifest.json`, bytes: 0, kind: "recording" },
    { url: `${REC}header.bin.br?sha256=ab`, bytes: 47, kind: "recording" },
    { url: "maps/isidis-crack-1-1.minimap.br", bytes: 35, kind: "assets" },
  ],
};

test("a details file gives the recording's folder, the map's minimap, its file and players", () => {
  assert.deepEqual(recordedOf(DETAILS), {
    id: ID,
    enhanced: true,
    rec: REC,
    minimap: "maps/isidis-crack-1-1.minimap.br",
    fileName: DETAILS.fileName,
    players: [{ name: "Amy", allyTeam: 1 }],
  });
});

const PAGES = pagesOf(new URLSearchParams(), "https://bar.example/landing/", {
  data: "https://data.example/",
});

test("details naming a recording elsewhere, or an id that is not one, give nothing", async () => {
  const elsewhere = {
    id: ID,
    ahead: [{ url: "https://evil.example/r/manifest.json", bytes: 0, kind: "recording" }],
  };
  const asked = [];
  const answer = async (url) => {
    asked.push(url);
    return new Response(JSON.stringify(elsewhere));
  };
  assert.equal(await findRecorded(ID, PAGES, answer), null);
  assert.equal(await findRecorded("//evil.example/x", PAGES, answer), null);
  assert.equal(asked.length, 1);
});

test("a details file without a recording's manifest gives nothing", () => {
  assert.equal(recordedOf({ id: ID, ahead: [] }), null);
  assert.equal(recordedOf(null), null);
});

test("the details file is looked for beside the list's head; none or an error is no recording", async () => {
  const asked = [];
  const answer = (status, body) => async (url) => {
    asked.push(url);
    return new Response(JSON.stringify(body), { status });
  };
  const base = PAGES;
  assert.equal(
    (await findRecorded(ID, base, answer(200, DETAILS)))?.rec,
    `https://data.example/recordings/${ID}/2026.09.03/i12-f4-full-8d169b4e/`,
  );
  assert.equal(asked[0], `https://data.example/replays/${ID}.json`);
  assert.equal(await findRecorded(ID, base, answer(404, {})), null);
  assert.equal(
    await findRecorded(ID, base, async () => {
      throw new Error("offline");
    }),
    null,
  );
});

const TWO = pagesOf(new URLSearchParams(), "https://bar.example/landing/", {
  data: "https://dev.example/",
  fallbackData: ["https://data.example/"],
});

// Answers DETAILS for the sources in `has`, 404 for the rest, and throws for those in `fail`.
const sources =
  ({ has = [], fail = [] }) =>
  async (url) => {
    const origin = new URL(url).origin;
    if (fail.includes(origin)) throw new Error("offline");
    return new Response(JSON.stringify(DETAILS), { status: has.includes(origin) ? 200 : 404 });
  };
const recOf = async (answer) => (await findRecorded(ID, TWO, answer))?.rec ?? null;

test("a replay comes from the first data source that has it, its addresses from that source", async () => {
  const both = sources({ has: ["https://dev.example", "https://data.example"] });
  assert.match(await recOf(both), /^https:\/\/dev\.example\/recordings\//);
  const later = sources({ has: ["https://data.example"] });
  assert.match(await recOf(later), /^https:\/\/data\.example\/recordings\//);
  assert.equal(await recOf(sources({})), null);
});

test("a data source that fails leaves the replay to the next", async () => {
  const answer = sources({ has: ["https://data.example"], fail: ["https://dev.example"] });
  assert.match(await recOf(answer), /^https:\/\/data\.example\/recordings\//);
});

const answering = (body) => async () => new Response(JSON.stringify(body));

test("a mirrored replay is found in the engine index by its id", async () => {
  const fetchFn = answering({ replays: [{ id: ID, playable: true }] });
  assert.deepEqual(await findMirrored(ID, PAGES, fetchFn), { id: ID, playable: true });
});

test("a replay no engine index has, or an index that fails, gives nothing", async () => {
  assert.equal(await findMirrored(ID, PAGES, answering({ replays: [] })), null);
  const failing = async () => {
    throw new Error("offline");
  };
  assert.equal(await findMirrored(ID, PAGES, failing), null);
  assert.equal(await findMirrored("nope", PAGES, answering({ replays: [] })), null);
});
