// Making room in the browser's storage, in a real browser (real OPFS, Web Locks across tabs, a
// quota set over DevTools): what other tabs use stays, and a tab killed while it removes or a
// store the browser emptied leaves nothing that breaks the next start. The rules' unit tests are
// in pages/shared/content-store/content-items.test.mjs and pages/player/replay/storage-room.test.mjs.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import type { CDPSession, Page } from "playwright-core";
import { launchHeadless, type Session } from "../src/browser.ts";
import { locksFree } from "./helpers.ts";

const PAGES_DIR = new URL("../../../pages/", import.meta.url);
const MB = 1e6;
// Each worker is a context of the store, as a game's is: what it asked for stays in use until
// the worker ends. `keep` leaves it running.
const WORKER = `
import { errorText } from "/player/replay/error-text.mjs";
import { evict } from "/shared/content-store/content-items.mjs";
import { CACHE_NAME } from "/shared/content-store/cache-layout.mjs";
import { openCache, openContent, sortEntries, syncFiles } from "/player/replay/opfs-cache.mjs";
import { missingBytes, withRoom } from "/player/replay/storage-room.mjs";
const entry = (path) => ({ path, url: "/content/" + path, stamp: path, askSize: true });
const limits = { stallMs: 20000, attempts: 2, backoffMs: 10 };
const sync = (dir, paths) => syncFiles(dir, paths.map(entry), { limits });
const jobs = {
  sync: async (dir, { paths }) => (await sync(dir, paths)).downloadedFiles,
  evict: (dir, { bytes }) => evict(dir, bytes),
  start: async (dir, { paths, left }) => {
    const entries = paths.map(entry);
    const missing = () => missingBytes(dir, { all: entries, fetched: entries });
    const storage = left ? { estimate: async () => ({ usage: 0, quota: left }) } : navigator.storage;
    return (await withRoom(dir, missing, () => sync(dir, paths), { storage })).downloadedFiles;
  },
};
const openGames = async () => openContent(await openCache(CACHE_NAME));
onmessage = async ({ data }) => {
  try {
    const dir = await (data.own ? openGames() : openCache("room-test"));
    postMessage({ value: await jobs[data.job](dir, data) });
  } catch (error) {
    postMessage({ error: errorText(error) });
  }
};`;
const PAGE = `<!doctype html><script type="module">
window.run = (message, keep) => new Promise((resolve) => {
  const worker = new Worker("/worker.mjs", { type: "module" });
  worker.onmessage = ({ data }) => { resolve(data); if (!keep) worker.terminate(); };
  worker.postMessage(message);
});
window.ready = true;
</script>`;

interface Job {
  job: "sync" | "evict" | "start";
  paths?: string[];
  bytes?: number;
  own?: boolean; // in the game's own store, which the settings show and clear
  left?: number; // what the browser says is left; Chromium itself says 10 GiB, always
}
interface Answer {
  value?: number;
  error?: string;
}

let server: Server;
let origin: string;
let session: Session;
let page: Page;
let cdp: CDPSession;
const profile = mkdtempSync(join(tmpdir(), "bar-web-storage-room-"));
let hits = 0; // content downloads the server was asked for
let held: (() => void)[] | null = null; // downloads wait here while it is a list

// "/content/maps/<n>mb-<name>" is n MB.
function content(url: string): Buffer {
  return Buffer.alloc(Number(/(\d+)mb/.exec(url)?.[1] ?? 0) * MB || 1000, "x");
}

function moduleSource(url: string): string {
  if (url === "/worker.mjs") return WORKER;
  return readFileSync(new URL(url.slice(1), PAGES_DIR), "utf8");
}

before(async () => {
  server = createServer((req, res) => {
    const url = req.url ?? "";
    if (url === "/") return void res.writeHead(200, { "content-type": "text/html" }).end(PAGE);
    if (url === "/favicon.ico") return void res.writeHead(404).end();
    if (!url.startsWith("/content/"))
      return void res.writeHead(200, { "content-type": "text/javascript" }).end(moduleSource(url));
    const bytes = content(url);
    res.setHeader("content-length", bytes.length);
    if (req.method === "GET") hits++;
    if (held && req.method === "GET") held.push(() => res.end(bytes));
    else res.end(bytes);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  session = await launchHeadless({ profile });
  page = session.page;
  await open(page);
  cdp = await page.context().newCDPSession(page);
});

after(async () => {
  await session?.close();
  rmSync(profile, { recursive: true, force: true });
  server.closeAllConnections();
  server.close();
});

// Nothing of the test before: its tabs, its held downloads, or files in either store.
beforeEach(async () => {
  held = null;
  const others = page.context().pages();
  await Promise.all(others.filter((tab) => tab !== page).map((tab) => tab.close()));
  await locksFree(page);
  await setQuota(null);
  await emptyStorage();
});

async function open(tab: Page): Promise<Page> {
  await tab.goto(`${origin}/`);
  await tab.waitForFunction(() => (window as { ready?: boolean }).ready);
  return tab;
}

const openTab = async () => open(await page.context().newPage());

type Run = (job: Job, keep: boolean) => Promise<Answer>;
const run = (job: Job, { tab = page, keep = false } = {}) =>
  tab.evaluate(([j, k]) => (window as unknown as { run: Run }).run(j, k), [job, keep] as const);

const setQuota = (bytes: number | null) =>
  cdp.send("Storage.overrideQuotaForOrigin", {
    origin,
    ...(bytes === null ? {} : { quotaSize: bytes }),
  });

// As a browser does when it wants the room back.
const emptyStorage = () =>
  cdp.send("Storage.clearDataForOrigin", { origin, storageTypes: "file_systems" });

// Downloads in a tab's worker that has ended since.
async function stored(...paths: string[]): Promise<void> {
  assert.equal((await run({ job: "sync", paths })).value, paths.length);
  await locksFree(page);
}

const names = (folder: string) =>
  page.evaluate(async (name) => {
    const root = await navigator.storage.getDirectory();
    const store = await root.getDirectoryHandle("room-test", { create: true });
    const dir = await store.getDirectoryHandle(name, { create: true });
    const found: string[] = [];
    for await (const key of dir.keys()) found.push(key);
    return found.sort();
  }, folder);

async function until(what: () => Promise<boolean> | boolean): Promise<void> {
  const deadline = Date.now() + 20_000;
  while (!(await what())) {
    if (Date.now() > deadline) throw new Error("waited too long");
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

test("waiting for no locks does not end while a tab holds one", async () => {
  const other = await openTab();
  await run({ job: "sync", paths: ["maps/held"] }, { tab: other, keep: true });
  await assert.rejects(locksFree(page, 200), /still held/);
  await other.close();
});

test("making room while another tab downloads leaves what that tab has and gets", async () => {
  await stored("maps/old", "maps/theirs");
  const other = await openTab();
  held = [];
  const download = run({ job: "sync", paths: ["maps/theirs", "maps/coming"] }, { tab: other });
  await until(() => held?.length === 1);
  const freed = await run({ job: "evict", bytes: 1000 * MB });
  for (const go of held ?? []) go();
  held = null;
  assert.equal(freed.value, 1000, "only the map nobody uses");
  assert.equal((await download).value, 1);
  assert.deepEqual(await names("maps"), ["coming", "theirs"]);
  await other.close();
});

test("a game that runs in another tab keeps its files, and loses them once it is closed", async () => {
  const other = await openTab();
  await run({ job: "sync", paths: ["maps/played"] }, { tab: other, keep: true });
  assert.equal((await run({ job: "evict", bytes: 1000 * MB })).value, 0);
  await other.close();
  await locksFree(page);
  assert.equal((await run({ job: "evict", bytes: 1000 * MB })).value, 1000);
});

const PACKS = 400;

// Written as the page's own files: a pack and its index each.
const writePacks = () =>
  page.evaluate(async (count) => {
    const root = await navigator.storage.getDirectory();
    const store = await root.getDirectoryHandle("room-test", { create: true });
    const packs = await store.getDirectoryHandle("packs", { create: true });
    const write = async (name: string, text: string) => {
      const writable = await (await packs.getFileHandle(name, { create: true })).createWritable();
      await writable.write(text);
      await writable.close();
    };
    for (let i = 0; i < count; i++) {
      await write(`p${i}.pack`, "x");
      await write(`p${i}.json`, '{"members":[]}');
    }
  }, PACKS);

test("a tab killed while it makes room leaves no pack that only seems whole", async () => {
  await writePacks();
  const doomed = await openTab();
  const lost = run({ job: "evict", bytes: 1000 * MB }, { tab: doomed }).catch(() => null);
  await until(async () => (await names("packs")).length < 2 * PACKS);
  await doomed.close({ runBeforeUnload: false });
  await lost;
  await locksFree(page);
  const left = await names("packs");
  assert.ok(left.length > 0, "the tab was killed before it was done");
  const whole = new Set(left);
  for (const name of left.filter((n) => n.endsWith(".json")))
    assert.ok(whole.has(name.replace(".json", ".pack")), `${name} has its pack`);
  await run({ job: "evict", bytes: 1000 * MB });
  assert.deepEqual(await names("packs"), [], "the next tab finishes");
});

test("a store the browser emptied while a tab was open is filled again", async () => {
  const other = await openTab();
  await run({ job: "sync", paths: ["maps/a", "maps/b"] }, { tab: other, keep: true });
  await emptyStorage();
  assert.equal((await run({ job: "sync", paths: ["maps/a", "maps/b"] }, { tab: other })).value, 2);
  await other.close();
});

// As the settings do it, on the page itself.
const clearedTo = () =>
  page.evaluate(async () => {
    const path = "/shared/content-store/stored-files.mjs";
    const { clearStored, storedBytes } = await import(path);
    await clearStored();
    return storedBytes();
  });

test("clearing the stored files leaves a running game's, and all goes once it is closed", async () => {
  await run({ job: "sync", paths: ["maps/2mb-old"], own: true });
  const other = await openTab();
  await run({ job: "sync", paths: ["maps/3mb-played"], own: true }, { tab: other, keep: true });
  assert.equal(await clearedTo(), 3 * MB);
  await other.close();
  await locksFree(page);
  assert.equal(await clearedTo(), 0);
  const again = await run({ job: "sync", paths: ["maps/2mb-old"], own: true });
  assert.equal(again.value, 1, "a cleared store is filled again");
});

// Chromium sets aside the next power of two in MiB while a file is written: 8 MiB for 5 MB.
const FITS_ONE_MAP = 11 * MB;

test("a start that does not fit removes the old map before it downloads", async () => {
  await stored("maps/4mb-old");
  await setQuota(FITS_ONE_MAP);
  hits = 0;
  const answer = await run({ job: "start", paths: ["maps/5mb-new"], left: 2 * MB });
  assert.deepEqual(answer, { value: 1 });
  assert.equal(hits, 1, "downloaded once");
  assert.deepEqual(await names("maps"), ["5mb-new"]);
});

test("where the browser does not tell that it is full, the failed download makes room", async () => {
  await stored("maps/4mb-old");
  await setQuota(FITS_ONE_MAP);
  hits = 0;
  assert.deepEqual(await run({ job: "start", paths: ["maps/5mb-new"] }), { value: 1 });
  assert.equal(hits, 2, "downloaded again with room for it");
  assert.deepEqual(await names("maps"), ["5mb-new"]);
});

test("a start larger than the storage says so, told or not, and keeps no half file", async () => {
  await setQuota(3 * MB);
  for (const left of [undefined, 3 * MB]) {
    const { error } = await run({ job: "start", paths: ["maps/5mb-new"], left });
    assert.match(error ?? "", /^StorageShort: 5000000 bytes needed/);
  }
  assert.deepEqual(await names("maps"), []);
});
