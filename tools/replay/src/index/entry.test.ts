import assert from "node:assert/strict";
import { test } from "node:test";
import { fakeRecording, fakeStats } from "../testing/recordings.ts";
import {
  aheadFiles,
  buildIndex,
  detailsOf,
  indexEntry,
  replayDate,
  shortGame,
  teamsOf,
} from "./entry.ts";

const GLADE = {
  thumb: "thumbs/glade.png",
  minimap: "maps/glade.minimap.br",
  minimapBytes: 380_000,
};

test("a replay's date is its file name's UTC start time", () => {
  assert.equal(
    replayDate("2026-11-26_22-55-07-134_Isidis crack 1.1_2026.09.03.sdfz"),
    "2026-11-26T22:55:07Z",
  );
  assert.equal(replayDate("whatever.sdfz"), null);
});

test("a replay file named by its id has the date of its header; the file name's date wins", () => {
  const linked = fakeRecording({ fileName: "a".repeat(32) + ".sdfz" });
  assert.equal(indexEntry(linked, null).date, null);
  assert.equal(
    indexEntry({ ...linked, started: "2026-12-05T18:46:12Z" }, null).date,
    "2026-12-05T18:46:12Z",
  );
  const named = { ...fakeRecording(), started: "2020-01-01T00:00:00Z" };
  assert.equal(indexEntry(named, null).date, "2026-11-26T22:55:07Z");
});

test("players are grouped by ally team", () => {
  const stats = fakeStats({
    allyTeams: [
      ["a", "b"],
      ["c", "d"],
      ["e", "f"],
    ],
  });
  assert.deepEqual(teamsOf(stats), [
    ["a", "b"],
    ["c", "d"],
    ["e", "f"],
  ]);
  assert.deepEqual(teamsOf(null), []);
});

test("the game version loses BAR's prefix", () => {
  assert.equal(shortGame("Beyond All Reason test-32071-e1cbffe"), "test-32071-e1cbffe");
});

test("an entry has what the list shows and filters by", () => {
  const entry = indexEntry(fakeRecording({ seconds: 600, map: "Glade" }), GLADE);
  assert.equal(entry.map, "Glade");
  assert.equal(entry.durationS, 600);
  assert.deepEqual(entry.teams, [["alice"], ["bob"]]);
  assert.equal(entry.date, "2026-11-26T22:55:07Z");
  assert.equal(entry.enhanced, true);
  assert.equal(entry.rec, "../recordings/r/2026.09.03/k/");
  assert.equal(entry.thumb, "thumbs/glade.png");
  assert.equal(entry.minimap, "maps/glade.minimap.br");
  assert.equal(entry.activity?.length, 24);
  assert.ok(entry.interest > 0 && entry.interest <= 1);
  assert.equal(entry.details, `${entry.id}.json`);
});

test("an entry keeps only the measures the page reads: no lead changes, no closeness", () => {
  const events = [{ frame: 9000, kind: "tier3" }];
  const entry = indexEntry(fakeRecording({ seconds: 600, events }), GLADE);
  assert.deepEqual(Object.keys(entry.measures ?? {}), ["dpm", "tier3"]);
  assert.equal(entry.measures?.tier3, 1);
});

test("an entry without statistics is listed with no measures and interest 0", () => {
  const entry = indexEntry({ ...fakeRecording(), stats: null }, null);
  assert.equal(entry.interest, 0);
  assert.equal(entry.measures, undefined);
  assert.equal("thumb" in entry, false);
});

test("the first picture's files, at the URLs the watch page uses", () => {
  const rec = "../recordings/r/2026.09.03/k/";
  const ahead = aheadFiles(fakeRecording());
  assert.deepEqual(
    ahead.map((f) => [f.url, f.bytes]),
    [
      [`${rec}manifest.json`, 0],
      [`${rec}start.bin.br?sha256=hash-of-start.bin.br`, 5000],
      [`${rec}heights-coarse.bin.br?sha256=hash-of-heights-coarse.bin.br`, 200],
      [`${rec}worlds/0000.bin.br?sha256=hash-of-worlds/0000.bin.br`, 100],
      [`${rec}chunks/000000.bin.br?sha256=hash-of-chunks/000000.bin.br`, 1000],
      [`${rec}assets.json`, 300],
      ["../content/sha256/aa/aa.gz", 70_000],
    ],
  );
});

test("with the map's minimap file, that is fetched ahead instead of the whole map", () => {
  const ahead = aheadFiles(fakeRecording(), GLADE);
  assert.deepEqual(ahead.at(-1), { url: "maps/glade.minimap.br", bytes: 380_000, kind: "assets" });
  const entry = indexEntry(fakeRecording({ seconds: 80 }), GLADE);
  assert.equal(entry.bytes.first, 5000 + 200 + 100 + 1000 + 300 + 380_000);
});

test("bytes: the whole recording, each world file once, and what the first picture needs", () => {
  const { bytes } = indexEntry(fakeRecording({ seconds: 80 }), null); // 10 chunks, 5 world files
  assert.equal(bytes.recording, 5000 + 2200 + 300 + 5 * 100 + 10 * 1000);
  assert.equal(bytes.first, 5000 + 200 + 100 + 1000 + 300 + 70_000);
});

test("details carry the events and the ahead list", () => {
  const events = [{ frame: 90, kind: "nuke", allyTeam: 1 }];
  const rec = fakeRecording({ events });
  const details = detailsOf(rec, indexEntry(rec, null));
  assert.deepEqual(details.events, events);
  assert.equal(details.ahead.length, 7);
  assert.equal(details.tier, "full");
});

test("the index lists the most interesting first", () => {
  const quiet = indexEntry(fakeRecording({ id: "a".repeat(32), damagePerSecond: 1 }), null);
  const busy = indexEntry(fakeRecording({ id: "b".repeat(32), damagePerSecond: 5000 }), null);
  const index = buildIndex([quiet, busy], "2026-12-01T00:00:00Z");
  assert.equal(index.format, "bar-replay-index");
  assert.equal(index.version, 1);
  assert.deepEqual(
    index.replays.map((r) => r.id),
    [busy.id, quiet.id],
  );
});
