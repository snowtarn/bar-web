import assert from "node:assert/strict";
import { test } from "node:test";
import {
  engineMismatch,
  fetchReplayInfo,
  indexInfo,
  NotListed,
  REPLAY_API,
  replayInfo,
  requestInfo,
} from "./replay-link.mjs";

const ID = "d2110b6be48b6517a62afeaa948f0925";

const answer = {
  id: ID,
  fileName: "2026-11-28_17-39-30-361_Supreme Isthmus v2.1_2026.09.03.sdfz",
  engineVersion: "2026.09.03",
  gameVersion: "Beyond All Reason test-32096-66fbac2",
  Map: { scriptName: "Supreme Isthmus v2.1", fileName: "supreme_isthmus_v2.1" },
};

test("the API's answer gives file, versions and map", () => {
  assert.deepEqual(replayInfo(answer), {
    id: ID,
    fileName: answer.fileName,
    engineVersion: "2026.09.03",
    gameVersion: "Beyond All Reason test-32096-66fbac2",
    map: { name: "Supreme Isthmus v2.1", fileName: "supreme_isthmus_v2.1" },
  });
});

test("an answer without a map is refused", () => {
  assert.throws(() => replayInfo({ ...answer, Map: undefined }), /no Map/);
});

test("the replay is looked up by id; an unknown id says so", async () => {
  const urls = [];
  const fetchFn = async (url) => {
    urls.push(url);
    return url.endsWith(ID) ? Response.json(answer) : new Response("", { status: 404 });
  };
  assert.equal((await fetchReplayInfo(ID, fetchFn)).fileName, answer.fileName);
  assert.deepEqual(urls, [`https://api.bar-rts.com/replays/${ID}`]);
  await assert.rejects(fetchReplayInfo("0".repeat(32), fetchFn), /does not know replay/);
});

test("only the recording engine version plays the replay", () => {
  const info = replayInfo(answer);
  assert.equal(engineMismatch(info, "2026.09.03"), null);
  assert.match(
    engineMismatch(info, "2025.06.19"),
    /recorded with engine 2026.09.03; this page has engine 2025.06.19/,
  );
});

test("the API's address can be replaced", async () => {
  const urls = [];
  const fetchFn = async (url) => {
    urls.push(url);
    return Response.json(answer);
  };
  await fetchReplayInfo(ID, fetchFn, "/api/replays/");
  assert.deepEqual(urls, [`/api/replays/${ID}`]);
});

const indexEntry = {
  id: ID,
  map: "Supreme Isthmus v2.1",
  mapFile: "supreme_isthmus_v2.1",
  gameVersion: "Beyond All Reason test-32096-66fbac2",
  engine: "2026.09.03",
  demo: `demos/${answer.fileName}`,
};

// A fetch that answers `body` as JSON for one address and 404 for any other.
const serving = (url, body) => async (asked) =>
  asked === url ? { ok: true, status: 200, json: async () => body } : { ok: false, status: 404 };

test("an engine index entry gives what the API's answer gives", () => {
  assert.deepEqual(indexInfo(indexEntry), replayInfo(answer));
});

test("an engine index entry's map thumbnail is carried along", () => {
  assert.equal(indexInfo({ ...indexEntry, thumb: "thumbs/map.jpg" }).thumb, "thumbs/map.jpg");
  assert.deepEqual(indexInfo({ ...indexEntry, teams: [["a"], ["b"]] }).teams, [["a"], ["b"]]);
});

test("an engine index entry without the game version or the map's file is refused", () => {
  assert.throws(() => indexInfo({ ...indexEntry, gameVersion: undefined }), /no gameVersion/);
  assert.throws(() => indexInfo({ ...indexEntry, mapFile: undefined }), /no mapFile/);
});

test("with an engine index the replay is looked up there, not in BAR's API", async () => {
  const index = "https://data.example/replays/engine.json";
  const fetchFn = serving(index, { replays: [indexEntry] });
  const request = { replay: `https://bar-rts.com/replays/${ID}`, index };
  assert.equal((await requestInfo(request, fetchFn)).fileName, answer.fileName);
  await assert.rejects(
    requestInfo({ replay: "f".repeat(32), index }, fetchFn),
    (error) => error instanceof NotListed && /does not list replay/.test(error.message),
  );
});

test("a replay the site's engine index lacks is looked up in the other sources' in order", async () => {
  const index = "https://dev.example/replays/engine.json";
  const other = "https://data.example/replays/engine.json";
  const listed = { ...indexEntry, thumb: "thumbs/map.jpg" };
  const fetchFn = async (asked) =>
    asked === index
      ? { ok: true, status: 200, json: async () => ({ replays: [] }) }
      : serving(other, { replays: [listed] })(asked);
  const info = await requestInfo({ replay: ID, index, indexFallbacks: [other] }, fetchFn);
  assert.equal(info.fileName, answer.fileName);
  assert.equal(info.thumb, "https://data.example/replays/thumbs/map.jpg");
});

test("an engine index that fails is passed over when a later one lists the replay", async () => {
  const other = "https://data.example/replays/engine.json";
  const fetchFn = serving(other, { replays: [indexEntry] }); // the first answers 404
  const request = { replay: ID, index: "https://dev.example/e.json", indexFallbacks: [other] };
  assert.equal((await requestInfo(request, fetchFn)).fileName, answer.fileName);
  await assert.rejects(
    requestInfo({ ...request, indexFallbacks: [] }, fetchFn),
    /the engine index: HTTP 404/,
  );
});

test("details the request carries are not looked up again", async () => {
  const info = indexInfo(indexEntry);
  const nothing = async () => assert.fail("no request");
  assert.equal(await requestInfo({ replay: ID, index: "https://x/", info }, nothing), info);
});

test("without an engine index the API answers", async () => {
  const fetchFn = serving(`${REPLAY_API}${ID}`, answer);
  assert.equal((await requestInfo({ replay: ID }, fetchFn)).gameVersion, answer.gameVersion);
});
