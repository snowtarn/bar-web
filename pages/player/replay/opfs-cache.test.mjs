import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { after, before, test } from "node:test";
import { gzipSync } from "node:zlib";
import { fakeDirectory } from "../../../tests/fixtures/player/fake-opfs.mjs";
import { aliveLock, evict } from "../../shared/content-store/content-items.mjs";
import { holdWhileAlive } from "../../shared/content-store/file-locks.mjs";
import { LoadError } from "./load-error.mjs";
import {
  DEFAULT_CONCURRENCY,
  encodePath,
  forEachLimited,
  openCached,
  openStore,
  removeLoosePool,
  storedPaths,
  sweepDeadContexts,
  syncFiles,
  withAskedSizes,
} from "./opfs-cache.mjs";

// A loaded machine must not turn a slow answer into a stall and a retry, which would add a
// request: only the tests of a server gone silent (STALLING) wait so little.
const LIMITS = { stallMs: 30_000, attempts: 2, backoffMs: 1 };
const STALLING = { ...LIMITS, stallMs: 250 };
const hits = new Map(); // path -> requests
let silent = new Set(); // paths the server accepts but never answers
let gone = new Set(); // paths the server says it has not
let server;
let base;

// A pool file: gzipped content, named by the content's hash.
function poolFile(text) {
  const content = Buffer.from(text);
  const md5 = createHash("md5").update(content).digest("hex");
  return {
    path: `pool/${md5.slice(0, 2)}/${md5.slice(2)}.gz`,
    md5,
    stamp: md5,
    bytes: gzipSync(content),
  };
}

const files = ["alpha", "beta", "gamma", "delta"].map(poolFile);
// The same files kept one to a stored file, as a map is (only pool files go into packs).
const singles = files.map((f) => ({ ...f, path: `maps/${f.md5}.sd7` }));
// The four pool files as one bundle (data/bundles.mjs).
function bundleOf(list) {
  const bytes = Buffer.concat(list.map((f) => f.bytes));
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  let offset = 0;
  const members = list.map((f) => {
    const row = [f.md5, offset, f.bytes.length];
    offset += f.bytes.length;
    return row;
  });
  return { path: `bundles/${sha256}.pack`, size: bytes.length, bytes, bundle: { sha256, members } };
}
const bundle = bundleOf(files);
const byUrl = new Map([...files, ...singles, bundle].map((f) => [`/${f.path}`, f.bytes]));

before(async () => {
  server = createServer((req, res) => {
    hits.set(req.url, (hits.get(req.url) ?? 0) + 1);
    if (silent.has(req.url)) return;
    const bytes = !gone.has(req.url) && byUrl.get(req.url);
    if (bytes)
      res.setHeader("content-length", bytes.length).end(bytes); // also for HEAD
    else res.writeHead(404).end();
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.closeAllConnections();
  server.close();
});

const entriesOf = (list) =>
  list.map(({ path, md5, stamp }) => ({ path, md5, stamp, url: `${base}/${path}` }));
const requests = () => [...hits.values()].reduce((a, b) => a + b, 0);
const sync = (dir, list, extra = {}) =>
  syncFiles(dir, entriesOf(list), { limits: LIMITS, ...extra });

test("the plan is told before the first byte: what is missing and what is stored", async () => {
  hits.clear();
  const dir = fakeDirectory();
  await sync(dir, files.slice(0, 1));
  const reports = [];
  const sized = entriesOf(files).map((e, i) => ({ ...e, size: files[i].bytes.length }));
  await syncFiles(dir, sized, { limits: LIMITS, onProgress: (s) => reports.push({ ...s }) });
  const [plan] = reports;
  const missing = files.slice(1);
  assert.equal(plan.receivedBytes, 0);
  assert.equal(plan.plannedFiles, missing.length);
  assert.equal(
    plan.plannedBytes,
    missing.reduce((n, f) => n + f.bytes.length, 0),
  );
  assert.equal(plan.reusedFiles, 1);
  assert.equal(plan.plannedEstimated, false);
});

test("a stored file counted by an earlier call is not told again", async () => {
  const dir = fakeDirectory();
  await sync(dir, files);
  const entries = entriesOf(files).map((e, i) => ({ ...e, counted: i > 0 }));
  const { reusedBytes, reusedFiles } = await syncFiles(dir, entries, { limits: LIMITS });
  assert.equal(reusedFiles, files.length);
  assert.equal(reusedBytes, files[0].bytes.length);
});

test("an entry that asks for its size has the server's answer as the plan's bytes", async () => {
  const dir = fakeDirectory();
  const reports = [];
  const entry = { ...entriesOf(files)[0], askSize: true };
  await syncFiles(dir, [entry], { limits: LIMITS, onProgress: (s) => reports.push({ ...s }) });
  assert.equal(reports[0].plannedBytes, files[0].bytes.length);
  assert.equal(reports[0].plannedEstimated, true);
});

test("a size that does not come in time is not waited for", async () => {
  silent = new Set([`/${files[0].path}`]);
  const entry = { ...entriesOf(files)[0], askSize: true };
  const [asked] = await withAskedSizes([entry], fetch, { sizeMs: 1 });
  silent = new Set();
  assert.equal(asked.estimate, undefined);
});

test("the last report of a run says it is over, with everything received", async () => {
  const reports = [];
  await sync(fakeDirectory(), files, { onProgress: (s) => reports.push({ ...s }) });
  const last = reports.at(-1);
  assert.equal(last.finished, true);
  assert.equal(last.downloadedFiles, files.length);
  assert.equal(reports.filter((r) => r.finished).length, 1);
});

test("each run is a batch of its own", async () => {
  const [first, second] = [fakeDirectory(), fakeDirectory()];
  const a = await sync(first, files);
  const b = await sync(second, files);
  assert.ok(b.batch > a.batch);
});

test("paths are escaped per segment", () => {
  assert.equal(encodePath("replays/Isidis crack 1.1.sdfz"), "replays/Isidis%20crack%201.1.sdfz");
});

test("forEachLimited visits every item with bounded concurrency", async () => {
  let inFlight = 0;
  let most = 0;
  const seen = [];
  await forEachLimited([1, 2, 3, 4, 5], 2, async (x) => {
    most = Math.max(most, ++inFlight);
    await new Promise((resolve) => setTimeout(resolve, 1));
    seen.push(x);
    inFlight--;
  });
  assert.deepEqual(seen.sort(), [1, 2, 3, 4, 5]);
  assert.equal(most, 2);
});

test("forEachLimited stops starting items after a failure, finishes the others, and throws it", async () => {
  const started = [];
  const run = forEachLimited([1, 2, 3, 4, 5, 6], 2, async (x) => {
    started.push(x);
    await new Promise((resolve) => setTimeout(resolve, 5));
    if (x === 1) throw new Error("one failed");
  });
  await assert.rejects(run, /one failed/);
  assert.ok(started.length < 6);
});

test("a second visit downloads nothing", async () => {
  hits.clear();
  const dir = fakeDirectory();
  const first = await sync(dir, files);
  assert.equal(first.downloadedFiles, 4);
  const second = await sync(dir, files);
  assert.equal(second.downloadedFiles, 0);
  assert.equal(second.reusedFiles, 4);
  assert.equal(requests(), 4);
});

test("a download that fails names the file, and the next visit resumes with the rest", async () => {
  hits.clear();
  const dir = fakeDirectory();
  gone = new Set([`/${files[2].path}`]);
  await assert.rejects(sync(dir, files, { concurrency: 1 }), (error) => {
    assert.ok(error instanceof LoadError);
    assert.equal(error.file, files[2].path);
    return true;
  });
  gone = new Set();
  hits.clear();
  const resumed = await sync(dir, files);
  assert.equal(resumed.reusedFiles, 2); // the two before the failing one were kept
  assert.equal(resumed.downloadedFiles, 2);
  assert.equal(requests(), 2);
});

test("a file that fails ends the call although others are still waited for", async () => {
  silent = new Set([`/${files[0].path}`]);
  gone = new Set([`/${files[1].path}`]);
  await assert.rejects(sync(fakeDirectory(), files), { file: files[1].path });
  silent = new Set();
  gone = new Set();
});

const storedAt = (dir, path) => {
  const parts = path.split("/");
  const parent = parts.slice(0, -1).reduce((d, part) => d.dirs.get(part), dir);
  return parent.files.get(parts.at(-1));
};

test("a signal ends the call and its downloads, and the finished files stay", async () => {
  const dir = fakeDirectory();
  silent = new Set([`/${files[0].path}`]);
  const control = new AbortController();
  const synced = sync(dir, files, { signal: control.signal });
  setTimeout(() => control.abort(), 1000); // by then the others are stored, on a loaded machine too
  await assert.rejects(synced);
  silent = new Set();
  await assert.rejects(sync(dir, files, { signal: control.signal }));
  assert.equal((await sync(dir, files)).downloadedFiles, 1);
});

test("an empty file at the final name is replaced", async () => {
  const dir = fakeDirectory();
  await sync(dir, singles);
  storedAt(dir, singles[0].path).bytes = new Uint8Array(0);
  hits.clear();
  const again = await sync(dir, singles);
  assert.equal(again.downloadedFiles, 1);
  assert.deepEqual([...storedAt(dir, singles[0].path).bytes], [...singles[0].bytes]);
});

test("a stored file with the wrong content is downloaded again and reported if it stays wrong", async () => {
  const wrong = { ...files[0], md5: "0".repeat(32), stamp: "0".repeat(32) };
  await assert.rejects(
    sync(fakeDirectory(), [wrong], { full: true }),
    /content hash .* expected 0{32}.*verifying/,
  );
});

test("a retry is counted and noted", async () => {
  const dir = fakeDirectory();
  const notes = [];
  silent = new Set([`/${files[0].path}`]);
  setTimeout(() => (silent = new Set()), 120); // answers from the second attempt on
  const result = await sync(dir, [files[0]], { limits: STALLING, onNote: (n) => notes.push(n) });
  assert.equal(result.retries, 1);
  assert.match(notes.join("\n"), /retry 1 of pool\/.*no bytes for 0.25 s/);
});

// Everything in tmp/ of the cache: the temporary files and the scratch files of contexts.
function leftInTmp(dir) {
  const walk = (d) => [...d.files.keys(), ...[...d.dirs.values()].flatMap(walk)];
  return dir.dirs.has("tmp") ? walk(dir.dirs.get("tmp")) : [];
}

test("a file is stored by moving a finished one: no temporary file is left, none at a failed name", async () => {
  const dir = fakeDirectory();
  gone = new Set([`/${singles[1].path}`]);
  await assert.rejects(sync(dir, singles, { concurrency: 1 }));
  gone = new Set();
  assert.ok(storedAt(dir, singles[0].path));
  assert.equal(storedAt(dir, singles[1].path), undefined);
  assert.deepEqual(leftInTmp(dir), []);
});

test("two syncs at once download each file once between them", async () => {
  hits.clear();
  const dir = fakeDirectory();
  const [one, two] = await Promise.all([sync(dir, singles), sync(dir, singles)]);
  assert.equal(requests(), 4);
  assert.equal(one.downloadedFiles + two.downloadedFiles, 4);
  assert.equal(one.reusedFiles + two.reusedFiles, 4);
  for (const f of singles) assert.deepEqual([...storedAt(dir, f.path).bytes], [...f.bytes]);
});

test("a second tab does the files the first has not taken first", async () => {
  hits.clear();
  const dir = fakeDirectory();
  const reversed = [...singles].reverse();
  const [one, two] = await Promise.all([
    sync(dir, singles, { concurrency: 1 }),
    sync(dir, reversed, { concurrency: 1 }),
  ]);
  assert.equal(requests(), 4);
  assert.equal(one.downloadedFiles + two.downloadedFiles, 4);
});

test("two stores asking for one file download it once", async () => {
  hits.clear();
  const dir = fakeDirectory();
  const [a, b] = await Promise.all([
    openStore(dir, { limits: LIMITS }),
    openStore(dir, { limits: LIMITS }),
  ]);
  const [x, y] = await Promise.all([a.get(entriesOf(singles)[0]), b.get(entriesOf(singles)[0])]);
  assert.equal(requests(), 1);
  assert.equal(x.size, y.size);
});

test("the temporary files of a context that ended are swept, those of a living one are not", async () => {
  const dir = fakeDirectory();
  const tmp = await dir.getDirectoryHandle("tmp", { create: true });
  for (const id of ["dead", "alive"]) {
    await await (await tmp.getDirectoryHandle(id, { create: true })).getFileHandle("x", {
      create: true,
    });
  }
  await holdWhileAlive(aliveLock("alive"));
  await sweepDeadContexts(dir);
  assert.deepEqual([...tmp.dirs.keys()], ["alive"]);
});

test("a file kept by its stamp is not changed when the stamp changes: the new one is stored beside it", async () => {
  hits.clear();
  const dir = fakeDirectory();
  const at = (stamp) => [{ ...entriesOf(files)[0], path: "engine/x", byStamp: true, stamp }];
  await syncFiles(dir, at("one"), { limits: LIMITS });
  const [before] = await openCached(dir, at("one"));
  await syncFiles(dir, at("two"), { limits: LIMITS });
  assert.equal(requests(), 2);
  assert.equal((await openCached(dir, at("one")))[0].size, before.size);
  assert.deepEqual([...dir.dirs.get("by-stamp").dirs.keys()].sort(), ["sone", "stwo"]);
});

test("an engine version's files not used for weeks are removed when another version is synced", async () => {
  hits.clear();
  const dir = fakeDirectory();
  const at = (stamp) => [{ ...entriesOf(files)[0], path: "engine/x", byStamp: true, stamp }];
  await syncFiles(dir, at("one"), { limits: LIMITS });
  const monthAgo = Date.now() - 30 * 86_400_000;
  dir.dirs.get("by-stamp").dirs.get("sone").dirs.get("engine").files.get("x").modified = monthAgo;
  const uses = dir.dirs.get("uses").files;
  for (const name of [...uses.keys()]) uses.set(name.replace(/\.\d+$/, ".1"), uses.get(name));
  uses.delete([...uses.keys()].find((name) => !name.endsWith(".1")));
  const notes = [];
  await syncFiles(dir, at("two"), { limits: LIMITS, onNote: (n) => notes.push(n) });
  assert.deepEqual([...dir.dirs.get("by-stamp").dirs.keys()], ["stwo"]);
  assert.ok(notes.some((n) => n.startsWith("1 files of engine versions")));
});

test("a file without a stamp is kept for this context only", async () => {
  hits.clear();
  const dir = fakeDirectory();
  const entry = [{ path: "rapid/versions.gz", url: entriesOf(files)[0].url }];
  await syncFiles(dir, entry, { limits: LIMITS });
  assert.equal((await openCached(dir, entry))[0].size, files[0].bytes.length);
  assert.equal(dir.dirs.has("rapid"), false);
  assert.equal(leftInTmp(dir).length, 1);
  assert.equal((await syncFiles(dir, entry, { limits: LIMITS })).downloadedFiles, 0);
});

test("where files have no move(), they are written in place and marked complete", async () => {
  hits.clear();
  const dir = fakeDirectory("root", { withMove: false });
  await sync(dir, singles);
  assert.equal((await sync(dir, singles)).downloadedFiles, 0);
  dir.dirs.get("maps").files.delete(`${files[0].md5}.sd7.ok`); // the write was cut off before the mark
  assert.equal((await sync(dir, singles)).downloadedFiles, 1);
});

test("storedPaths lists the complete files by path, not the temporary ones", async () => {
  const dir = fakeDirectory();
  await sync(dir, singles);
  assert.deepEqual([...(await storedPaths(dir))].sort(), singles.map((f) => f.path).sort());
});

// --- pool files, kept in packs ---

const packsIn = (dir) => [...(dir.dirs.get("packs")?.files.keys() ?? [])].sort();
const bytesOf = async (file) => Buffer.from(await file.arrayBuffer());

test("a sync keeps its pool files in one pack, read back as their own bytes", async () => {
  const dir = fakeDirectory();
  await sync(dir, files);
  assert.equal(dir.dirs.has("pool"), false);
  assert.equal(packsIn(dir).length, 2); // the pack and its index
  const read = await openCached(dir, entriesOf(files));
  for (const [i, f] of files.entries()) assert.deepEqual(await bytesOf(read[i]), f.bytes);
});

test("storedPaths lists the pool files in packs", async () => {
  const dir = fakeDirectory();
  await sync(dir, files);
  assert.deepEqual([...(await storedPaths(dir))].sort(), files.map((f) => f.path).sort());
});

test("a pack whose index is not written yet is not used", async () => {
  const dir = fakeDirectory();
  await sync(dir, files);
  const packs = dir.dirs.get("packs").files;
  packs.delete(packsIn(dir).find((name) => name.endsWith(".json")));
  hits.clear();
  assert.equal((await sync(fakeDirectoryLike(dir), files)).downloadedFiles, 4);
});

// A new context's view of `dir`: the same stored files, nothing it has read before.
function fakeDirectoryLike(dir) {
  const copy = fakeDirectory(dir.name);
  for (const [name, file] of dir.files) copy.files.set(name, file);
  for (const [name, sub] of dir.dirs) copy.dirs.set(name, sub);
  return copy;
}

test("another context finds the packs this one wrote", async () => {
  const dir = fakeDirectory();
  await sync(dir, files);
  hits.clear();
  assert.equal((await sync(fakeDirectoryLike(dir), files)).reusedFiles, 4);
  assert.equal(requests(), 0);
});

test("a store gives a pool file at once and keeps it in a pack after its prefetch", async () => {
  const dir = fakeDirectory();
  const store = await openStore(dir, { limits: LIMITS });
  const [first, ...rest] = entriesOf(files);
  assert.deepEqual(await bytesOf(await store.get(first)), files[0].bytes);
  await store.prefetch(rest, 2);
  assert.equal(packsIn(dir).length, 2);
  hits.clear();
  assert.equal((await sync(fakeDirectoryLike(dir), files)).reusedFiles, 4);
});

test("a store tells its prefetch as a plan, and what is asked for besides apart from it", async () => {
  const told = [];
  const onProgress = (stats) => told.push(stats);
  const store = await openStore(fakeDirectory(), { limits: LIMITS, onProgress });
  const [first, ...rest] = entriesOf(files);
  const sizes = files.map((f) => f.bytes.length);
  await store.get(first);
  await store.prefetch(
    rest.map((e, i) => ({ ...e, estimate: sizes[i + 1] })),
    1,
  );
  const all = sizes.slice(1).reduce((a, b) => a + b, 0);
  assert.equal(told.find((s) => s.plannedFiles > 0).plannedBytes, all);
  const { receivedBytes, asideBytes, finished } = told.at(-1);
  assert.deepEqual([receivedBytes, asideBytes, finished], [all, sizes[0], true]);
});

// A server that counts the requests in flight and holds its answers until no request has
// come for QUIET_MS, so every request the client lets out is in flight at once, however
// slowly a loaded machine sends them.
const QUIET_MS = 100;

async function slowServer(bodies) {
  const state = { inFlight: 0, most: 0 };
  let held = [];
  let timer;
  const answerHeld = () => {
    const answering = held;
    held = [];
    state.inFlight -= answering.length;
    for (const answer of answering) answer();
  };
  const slow = createServer((req, res) => {
    state.most = Math.max(state.most, ++state.inFlight);
    held.push(() => res.end(bodies.get(req.url)));
    clearTimeout(timer);
    timer = setTimeout(answerHeld, QUIET_MS);
  });
  await new Promise((resolve) => slow.listen(0, "127.0.0.1", resolve));
  const close = () => {
    slow.closeAllConnections();
    slow.close();
  };
  return { state, close, base: `http://127.0.0.1:${slow.address().port}` };
}

test("files are fetched DEFAULT_CONCURRENCY at a time, the engine's and the game's alike", async () => {
  const many = Array.from({ length: DEFAULT_CONCURRENCY * 2 }, (_, i) => poolFile(`file ${i}`));
  const slow = await slowServer(new Map(many.map((f) => [`/${f.path}`, f.bytes])));
  const entries = many.map(({ path, md5, stamp }) => ({
    path,
    md5,
    stamp,
    url: `${slow.base}/${path}`,
  }));
  // The pause is the server's; a loaded machine must not turn it into a stall (the limit
  // here is not what this test is about). The server is closed whatever happens: a failure
  // that left it listening would keep the test process alive for good.
  try {
    await syncFiles(fakeDirectory(), entries, { limits: LIMITS });
  } finally {
    slow.close();
  }
  assert.equal(slow.state.most, DEFAULT_CONCURRENCY);
  assert.equal(DEFAULT_CONCURRENCY, 48);
});

// --- bundles ---

const bundleEntry = (b = bundle) => ({
  path: b.path,
  size: b.size,
  bundle: b.bundle,
  url: `${base}/${b.path}`,
});

test("a bundle is stored as one pack, and its pool files are then stored", async () => {
  hits.clear();
  const dir = fakeDirectory();
  await syncFiles(dir, [bundleEntry()], { limits: LIMITS });
  const after = await sync(dir, files);
  assert.equal(after.reusedFiles, 4);
  assert.equal(requests(), 1);
  const read = await openCached(dir, entriesOf(files));
  for (const [i, f] of files.entries()) assert.deepEqual(await bytesOf(read[i]), f.bytes);
});

test("a pack counts as the bytes sent, though the browser hands over the unpacked ones", async () => {
  const pack = { ...bundleEntry(), packed: Math.round(bundle.size / 2) };
  const stats = await syncFiles(fakeDirectory(), [pack], { limits: LIMITS });
  assert.equal(stats.plannedBytes, pack.packed);
  assert.equal(Math.round(stats.receivedBytes), pack.packed);
});

test("a stored bundle is not downloaded again", async () => {
  hits.clear();
  const dir = fakeDirectory();
  await syncFiles(dir, [bundleEntry()], { limits: LIMITS });
  const again = await syncFiles(fakeDirectoryLike(dir), [bundleEntry()], { limits: LIMITS });
  assert.equal(again.downloadedFiles, 0);
  assert.equal(requests(), 1);
});

test("a bundle whose bytes do not match its hash is refused", async () => {
  const wrong = { ...bundleEntry(), bundle: { ...bundle.bundle, sha256: "0".repeat(64) } };
  await assert.rejects(
    syncFiles(fakeDirectory(), [wrong], { limits: LIMITS }),
    /content hash .* expected 0{64}/,
  );
});

test("a store gives the files of those entries it already holds, and downloads none", async () => {
  const dir = fakeDirectory();
  const store = await openStore(dir, { limits: LIMITS });
  const [first, second] = entriesOf(files);
  await store.get(first);
  hits.clear();
  const stored = await store.storedFiles([first, second]);
  assert.deepEqual(
    stored.map((s) => s.path),
    [first.path],
  );
  assert.deepEqual(await bytesOf(stored[0].file), files[0].bytes);
  assert.equal(requests(), 0);
});

// --- content removed to make room (content-items.mjs) ---

test("what a load asked for is not removed while its tab lives", async () => {
  const dir = fakeDirectory("asked-for");
  await sync(dir, [singles[0], ...files]);
  assert.equal(await evict(dir, 2 ** 30), 0);
  assert.equal((await openCached(dir, entriesOf(files))).length, files.length);
});

test("a pack another tab removed since is downloaded again", async () => {
  const dir = fakeDirectory("removed-since");
  const store = await openStore(dir, { limits: LIMITS });
  await syncFiles(dir, [bundleEntry()], { limits: LIMITS });
  dir.dirs.get("packs").files.clear();
  const file = await store.get(entriesOf(files)[0]);
  assert.deepEqual(await bytesOf(file), files[0].bytes);
});

test("a store the browser emptied is filled again", async () => {
  const dir = fakeDirectory("emptied");
  await sync(dir, [singles[0], ...files]);
  dir.dirs.clear();
  const again = await sync(dir, [singles[0], ...files]);
  assert.equal(again.downloadedFiles, files.length + 1);
  assert.equal((await openCached(dir, entriesOf(files))).length, files.length);
});

test("two loads of a bundle at once download it once", async () => {
  hits.clear();
  const dir = fakeDirectory("bundle-twice");
  const both = [1, 2].map(() => syncFiles(dir, [bundleEntry()], { limits: LIMITS }));
  await Promise.all(both);
  assert.equal(requests(), 1);
});

// A pool file kept one file each, as the store did before packs.
async function keepLoose(dir, file) {
  const [pool, sub, name] = file.path.split("/");
  const at = await (await dir.getDirectoryHandle(pool, { create: true })).getDirectoryHandle(sub, {
    create: true,
  });
  await at.getFileHandle(name, { create: true });
  storedAt(dir, file.path).bytes = file.bytes;
}

test("the pool files kept loose before packs are removed one at a time, and the rest is kept", async () => {
  const dir = fakeDirectory();
  for (const file of files) await keepLoose(dir, file);
  await sync(dir, singles.slice(0, 1));
  let pauses = 0;
  const removed = await removeLoosePool(dir, { wait: async () => pauses++ });
  assert.equal(removed, files.length);
  assert.equal(pauses, files.length);
  assert.equal(dir.dirs.has("pool"), false);
  assert.deepEqual([...storedAt(dir, singles[0].path).bytes], [...singles[0].bytes]);
  assert.equal(await removeLoosePool(dir), 0);
});

test("storedPaths leaves out the pool files kept loose", async () => {
  const dir = fakeDirectory();
  await keepLoose(dir, files[0]);
  assert.deepEqual([...(await storedPaths(dir))], []);
});

test("a pool file kept loose is not taken as stored: it is downloaded into a pack", async () => {
  const dir = fakeDirectory();
  await keepLoose(dir, files[0]);
  hits.clear();
  const run = await sync(dir, files.slice(0, 1));
  assert.equal(run.downloadedFiles, 1);
  assert.notEqual(packsIn(dir).length, 0);
});
