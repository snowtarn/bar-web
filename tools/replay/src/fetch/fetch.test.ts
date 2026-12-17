import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { minimalReplay, tempDir } from "../common/testing.ts";
import type { ReplayDetails } from "./bar-replays.ts";
import { details, type Fetching, fetchFromUrl, fetchReplay, NotFound } from "./fetch.ts";

const ID = "00c0086bcc7d07edcdf280ea14b58aa4";
const NAME = "2026-11-26_23-25-52-788_Supreme Isthmus v2.1_2026.09.03.sdfz";
const DETAILS: ReplayDetails = {
  id: ID,
  fileName: NAME,
  engineVersion: "2026.09.03",
  gameVersion: "Game 1",
  durationMs: 600000,
  startTime: "2026-11-26T23:25:52.000Z",
  Map: { scriptName: "Map A" },
  AllyTeams: [
    { Players: [{ name: "Player One", userId: 4242 }] },
    { Players: [{ name: "Player Two" }] },
  ],
  Spectators: [{ name: "Watcher", userId: 7 }],
};

// BAR's service as a stand-in that counts its requests, and the content fetched, recorded.
function fetching(file: Uint8Array = gzipSync("replay bytes"), known = true) {
  const calls = { requests: 0, content: [] as string[] };
  const f: Fetching = {
    root: tempDir(),
    service: {
      details: async () => {
        calls.requests++;
        return known ? DETAILS : null;
      },
      file: async () => {
        calls.requests++;
        return file;
      },
    },
    fetchContent: (kind, name) => calls.content.push(`${kind} ${name}`),
  };
  return { f, calls };
}

test("fetches the replay, its game and its map, and returns its line", async () => {
  const { f, calls } = fetching();
  const line = await fetchReplay(ID, f);
  assert.equal(line.file, join(f.root, "data", "replays", NAME));
  assert.deepEqual(
    [line.engine, line.game, line.map, line.duration_ms],
    ["2026.09.03", "Game 1", "Map A", 600000],
  );
  assert.deepEqual(calls.content, ["game Game 1", "map Map A"]);
  assert.deepEqual(readFileSync(line.file as string), gzipSync("replay bytes"));
});

test("a second fetch asks the service nothing", async () => {
  const { f, calls } = fetching();
  await fetchReplay(ID, f);
  await fetchReplay(ID, f);
  assert.equal(calls.requests, 2);
});

test("the line names the players and spectators with their account ids, nothing else of them", async () => {
  const { f } = fetching();
  assert.deepEqual((await fetchReplay(ID, f)).people, [
    { name: "Player One", userId: 4242 },
    { name: "Player Two", userId: null },
    { name: "Watcher", userId: 7 },
  ]);
});

test("a broken download is refused and not kept", async () => {
  const { f } = fetching(new TextEncoder().encode("not gzip"));
  await assert.rejects(fetchReplay(ID, f), /not a replay file/);
  assert.ok(!existsSync(join(f.root, "data", "replays", NAME)));
});

test("a broken file kept before is fetched again, without asking for its details", async () => {
  const { f, calls } = fetching();
  const first = await fetchReplay(ID, f);
  writeFileSync(first.file as string, "broken");
  await fetchReplay(ID, f);
  assert.equal(calls.requests, 3);
  assert.deepEqual(readFileSync(first.file as string), Buffer.from(gzipSync("replay bytes")));
});

test("a replay the service does not know is NotFound, and nothing is cached", async () => {
  const { f } = fetching(undefined, false);
  await assert.rejects(details(ID, f), NotFound);
  assert.ok(!existsSync(join(f.root, "cache", "bar-api", `${ID}.json`)));
});

// A replay at a link: the download is a stand-in returning a demo.
const URL_ID = "0123456789abcdef0123456789abcdef";
const LINK = "https://example.test/replays/game.sdfz";

function linked(
  known: boolean,
  replay: Uint8Array = minimalReplay({ seconds: 90, players: ["Ann"] }),
) {
  const { f, calls } = fetching(undefined, known);
  const downloads: string[] = [];
  const download = async (url: string) => {
    downloads.push(url);
    return replay;
  };
  return { f, calls, download, downloads };
}

test("a replay at a link the service does not know is described by its demo", async () => {
  const { f, calls, download } = linked(false);
  const line = await fetchFromUrl(URL_ID, LINK, f, download);
  assert.deepEqual(
    { ...line, file: undefined },
    {
      id: URL_ID,
      engine: "2026.09.03",
      game: "Test Game 1",
      map: "Test Map",
      duration_ms: 90000,
      start_time: "2026-11-18T11:06:40.000Z",
      people: [{ name: "Ann", userId: 100 }],
      file: undefined,
    },
  );
  assert.equal(line.file, join(f.root, "data", "replays", `${URL_ID}.sdfz`));
  assert.deepEqual(calls.content, ["game Test Game 1", "map Test Map"]);
});

test("a replay at a link the service knows takes the service's details", async () => {
  const { f, download } = linked(true);
  f.service.details = async (id) => ({ ...DETAILS, id });
  const line = await fetchFromUrl(URL_ID, LINK, f, download);
  assert.equal(line.duration_ms, 600000);
  assert.deepEqual(line.people[0], { name: "Player One", userId: 4242 });
});

test("the link is downloaded once, details only fetches no content", async () => {
  const { f, calls, download, downloads } = linked(false);
  await fetchFromUrl(URL_ID, LINK, f, download, true);
  await fetchFromUrl(URL_ID, LINK, f, download);
  assert.equal(downloads.length, 1);
  assert.deepEqual(calls.content, ["game Test Game 1", "map Test Map"]);
});

test("a link that is not a replay file is refused and not kept", async () => {
  const { f, download } = linked(false, new TextEncoder().encode("<html>"));
  await assert.rejects(fetchFromUrl(URL_ID, LINK, f, download), /not a replay file/);
  assert.ok(!existsSync(join(f.root, "data", "replays", `${URL_ID}.sdfz`)));
});

test("a link to another replay than the one asked for is refused", async () => {
  const { f, download } = linked(false, minimalReplay({ id: "f".repeat(32) }));
  await assert.rejects(fetchFromUrl(URL_ID, LINK, f, download), /not 0123/);
});
