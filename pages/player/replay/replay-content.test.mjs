import assert from "node:assert/strict";
import { test } from "node:test";
import {
  demoBytes,
  directoryHandle,
  gzip,
  sdpBytes,
  syncResponse,
} from "../../../tests/fixtures/player/replay-files.mjs";
import { BUNDLE_FORMAT, bundleListPath, PACKS_FORMAT, packListPath } from "../data/bundles.mjs";
import { poolContent } from "../data/gzip.mjs";
import { knownPackage, PINNED_GAME } from "../data/pinned-game.mjs";
import { pinnedMap } from "../data/pinned-map.mjs";
import { parseSdp, poolPath, VERSIONS_PATH } from "../data/rapid.mjs";
import { mapArchive } from "../data/replay-info.mjs";
import { FIXED_SETUP } from "../skirmish/setup.mjs";
import { expectedBytes } from "./opfs-cache.mjs";
import {
  contentToDownload,
  copyEntries,
  demoProblems,
  gameContent,
  mapEntry,
  poolEntries,
  replayContent,
  resumedContent,
  shownFirst,
  startEntries,
} from "./replay-content.mjs";
import { folderSource } from "./sources.mjs";

const PACKAGE = "ee4273a7c6d4469932e10dcb26a840a1";
const A = "0123456789abcdef0123456789abcdef";
const B = "fedcba9876543210fedcba9876543210";

const info = {
  id: "d2110b6be48b6517a62afeaa948f0925",
  fileName: "r 1.sdfz",
  engineVersion: "2026.09.03",
  gameVersion: "Beyond All Reason test-32096-66fbac2",
  map: { name: "Supreme Isthmus v2.1", fileName: "supreme_isthmus_v2.1" },
};

const text = (s) => new TextEncoder().encode(s);

// A BAR data folder with one replay, its game (three files, two distinct) and its map.
function barFolder() {
  const script = "[GAME]\n{\n\tmapname=Supreme Isthmus v2.1;\n}\n";
  return {
    [VERSIONS_PATH]: gzip(text(`byar:test,${PACKAGE},,${info.gameVersion}\n`)),
    [`packages/${PACKAGE}.sdp`]: gzip(
      sdpBytes([
        { name: "modinfo.lua", md5: A, size: 1 },
        { name: "objects3d/a.s3o", md5: B, size: 1 },
        { name: "objects3d/b.s3o", md5: B, size: 1 },
      ]),
    ),
    "pool/01/23456789abcdef0123456789abcdef.gz": gzip(text('return { name = "BAR" }\n')),
    "pool/fe/dcba9876543210fedcba9876543210.gz": gzip(text("B")),
    "maps/supreme_isthmus_v2.1.sd7": "MAP",
    "demos/r 1.sdfz": gzip(demoBytes({ script, payloads: [syncResponse(64, 0, 7)] })),
  };
}

test("a replay's content is its demo, versions, package, pool files and map", async () => {
  const content = await replayContent(folderSource(directoryHandle(barFolder())), info);
  assert.deepEqual(
    content.blobs.map((b) => b.name),
    [
      "demos/r 1.sdfz",
      VERSIONS_PATH,
      `packages/${PACKAGE}.sdp`,
      "pool/01/23456789abcdef0123456789abcdef.gz",
      "pool/fe/dcba9876543210fedcba9876543210.gz",
      "maps/supreme_isthmus_v2.1.sd7",
    ],
  );
  assert.equal(content.demoFile, "/content/demos/r 1.sdfz");
  assert.deepEqual(content.expected.demo, [[64, 0, 7]]);
  assert.deepEqual(content.game, {
    package: PACKAGE,
    files: 3,
    poolFiles: 2,
    packagePoolFiles: 2,
  });
});

test("a game without a replay is its versions, package, pool files and map", async () => {
  const folder = barFolder();
  delete folder["demos/r 1.sdfz"];
  const content = await gameContent(folderSource(directoryHandle(folder)), {
    game: info.gameVersion,
    map: info.map,
  });
  assert.deepEqual(
    content.blobs.map((b) => b.name),
    [
      VERSIONS_PATH,
      `packages/${PACKAGE}.sdp`,
      "pool/01/23456789abcdef0123456789abcdef.gz",
      "pool/fe/dcba9876543210fedcba9876543210.gz",
      "maps/supreme_isthmus_v2.1.sd7",
    ],
  );
  assert.equal(content.demoFile, undefined);
});

test("a folder without the game version's pool files is refused by name", async () => {
  const folder = barFolder();
  delete folder["pool/fe/dcba9876543210fedcba9876543210.gz"];
  await assert.rejects(
    replayContent(folderSource(directoryHandle(folder)), info),
    /has no pool\/fe\/dcba9876543210fedcba9876543210.gz/,
  );
});

test("a replay file that disagrees with the API is refused", () => {
  const expected = { map: "Other map", engineVersion: "2025.06.19" };
  assert.deepEqual(demoProblems(expected, info), [
    'the replay file\'s map is "Other map", the API says "Supreme Isthmus v2.1"',
    "the replay file says engine 2025.06.19, the API says 2026.09.03",
  ]);
});

test("a map is kept by name and carries its name as a hint for a pass-through", () => {
  assert.deepEqual(mapEntry(info), {
    path: "maps/supreme_isthmus_v2.1.sd7",
    stamp: "name:supreme_isthmus_v2.1",
    query: "?springname=Supreme%20Isthmus%20v2.1",
    askSize: true,
  });
});

test("a pool file's expected download is a share of its unpacked size", () => {
  const [entry] = poolEntries([{ name: "a.lua", md5: "ab".repeat(16), crc32: 1, size: 1000 }]);
  assert.equal(entry.estimate, 300);
});

const POOL_A = "pool/01/23456789abcdef0123456789abcdef.gz";
const POOL_B = "pool/fe/dcba9876543210fedcba9876543210.gz";
const poolBlobs = (content) =>
  content.blobs.map((b) => b.name).filter((n) => n.startsWith("pool/"));

// The test folder as a source whose cache holds `stored` (paths) from an earlier visit.
function sourceWith(stored = []) {
  const folder = folderSource(directoryHandle(barFolder()));
  return { ...folder, stored: async () => new Set(stored) };
}

// The content of a lazy start from the test folder, and the plan it announced first.
async function lazyContent(stored) {
  const plans = [];
  const onPlan = (plan) => plans.push(plan);
  const content = await replayContent(sourceWith(stored), info, { lazy: true, onPlan });
  return { content, plans };
}

test("a lazy start loads the rule's files, and leaves the models to the background", async () => {
  const { content } = await lazyContent();
  assert.deepEqual(poolBlobs(content), [POOL_A]);
  assert.deepEqual(
    content.background.map((e) => e.path),
    [POOL_B],
  );
  assert.equal(content.game.poolFiles, 1);
  assert.equal(content.packageEntries.length, 2);
  assert.equal(content.mapFile, "supreme_isthmus_v2.1.sd7");
});

test("a lazy start also loads what an earlier visit stored, and does not fetch it again", async () => {
  const { content } = await lazyContent([POOL_B, "pool/00/other.gz"]);
  assert.deepEqual(poolBlobs(content), [POOL_A, POOL_B]);
  assert.deepEqual(content.background, []);
});

test("the plan says how many files come ahead and the models' bytes, before anything is loaded", async () => {
  const { content, plans } = await lazyContent();
  const backgroundBytes = expectedBytes(content.background[0]);
  assert.deepEqual(plans, [{ lazy: true, files: 1, poolFiles: 2, bytes: 0, backgroundBytes }]);
});

test("the archive cache names the package and takes the game's modinfo.lua", async () => {
  const { content } = await lazyContent();
  assert.match(content.cache, new RegExp(`name = "${PACKAGE}.sdp"`));
  assert.match(content.cache, /archivedata = \(function\(\)\nreturn \{ name = "BAR" \}\nend\)\(\)/);
});

test("a map's archive is its file name in lower case, as BAR's file service names it", () => {
  assert.equal(mapArchive("Iron_Isle_V1"), "iron_isle_v1.sd7");
  assert.equal(mapArchive("supreme_isthmus_v2.1"), "supreme_isthmus_v2.1.sd7");
});

// --- bundles ---

const bundle = (sha, md5) => ({ sha256: sha.repeat(64), size: 5, members: [[md5, 0, 5]] });
const bundleList = {
  format: BUNDLE_FORMAT,
  ahead: [bundle("a", A), bundle("c", "c".repeat(32))],
  background: [bundle("b", B)],
};

// The test folder as a data host (an http source) with the package's bundle list, noting the
// paths of each files() call.
function hostWith(list, stored = [], packs = null) {
  const folder = barFolder();
  if (packs) folder[packListPath(PACKAGE)] = JSON.stringify(packs);
  if (list) folder[bundleListPath(PACKAGE)] = JSON.stringify(list);
  const source = folderSource(directoryHandle(folder));
  const calls = [];
  const counted = []; // of the last call: what an earlier one told
  const files = (entries) => {
    calls.push(entries.map((e) => e.path));
    counted.splice(0, Infinity, ...entries.filter((e) => e.counted).map((e) => e.path));
    const bundles = entries.filter((e) => e.bundle);
    return bundles.length > 0 ? bundles.map(() => new Blob()) : source.files(entries);
  };
  return {
    calls,
    counted,
    source: { ...source, kind: "http", files, stored: async () => new Set(stored) },
  };
}

test("with bundles, the bundles of the files ahead come first, alongside the map", async () => {
  const host = hostWith(bundleList);
  await gameContent(host.source, { game: info.gameVersion, map: info.map }, { lazy: true });
  const bundleCall = host.calls.find((paths) => paths.some((p) => p.endsWith(".pack")));
  assert.deepEqual(bundleCall, [`bundles/${"a".repeat(64)}.pack`, "maps/supreme_isthmus_v2.1.sd7"]);
});

test("with bundles, the background is the bundles of the models", async () => {
  const host = hostWith(bundleList);
  const content = await gameContent(
    host.source,
    { game: info.gameVersion, map: info.map },
    { lazy: true },
  );
  assert.deepEqual(
    content.background.map((e) => e.path),
    [`bundles/${"b".repeat(64)}.pack`],
  );
  assert.equal(content.background[0].bundle.sha256, "b".repeat(64));
});

test("a bundle whose files are all stored is not fetched", async () => {
  const host = hostWith(bundleList, [POOL_A]);
  await gameContent(host.source, { game: info.gameVersion, map: info.map }, { lazy: true });
  assert.equal(
    host.calls.flat().some((p) => p.endsWith(".pack")),
    false,
  );
});

test("the plan and the question before it count all that is downloaded: bundles, models and map", async () => {
  const host = hostWith(bundleList);
  const sizeOf = (e) => (e.path.startsWith("maps/") ? 100 : e.size);
  const missing = async (entries) => ({
    bytes: entries.reduce((n, e) => n + sizeOf(e), 0),
    entries: entries.map((e) => ({ ...e, size: sizeOf(e) })),
  });
  const plans = [];
  const wanted = { game: info.gameVersion, map: info.map };
  const source = { ...host.source, missing };
  await gameContent(source, wanted, { lazy: true, onPlan: (plan) => plans.push(plan) });
  assert.equal(plans[0].bytes, 110);
  assert.equal(plans[0].backgroundBytes, 5);
  assert.equal((await contentToDownload(source, wanted)).bytes, 110);
  const picturesOf = async ({ sdpFiles }) => [{ path: "picture", size: sdpFiles.length }];
  assert.equal(
    (await contentToDownload(source, wanted, picturesOf)).entries.at(-1).path,
    "picture",
  );
});

const wantedOf = async (host) => {
  const wanted = { game: info.gameVersion, map: info.map, replay: info };
  const { all, fetched } = await startEntries(host.source, wanted);
  return { all: all.map((e) => e.path), fetched: fetched.map((e) => e.path) };
};
const MAP = "maps/supreme_isthmus_v2.1.sd7";

test("a start needs its game, models, map and replay, and fetches bundles in place of files", async () => {
  const { all, fetched } = await wantedOf(hostWith(bundleList));
  const bundles = ["a", "b"].map((c) => `bundles/${c.repeat(64)}.pack`);
  assert.deepEqual(fetched, [...bundles, MAP, `demos/${info.fileName}`]);
  assert.ok(all.includes(POOL_A));
  assert.ok(fetched.every((path) => all.includes(path)));
});

test("without bundles a start fetches the game's files one by one", async () => {
  const { all, fetched } = await wantedOf(hostWith(null));
  assert.deepEqual(new Set(fetched), new Set(all));
  assert.ok(fetched.includes(POOL_B));
});

test("a data host without bundles gives the files one by one", async () => {
  const host = hostWith(null);
  const content = await gameContent(
    host.source,
    { game: info.gameVersion, map: info.map },
    { lazy: true },
  );
  assert.equal(
    host.calls.flat().some((p) => p.endsWith(".pack")),
    false,
  );
  assert.deepEqual(
    content.background.map((e) => e.path),
    [POOL_B],
  );
});

// --- packs ---

const pack = (sha, md5) => ({ ...bundle(sha, md5), packed: 2 });
const packList = {
  format: PACKS_FORMAT,
  code: [pack("d", A)],
  models: [pack("e", B)],
  legion: [],
  rest: [pack("f", "f".repeat(32))],
  others: [],
};
const packPaths = (entries) => entries.map((e) => e.path);

test("packs are taken before bundles", async () => {
  const host = hostWith(bundleList, [], packList);
  const setup = { game: info.gameVersion, map: info.map };
  const content = await gameContent(host.source, setup, { lazy: true });
  assert.deepEqual(packPaths(content.background), [`packs/${"e".repeat(64)}.pack.br`]);
  assert.ok(host.calls.flat().includes(`packs/${"d".repeat(64)}.pack.br`));
  assert.equal(
    host.calls.flat().some((path) => path.startsWith("bundles/") && path.endsWith(".pack")),
    false,
  );
});

const SLIM = "ab".repeat(16); // the model as the engine keeps it
const engineModels = {
  models: { packs: [pack("9", SLIM)], files: { [B]: { md5: SLIM, crc32: 1, size: 2 } } },
  legion: { packs: [], files: {} },
};
const SETUP = { game: info.gameVersion, map: info.map, faction: "Armada", ais: [] };

// A data host with the engine's own models; `brings` says whether it has their file too.
function modelHost(brings) {
  const host = hostWith(null, [], { ...packList, engineModels });
  const { files } = host.source;
  const own = (e) => e.md5 === SLIM;
  host.source.files = async (entries) => {
    if (entries.some(own) && !brings) throw new Error("not there");
    const read = await files(entries.filter((e) => !own(e)));
    return entries.map((e) => (own(e) ? new Blob(["slim"]) : read.shift()));
  };
  return host;
}

const engineSdp = async ({ blobs }) => {
  const { data } = blobs.find(({ name }) => name.endsWith(".sdp"));
  return parseSdp(await poolContent(data)).map((f) => f.md5);
};

test("a skirmish's engine reads its own models, the page the whole ones", async () => {
  const content = await gameContent(modelHost(true).source, SETUP, { lazy: true });
  assert.deepEqual(await engineSdp(content), [A, SLIM, SLIM]);
  assert.ok(poolBlobs(content).includes(poolPath(SLIM)));
  assert.deepEqual(
    content.sdpFiles.map((f) => f.md5),
    [A, B, B],
  );
});

test("without the engine's own models it starts with the whole ones", async () => {
  const content = await gameContent(modelHost(false).source, SETUP, { lazy: true });
  assert.deepEqual(await engineSdp(content), [A, B, B]);
  assert.deepEqual(packPaths(content.background), [`packs/${"e".repeat(64)}.pack.br`]);
});

test("what the packs just brought, and the map with them, is not told as stored before", async () => {
  const host = hostWith(null, [], packList);
  const setup = { game: info.gameVersion, map: info.map };
  await gameContent(host.source, setup, { lazy: true });
  assert.deepEqual(host.counted, [poolPath(A), "maps/supreme_isthmus_v2.1.sd7"]);
});

test("an engine that cannot ask for a file gets every pack before it starts", async () => {
  const host = hostWith(null, [], packList);
  const setup = { game: info.gameVersion, map: info.map, ais: [] };
  const content = await gameContent(host.source, setup, { lazy: false });
  assert.deepEqual([content.background, content.later], [[], []]);
  assert.ok(host.calls.flat().includes(`packs/${"e".repeat(64)}.pack.br`));
});

test("the page reads the smaller copy of a file that has one", () => {
  const files = ["atlas.dds", "other.dds"].map((name, i) => ({ name, md5: [A, B][i], size: 9 }));
  const copy = { md5: "1".repeat(32), crc32: 7, size: 2 };
  const copies = copyEntries(files, { [A]: copy });
  assert.deepEqual([...copies.keys()], [A]);
  assert.equal(copies.get(A).path, `pool/11/${"1".repeat(30)}.gz`);
  assert.equal(copies.get(A).unpackedSize, 2);
});

test("a version without a pack list, or with a broken one, comes in today's bundles", async () => {
  const setup = { game: info.gameVersion, map: info.map, ais: [] };
  for (const packs of [null, { format: PACKS_FORMAT, code: "?" }]) {
    const content = await gameContent(hostWith(bundleList, [], packs).source, setup, {
      lazy: true,
    });
    assert.deepEqual(packPaths(content.background), [`bundles/${"b".repeat(64)}.pack`]);
    assert.deepEqual([content.later, content.copies.size], [[], 0]);
  }
});

test("a visitor who has the files of the old bundles downloads no pack", async () => {
  const stored = [POOL_A, POOL_B];
  const setup = { game: info.gameVersion, map: info.map, ais: [] };
  const { fetched } = await startEntries(hostWith(bundleList, stored, packList).source, setup);
  assert.deepEqual(
    packPaths(fetched).filter((path) => !stored.includes(path)),
    [MAP],
  );
});

// --- the first setup, of which more is known ---

const PINNED = { game: PINNED_GAME, map: FIXED_SETUP.map };
const PINNED_MAP = "maps/pinewood_derby_v1.sd7";
const noParts = async () => {
  throw new Error("no ranges here");
};

// A data host with the pinned game's package but no list of versions, and the map's archive.
function pinnedHost({ part = async (_, from) => new Uint8Array([from & 255]), stored = [] } = {}) {
  const folder = barFolder();
  const pinned = {
    [`packages/${knownPackage(PINNED_GAME)}.sdp`]: folder[`packages/${PACKAGE}.sdp`],
    [POOL_A]: folder[POOL_A],
    [PINNED_MAP]: "MAP",
  };
  const source = folderSource(directoryHandle(pinned));
  return { ...source, kind: "http", part, stored: async () => new Set(stored) };
}

test("the pinned game starts without the list of all versions", async () => {
  const content = await gameContent(pinnedHost(), PINNED, { lazy: true });
  assert.equal(content.game.package, knownPackage(PINNED_GAME));
});

test("of the pinned map only the parts read first come ahead, the whole while the engine loads", async () => {
  const content = await gameContent(pinnedHost(), PINNED, { lazy: true });
  const { size, parts } = pinnedMap(PINNED.map);
  assert.deepEqual(
    content.lazyMap.parts.map(({ from }) => from),
    parts.map(([from]) => from),
  );
  assert.deepEqual([content.background[0].path, content.background[0].size], [PINNED_MAP, size]);
  assert.ok(content.blobs.every(({ name }) => name !== PINNED_MAP));
  assert.match(content.cache, /name = "pinewood_derby_v1\.sd7"/);
});

test("what a skirmish shows first is fetched in its order, without what the game has not got", () => {
  const file = (name, size, n) => ({ name, size, crc32: n, md5: String(n).repeat(32) });
  const sdpFiles = [
    file("objects3d/Units/ARMMEX.s3o", 10, 1),
    file("unittextures/arm_color.dds", 2 ** 24, 2),
    file("objects3d/Units/ARMCOM.s3o", 10, 3),
    file("objects3d/Units/armfus.s3o", 10, 4),
  ];
  const entries = shownFirst({ ...PINNED, faction: "Armada" }, sdpFiles);
  assert.deepEqual(
    entries.map(({ stamp }) => stamp[0]),
    ["3", "2", "1"],
  );
  assert.ok(entries.every(({ priority }) => priority === "auto"));
});

// The pinned host with a unit script the engine opens first, and packs of code and models. `fails`:
// the script cannot be had.
function resumedHost({ fails = false } = {}) {
  const sdp = sdpBytes([
    { name: "scripts/Units/corcom.cob", md5: A, size: 1 },
    { name: "objects3d/b.s3o", md5: B, size: 1 },
  ]);
  const md5 = knownPackage(PINNED_GAME);
  const folder = {
    [`packages/${md5}.sdp`]: gzip(sdp),
    [packListPath(md5)]: JSON.stringify(packList),
    ...(fails ? {} : { [POOL_A]: gzip(text("SCRIPT")) }),
  };
  const source = folderSource(directoryHandle(folder));
  return { ...source, kind: "http", stored: async () => new Set() };
}

const RESUMED = { ...PINNED, faction: "Armada", ais: [{ ai: "SimpleAI", faction: "Cortex" }] };

test("a resumed game has the scripts that the engine opens first", async () => {
  const content = await resumedContent(resumedHost(), RESUMED);
  assert.deepEqual(poolBlobs(content), [POOL_A]);
});

test("a resumed game starts without them where they cannot be had", async () => {
  const content = await resumedContent(resumedHost({ fails: true }), RESUMED);
  assert.deepEqual(poolBlobs(content), []);
});

test("the code of a resumed game comes before its map, the models after", async () => {
  const { background } = await resumedContent(resumedHost(), RESUMED);
  const code = background.findIndex((e) => e.bundle?.sha256 === "d".repeat(64));
  const map = background.findIndex((e) => e.path === PINNED_MAP);
  const models = background.findIndex((e) => e.bundle?.sha256 === "e".repeat(64));
  assert.ok(code >= 0 && code < map && map < models);
});

test("a host that gives no parts leaves the engine to wait for the whole map", async () => {
  const content = await gameContent(pinnedHost({ part: noParts }), PINNED, { lazy: true });
  assert.deepEqual(content.lazyMap.parts, []);
  assert.equal(content.background[0].path, PINNED_MAP);
});

test("the pinned map is read from the store when it is there", async () => {
  const host = pinnedHost({ part: noParts, stored: [PINNED_MAP] });
  const content = await gameContent(host, PINNED, { lazy: true });
  assert.equal(content.lazyMap, null);
  assert.ok(content.blobs.some(({ name }) => name === PINNED_MAP));
});

test("the packs of the pinned game's code can be left for later, all but what the start reads", async () => {
  const code = pack("d", A);
  const host = pinnedHost();
  const { files } = host;
  const asked = [];
  host.files = async (entries) => {
    asked.push(...entries.map((e) => e.path));
    if (entries[0].path.startsWith("packs/") && entries[0].stamp.length === 32)
      return [new Blob([JSON.stringify({ ...packList, code: [code] })])];
    return files(entries);
  };
  const content = await gameContent(host, PINNED, { lazy: true, packsBeside: true });
  assert.deepEqual(packPaths(content.first), [`packs/${code.sha256}.pack.br`]);
  assert.equal(asked.includes(content.first[0].path), false);
  assert.ok(content.blobs.some(({ name }) => name === POOL_A)); // its modinfo
});

test("on another map every pack is waited for", async () => {
  const { source } = hostWith(null, [], packList);
  const content = await gameContent(source, SETUP, { lazy: true, packsBeside: true });
  assert.deepEqual(content.first, []);
});
