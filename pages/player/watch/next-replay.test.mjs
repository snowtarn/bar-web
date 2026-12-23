import assert from "node:assert/strict";
import { test } from "node:test";
import { memoryStorage } from "../../shared/fake-storage.mjs";
import { keepOrder, markOpened } from "../../shared/watch-order.mjs";
import { fetchAhead, kindOf, mostAlike, nextReplay, sizeOfPlayers } from "./next-replay.mjs";

const HERE = "https://bar.example/replays/watch/x";
const [A, B, C, D] = ["a", "b", "c", "d"].map((digit) => digit.repeat(32));
const DUEL = [
  { name: "Amy", allyTeam: 0 },
  { name: "Bo", allyTeam: 1 },
];
const entry = (id, perSide = 1) => ({
  id,
  enhanced: true,
  map: "Isidis",
  teams: [Array(perSide).fill("Amy"), Array(perSide).fill("Bo")],
  durationS: 600,
});

// A site whose list has `best` as the first page of its best order.
function siteWith(best) {
  const files = {
    "/replays/list.json": { orders: { best: { files: ["pages/1.json"] } } },
    "/replays/pages/1.json": { replays: best },
  };
  return async (url) => {
    const body = files[new URL(url).pathname];
    return { ok: body !== undefined, status: 404, json: async () => body };
  };
}

const nextOf = async (id, { best = [], storage = memoryStorage() } = {}) =>
  (await nextReplay({ id, players: DUEL }, HERE, { fetchFn: siteWith(best), storage }))?.id ?? null;

test("the next replay is the list's next, past those opened before", async () => {
  const storage = memoryStorage();
  keepOrder([entry(A), entry(B, 8), entry(C)], A, storage);
  assert.equal(await nextOf(A, { storage }), B);
  markOpened(B, storage);
  assert.equal(await nextOf(A, { storage }), C);
});

test("without a list it is a good recent one of the same kind, not opened before", async () => {
  const storage = memoryStorage();
  const best = [entry(D, 8), entry(A), entry(B), entry(C)];
  assert.equal(await nextOf(A, { best, storage }), B);
  markOpened(B, storage);
  assert.equal(await nextOf(A, { best, storage }), C);
  markOpened(C, storage);
  assert.equal(await nextOf(A, { best, storage }), D);
});

test("a list that does not load, or has nothing new, gives none", async () => {
  assert.equal(await nextOf(A), null);
  assert.equal(await nextOf(A, { best: [entry(A)] }), null);
  assert.equal(await nextOf(A, { best: [{ id: B }] }), null);
});

test("it opens where the landing page's card would", async () => {
  const { href, map, size } = await nextReplay({ id: A, players: DUEL }, HERE, {
    fetchFn: siteWith([entry(B)]),
    storage: memoryStorage(),
  });
  assert.match(href, new RegExp(`^https://bar.example/.*${B}$`));
  assert.deepEqual([map, size], ["Isidis", "1v1"]);
});

test("the same size is most alike, then the same kind", () => {
  const sizes = (...all) => all.map((size) => ({ size }));
  assert.equal(mostAlike(sizes("1v1", "7v7", "8v8"), "8v8").size, "8v8");
  assert.equal(mostAlike(sizes("1v1", "7v7"), "8v8").size, "7v7");
  assert.equal(mostAlike(sizes("1v1"), "8v8").size, "1v1");
  assert.deepEqual(["1v1", "3v4", "5v5", "1v1v1"].map(kindOf), ["duel", "small", "large", "ffa"]);
  assert.equal(sizeOfPlayers(DUEL), "1v1");
});

// A recording: a start file, the map's coarse heights and two chunks with a world file each, from 0 and 10 s on.
const RECORDING = {
  frames: { first: 0, perSecond: 30 },
  start: { file: "start.bin.br", sha256: "s" },
  heights: { coarse: { file: "coarse.bin.br", sha256: "h" } },
  worlds: [0, 1].map((i) => ({ file: `worlds/w${i}.bin.br`, sha256: `w${i}` })),
  chunks: [0, 1].map((i) => ({
    file: `chunks/c${i}.bin.br`,
    sha256: `c${i}`,
    firstFrame: i * 300,
    world: i,
  })),
};

/** A site with one replay, `B`, recorded as `manifest`; `asked` is what was fetched of it. */
function siteOf(manifest) {
  const asked = [];
  const ahead = [{ kind: "recording", url: `../recordings/${B}/e/k/manifest.json`, bytes: 1 }];
  const files = {
    [`/replays/${B}.json`]: { id: B, ahead },
    [`/recordings/${B}/e/k/manifest.json`]: manifest,
  };
  const fetchFn = async (url, { priority } = {}) => {
    const { pathname } = new URL(url);
    if (priority) asked.push([pathname.split("/").at(-1), priority]);
    const body = files[pathname];
    return { ok: body !== undefined, json: async () => body, blob: async () => new Blob([]) };
  };
  return { asked, fetchFn };
}

test("the first files of a next replay are fetched ahead, from its start time", async () => {
  const { asked, fetchFn } = siteOf(RECORDING);
  await fetchAhead(`https://bar.example/replays/watch/${B}?t=0:12`, { fetchFn });
  assert.deepEqual(asked, [
    ["manifest.json", "low"],
    ["start.bin.br", "low"],
    ["coarse.bin.br", "low"],
    ["w1.bin.br", "low"],
    ["c1.bin.br", "low"],
  ]);
});
