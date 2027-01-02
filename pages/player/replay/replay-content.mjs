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
import { knownPackage } from "../data/pinned-game.mjs";
import { pinnedMap } from "../data/pinned-map.mjs";
import {
  packageOf,
  packagePath,
  parseSdp,
  poolFiles,
  poolPath,
  VERSIONS_PATH,
  withFilesReplaced,
} from "../data/rapid.mjs";
import { mapArchive } from "../data/replay-info.mjs";
import { packageCache } from "./archive-cache.mjs";
import { firstModels, firstOpened } from "./first-models.mjs";
import { previewEntries } from "./game-previews.mjs";
import { expectedBytes } from "./opfs-cache.mjs";
import { fetchPlan, MODINFO } from "./prefetch.mjs";
import { ALL_AHEAD, afterResume, packGroupsFor, planWithPacks } from "./start-packs.mjs";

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

// `own`: the replay file where the page has it already.
async function readExpected(source, info, own) {
  const entry = demoEntry(info);
  const file = own ?? (await one(source, entry));
  const expected = expectedFromDemo(await gunzip(file), info.fileName);
  const problems = demoProblems(expected, info);
  if (problems.length > 0) throw new Error(problems.join("; "));
  return { entry, file, expected };
}

// The package's md5 by the list of all versions, and the list as it is read.
async function listedPackage(source, gameVersion) {
  const entry = { path: VERSIONS_PATH };
  const versions = await one(source, entry);
  const md5 = packageOf(new TextDecoder().decode(await gunzip(versions)), gameVersion);
  return { md5, read: [[entry, versions]] };
}

async function readPackage(source, gameVersion) {
  const known = source.kind === "http" ? knownPackage(gameVersion) : null;
  const { md5, read } = known ? { md5: known, read: [] } : await listedPackage(source, gameVersion);
  const sdpEntry = { path: packagePath(md5), stamp: md5 };
  const sdp = await one(source, sdpEntry);
  return {
    md5,
    sdpFiles: parseSdp(await gunzip(sdp)),
    read: [...read, [sdpEntry, sdp]], // the package last
  };
}

// The package's list as the engine gets it, with the models that stand in for the whole ones
// (start-packs.mjs).
async function engineRead(read, models) {
  if (!models) return read;
  const [entry, sdp] = read.at(-1);
  const own = new Blob([withFilesReplaced(await gunzip(sdp), models)]);
  return [...read.slice(0, -1), [entry, own]];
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
export async function gameCache(md5, sdpFiles, fileAt, map = null) {
  const modinfo = sdpFiles.find((f) => f.name.toLowerCase() === MODINFO);
  const file = modinfo && fileAt(poolPath(modinfo.md5));
  if (!file) throw new Error(`the game's ${MODINFO} is not loaded`);
  const text = new TextDecoder().decode(await poolContent(file.slice(0, file.size)));
  return packageCache({ sdpName: `${md5}.sdp`, modinfo: text, map });
}

async function gamePlan(source, setup, lazy, { wholeModels = false } = {}) {
  const game = await readPackage(source, setup.game);
  const packageEntries = poolEntries(game.sdpFiles);
  const fetched = lazy
    ? await lazyEntries(source, game.sdpFiles, packageEntries)
    : { ahead: packageEntries, background: [] };
  const chosen = lazy ? packGroupsFor(setup) : ALL_AHEAD;
  const groups = wholeModels ? { ...chosen, engineModels: false } : chosen;
  return { game, packageEntries, ...(await withBundles(source, game.md5, fetched, groups)) };
}

const membersOf = (packs) =>
  new Set(packs.flatMap(({ bundle }) => bundle.members.map(([md5]) => md5)));

// The files that `bundles` brought, and the map that came with them, are not told as stored before.
function markCounted(entries, bundles) {
  if (bundles.length === 0) return entries;
  const brought = membersOf(bundles);
  return entries.map((e) => (!e.md5 || brought.has(e.md5) ? { ...e, counted: true } : e));
}

// Bundles in place of the files in them.
const aheadFetched = (plan) => (plan.bundles.length > 0 ? plan.bundles : plan.ahead);

// What a lazy start would download on this device, before anything is: also what comes while the
// engine loads and once the game runs. `picturesOf({sdpFiles, copies})`: the entries of what the page
// fetches by itself (viewer/start-pictures.mjs).
export async function contentToDownload(source, setup, picturesOf = async () => []) {
  const plan = await gamePlan(source, setup, true);
  const { background, later = [] } = plan;
  const { sdpFiles } = plan.game;
  const pictures = await picturesOf({ sdpFiles, copies: copyEntries(sdpFiles, plan.smaller) });
  const packed = [...aheadFetched(plan), ...background, ...later];
  return source.missing([...packed, mapEntry(setup), ...pictures]);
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

// The entries of what the game shows first (first-models.mjs), not to wait like the rest of what comes
// beside the engine.
export function shownFirst(setup, sdpFiles) {
  const names = firstModels(setup);
  const wanted = new Set(names);
  const files = sdpFiles.filter(({ name }) => wanted.has(name.toLowerCase()));
  const models = poolEntries(files).map((entry) => [entry.name.toLowerCase(), entry]);
  const entries = new Map([...models, ...previewEntries(sdpFiles)]);
  return names.flatMap((name) => entries.get(name) ?? []).map((e) => ({ ...e, priority: "auto" }));
}

// The entries of what the engine opens first in a game that goes on from a snapshot.
function openedFirst(setup, sdpFiles) {
  const names = new Set(firstOpened(setup));
  return poolEntries(sdpFiles.filter(({ name }) => names.has(name.toLowerCase())));
}

// Their files with their entries, or none: without them the engine asks for each (fallback.mjs).
async function filesIfThere(source, entries) {
  try {
    const files = await source.files(entries);
    return entries.map((entry, i) => [entry, files[i]]);
  } catch {
    return [];
  }
}

// What a game that goes on from a snapshot has of its content when it starts: the files stored on
// this device, and what the engine opens first. `lazyMap`: the map, where it is not stored yet. What
// is shown first and the game's code come before it.
export async function resumedContent(source, setup) {
  const stored = await source.stored();
  const { game, packageEntries, ...started } = await gamePlan(source, setup, true);
  const plan = afterResume(started, stored);
  const map = mapEntry(setup);
  const mapIsStored = stored.has(map.path);
  const kept = mapIsStored ? [...plan.ahead, map] : plan.ahead;
  const keptPaths = new Set(kept.map((e) => e.path));
  const opened = openedFirst(setup, game.sdpFiles).filter((e) => !keptPaths.has(e.path));
  const [files, first] = await Promise.all([source.files(kept), filesIfThere(source, opened)]);
  return {
    blobs: [...game.read, ...kept.map((e, i) => [e, files[i]]), ...first].map(blob),
    lazyMap: mapIsStored ? null : { entry: map },
    game: { package: game.md5, files: game.sdpFiles.length, poolFiles: plan.ahead.length },
    sdpFiles: game.sdpFiles,
    packageEntries,
    background: mapIsStored
      ? [...plan.code, ...plan.background]
      : [...shownFirst(setup, game.sdpFiles), ...plan.code, map, ...plan.background],
    later: plan.later ?? [],
    copies: copyEntries(game.sdpFiles, plan.smaller),
  };
}

// What a game and map need from the source without a replay. `options.lazy` loads only the
// files the rule and the source's cache give (the engine opens the others through the
// fallback); `options.onPlan(plan)` hears the plan first (loadPlan). `options.packsBeside`: the packs
// of the game's code are not waited for but named as `first`, where the map is known ahead.
export async function gameContent(
  source,
  setup,
  { lazy = false, onPlan, packsBeside = false } = {},
) {
  const plan = await gamePlan(source, setup, lazy);
  const load = (chosen) => plannedContent(source, setup, chosen, { lazy, onPlan, packsBeside });
  if (!plan.engineModels) return load(plan);
  try {
    return await load(plan);
  } catch {
    return load(await gamePlan(source, setup, lazy, { wholeModels: true }));
  }
}

// The map as a start needs it: `known` what is known of it before it is there (data/pinned-map.mjs), or
// null; `entry`; and `later`, whether a known map not stored yet comes while the engine loads, all but
// the parts that a game reads until the map shows.
async function plannedMap(source, map, lazy) {
  const known = lazy && source.kind === "http" ? pinnedMap(map) : null;
  const entry = { ...mapEntry({ map }), ...(known ? { size: known.size } : {}) };
  const later = known !== null && !(await source.stored()).has(entry.path);
  return { known, entry, later };
}

// The parts of the map that are read until it shows. A host may give none: the engine then waits for
// the whole archive.
const mapParts = (source, { known, entry }) =>
  Promise.all(
    known.parts.map(async ([from, to]) => ({ from, bytes: await source.part(entry, from, to) })),
  ).catch(() => []);

// The plan's packs and files as the start waits for them (`bundles`, `wanted`), and the packs it does
// not wait for (`first`). The engine's own models are waited for: without them it gets the whole ones.
function waitedFor({ ahead, bundles, engineModels }, beside) {
  if (!beside) return { bundles, wanted: ahead, first: [] };
  const own = new Set(Object.values(engineModels ?? {}).map(({ md5 }) => md5));
  const isOwn = ({ bundle }) => bundle.members.some(([md5]) => own.has(md5));
  const first = bundles.filter((pack) => !isOwn(pack));
  const coming = membersOf(first);
  const isNow = ({ md5, name }) => !coming.has(md5) || name.toLowerCase() === MODINFO;
  return { bundles: bundles.filter(isOwn), wanted: ahead.filter(isNow), first };
}

async function plannedContent(source, setup, plan, { lazy, onPlan, packsBeside }) {
  const { game, packageEntries, later = [] } = plan;
  const map = await plannedMap(source, setup.map, lazy);
  const { bundles, wanted, first } = waitedFor(plan, packsBeside && map.known !== null);
  const shown = map.later ? shownFirst(setup, game.sdpFiles) : [];
  const beside = { ...plan, background: [...shown, ...plan.background] };
  const { bytes, map: sizedMap } = await sizeOf(source, beside, map.entry);
  const background = map.later ? [...shown, sizedMap, ...plan.background] : plan.background;
  await onPlan?.(
    loadPlan({
      lazy,
      files: plan.ahead.length,
      poolFiles: packageEntries.length,
      bytes,
      backgroundBytes: background.reduce((sum, e) => sum + expectedBytes(e), 0),
    }),
  );
  const parts = map.later ? mapParts(source, map) : null; // beside the bundles
  const maps = map.later ? [] : [sizedMap];
  const rest = [...wanted, ...maps];
  if (bundles.length > 0) await source.files([...bundles, ...maps]);
  const files = await source.files(markCounted(rest, bundles));
  const brought = rest.map((e, i) => [e, files[i]]);
  const byPath = new Map(brought.map(([entry, file]) => [entry.path, file]));
  const fileAt = (path) => byPath.get(path);
  return {
    blobs: [...(await engineRead(game.read, plan.engineModels)), ...brought].map(blob),
    game: {
      package: game.md5,
      files: game.sdpFiles.length,
      poolFiles: plan.ahead.length,
      packagePoolFiles: packageEntries.length,
    },
    sdpFiles: game.sdpFiles,
    packageEntries,
    mapFile: mapArchive(setup.map.fileName),
    lazyMap: map.later ? { entry: sizedMap, parts: await parts } : null,
    cache: await gameCache(game.md5, game.sdpFiles, fileAt, map.known),
    first,
    background,
    later,
    copies: copyEntries(game.sdpFiles, plan.smaller),
  };
}

export async function replayContent(source, info, { replayFile, ...options } = {}) {
  const demo = await readExpected(source, info, replayFile);
  const content = await gameContent(source, { game: info.gameVersion, map: info.map }, options);
  return {
    ...content,
    blobs: [blob([demo.entry, demo.file]), ...content.blobs],
    demoFile: `${CONTENT_MOUNT}/${demoPath(info)}`,
    expected: demo.expected,
  };
}
