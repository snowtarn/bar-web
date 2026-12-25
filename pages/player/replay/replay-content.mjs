// Everything one replay needs from a content source (sources.mjs): the replay
// file, its game version's rapid package and pool files, and its map. Returns
// the files for the engine's /content mount and what the run must reproduce.

import {
  bundleListPath,
  bundlePath,
  packListPath,
  parseBundleList,
  parsePackList,
} from "../data/bundles.mjs";
import { expectedFromDemo } from "../data/demo.mjs";
import { gunzip, poolContent } from "../data/gzip.mjs";
import {
  packageOf,
  packagePath,
  parseSdp,
  poolFiles,
  poolPath,
  VERSIONS_PATH,
} from "../data/rapid.mjs";
import { mapArchive } from "../data/replay-info.mjs";
import { packageCache } from "./archive-cache.mjs";
import { expectedBytes } from "./opfs-cache.mjs";
import { fetchPlan, MODINFO } from "./prefetch.mjs";
import { ALL_AHEAD, packGroupsFor, planWithPacks } from "./start-packs.mjs";

export const CONTENT_MOUNT = "/content";

export function demoPath(info) {
  return `demos/${info.fileName}`;
}

// BAR maps are kept by the launcher's name (supreme_isthmus_v2.1.sd7).
export function mapEntry(info) {
  return {
    path: `maps/${mapArchive(info.map.fileName)}`,
    stamp: `name:${info.map.fileName}`,
    query: `?springname=${encodeURIComponent(info.map.name)}`,
    askSize: true,
  };
}

// Packed size is about this share of the unpacked size the package lists (measured on BAR's
// package: 0.24 for scripts and definitions, 0.43 for models).
const PACKED_RATIO = 0.3;

// The hash is the stamp, and what a stored file is checked against.
export function poolEntries(sdpFiles) {
  return poolFiles(sdpFiles).map(({ path, name, md5, crc32, unpackedSize }) => ({
    path,
    name,
    stamp: md5,
    md5,
    crc32,
    unpackedSize,
    estimate: Math.round(unpackedSize * PACKED_RATIO),
  }));
}

// The page's own reads of the files that have a smaller copy (data/bundles.mjs `smaller`): by the
// file's md5, the copy's entry.
export const copyEntries = (sdpFiles, smaller = {}) =>
  new Map(
    sdpFiles
      .filter(({ md5 }) => smaller[md5])
      .map(({ name, md5 }) => [md5, poolEntries([{ name, ...smaller[md5] }])[0]]),
  );

// `bytes`: all that the source still has to send, `backgroundBytes` of them while the engine loads.
export function loadPlan({ lazy, files, poolFiles, bytes = 0, backgroundBytes = 0 }) {
  if (!lazy) return { lazy, files: poolFiles, poolFiles, bytes };
  return { lazy, files, poolFiles, bytes, backgroundBytes };
}

export function demoProblems(expected, info) {
  const problems = [];
  if (expected.map !== info.map.name)
    problems.push(`the replay file's map is "${expected.map}", the API says "${info.map.name}"`);
  if (expected.engineVersion !== info.engineVersion)
    problems.push(
      `the replay file says engine ${expected.engineVersion}, the API says ${info.engineVersion}`,
    );
  return problems;
}

async function one(source, entry) {
  const [file] = await source.files([entry]);
  return file;
}

const demoEntry = (info) => ({ path: demoPath(info), stamp: info.fileName });

async function readExpected(source, info) {
  const entry = demoEntry(info);
  const file = await one(source, entry);
  const expected = expectedFromDemo(await gunzip(file), info.fileName);
  const problems = demoProblems(expected, info);
  if (problems.length > 0) throw new Error(problems.join("; "));
  return { entry, file, expected };
}

async function readPackage(source, gameVersion) {
  const versionsEntry = { path: VERSIONS_PATH };
  const versions = await one(source, versionsEntry);
  const md5 = packageOf(new TextDecoder().decode(await gunzip(versions)), gameVersion);
  const sdpEntry = { path: packagePath(md5), stamp: md5 };
  const sdp = await one(source, sdpEntry);
  return {
    md5,
    sdpFiles: parseSdp(await gunzip(sdp)),
    read: [
      [versionsEntry, versions],
      [sdpEntry, sdp],
    ],
  };
}

// WORKERFS names are relative to the mount point (a leading "/" adds an empty directory).
const blob = ([entry, data]) => ({ name: entry.path, data });

function entriesOf(packageEntries, files) {
  const byMd5 = new Map(packageEntries.map((e) => [e.md5, e]));
  return [...new Set(files.map((f) => f.md5))].map((md5) => byMd5.get(md5));
}

// A lazy start's pool entries (prefetch.mjs): `ahead` loads before the engine starts,
// `background` while it runs.
async function lazyEntries(source, sdpFiles, packageEntries) {
  const plan = fetchPlan(sdpFiles);
  const stored = (await source.stored?.()) ?? new Set();
  const planned = entriesOf(packageEntries, plan.ahead);
  const known = new Set(planned.map((e) => e.md5));
  const ahead = [
    ...planned,
    ...packageEntries.filter((e) => !known.has(e.md5) && stored.has(e.path)),
  ];
  const loaded = new Set(ahead.map((e) => e.md5));
  const background = entriesOf(packageEntries, plan.background).filter((e) => !loaded.has(e.md5));
  return { ahead, background };
}

async function readList(source, path, md5, parse) {
  if (source.kind !== "http") return null;
  try {
    return parse(await (await one(source, { path, stamp: md5 })).text());
  } catch {
    return null; // a data host without it
  }
}

function bundlesFor(bundles, entries, stored) {
  const wanted = new Set(entries.filter((e) => !stored.has(e.path)).map((e) => e.md5));
  return bundles
    .filter((b) => b.members.some(([md5]) => wanted.has(md5)))
    .map((b) => ({
      path: bundlePath(b.sha256),
      stamp: b.sha256,
      size: b.size,
      bundle: { sha256: b.sha256, members: b.members },
    }));
}

// The game's plan with packs, else bundles, where the source has them (data/bundles.mjs).
async function withBundles(source, md5, plan, groups) {
  const stored = (await source.stored?.()) ?? new Set();
  const packs = await readList(source, packListPath(md5), md5, parsePackList);
  if (packs) return planWithPacks(packs, plan, stored, groups);
  const list = await readList(source, bundleListPath(md5), md5, parseBundleList);
  if (!list) return { ...plan, bundles: [] };
  return {
    ...plan,
    bundles: bundlesFor(list.ahead, plan.ahead, stored),
    background: bundlesFor(list.background, plan.background, stored),
  };
}

// The engine's archive cache for the game package (archive-cache.mjs packageCache).
export async function gameCache(md5, sdpFiles, fileAt) {
  const modinfo = sdpFiles.find((f) => f.name.toLowerCase() === MODINFO);
  const file = modinfo && fileAt(poolPath(modinfo.md5));
  if (!file) throw new Error(`the game's ${MODINFO} is not loaded`);
  const text = new TextDecoder().decode(await poolContent(file));
  return packageCache({ sdpName: `${md5}.sdp`, modinfo: text });
}

async function gamePlan(source, setup, lazy) {
  const game = await readPackage(source, setup.game);
  const packageEntries = poolEntries(game.sdpFiles);
  const fetched = lazy
    ? await lazyEntries(source, game.sdpFiles, packageEntries)
    : { ahead: packageEntries, background: [] };
  const groups = lazy ? packGroupsFor(setup) : ALL_AHEAD;
  return { game, packageEntries, ...(await withBundles(source, game.md5, fetched, groups)) };
}

// The files that `bundles` brought, and the map that came with them, are not told as stored before.
function markCounted(entries, bundles) {
  if (bundles.length === 0) return entries;
  const brought = new Set(bundles.flatMap(({ bundle }) => bundle.members.map(([md5]) => md5)));
  return entries.map((e) => (!e.md5 || brought.has(e.md5) ? { ...e, counted: true } : e));
}

// Bundles in place of the files in them.
const aheadFetched = (plan) => (plan.bundles.length > 0 ? plan.bundles : plan.ahead);

// What a lazy start would download on this device, before anything is: the background files too,
// since the engine opens nearly all of them before the game begins.
export async function contentToDownload(source, setup) {
  const plan = await gamePlan(source, setup, true);
  return source.missing([...aheadFetched(plan), ...plan.background, mapEntry(setup)]);
}

// What a lazy start needs, before anything of it is downloaded: `all` its entries and, of them,
// the ones it would ask the source for (`fetched`: bundles in place of the files in them).
export async function startEntries(source, setup) {
  const plan = await gamePlan(source, setup, true);
  const { replay } = setup;
  const others = [mapEntry(setup), ...(replay ? [demoEntry(replay)] : [])];
  const later = plan.later ?? [];
  const fetched = [...aheadFetched(plan), ...plan.background, ...later, ...others];
  return { all: [...new Set([...plan.ahead, ...fetched])], fetched };
}

// The bytes `plan` still downloads, and its map with the size the server told.
async function sizeOf(source, plan, map) {
  const missing = await source.missing?.([...aheadFetched(plan), ...plan.background, map]);
  const asked = missing?.entries.find(({ path }) => path === map.path);
  return { bytes: missing?.bytes, map: asked ?? map };
}

// What a game and map need from the source without a replay. `options.lazy` loads only the
// files the rule and the source's cache give (the engine opens the others through the
// fallback); `options.onPlan(plan)` hears the plan first (loadPlan).
export async function gameContent(source, setup, { lazy = false, onPlan } = {}) {
  const { map } = setup;
  const plan = await gamePlan(source, setup, lazy);
  const { game, packageEntries, ahead: wanted, bundles, background, later = [] } = plan;
  const { bytes, map: sizedMap } = await sizeOf(source, plan, mapEntry(setup));
  onPlan?.(
    loadPlan({
      lazy,
      files: wanted.length,
      poolFiles: packageEntries.length,
      bytes,
      backgroundBytes: background.reduce((sum, e) => sum + expectedBytes(e), 0),
    }),
  );
  const rest = [...wanted, sizedMap];
  if (bundles.length > 0) await source.files([...bundles, sizedMap]);
  const files = await source.files(markCounted(rest, bundles));
  const read = [...game.read, ...rest.map((e, i) => [e, files[i]])];
  const byPath = new Map(read.map(([entry, file]) => [entry.path, file]));
  return {
    blobs: read.map(blob),
    game: {
      package: game.md5,
      files: game.sdpFiles.length,
      poolFiles: wanted.length,
      packagePoolFiles: packageEntries.length,
    },
    sdpFiles: game.sdpFiles,
    packageEntries,
    mapFile: mapArchive(map.fileName),
    cache: await gameCache(game.md5, game.sdpFiles, (path) => byPath.get(path)),
    background,
    later,
    copies: copyEntries(game.sdpFiles, plan.smaller),
  };
}

export async function replayContent(source, info, options = {}) {
  const demo = await readExpected(source, info);
  const content = await gameContent(source, { game: info.gameVersion, map: info.map }, options);
  return {
    ...content,
    blobs: [blob([demo.entry, demo.file]), ...content.blobs],
    demoFile: `${CONTENT_MOUNT}/${demoPath(info)}`,
    expected: demo.expected,
  };
}
