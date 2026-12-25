// The download path in a real browser (real OPFS, real fetch): a request the server never
// answers is abandoned and retried, a download that fails names its file, and the next
// visit downloads only what is missing, and tabs share the cache (several tabs downloading at
// once, a tab killed mid-download). The unit tests of pages/player/replay cover the
// logic with a fake OPFS; this checks the pieces that only a browser has.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import type { Page } from "playwright-core";
import { launchHeadless, type Session } from "../src/browser.ts";
import { locksFree } from "./helpers.ts";

const PAGES_DIR = new URL("../../../pages/", import.meta.url);
const MODULE_DIRS = ["/player/replay/", "/player/data/", "/shared/"]; // the store's modules and what they import
const NAMES = ["a", "b", "c", "d"];
const WORKER = `
import { openCache, syncFiles } from "/player/replay/opfs-cache.mjs";
onmessage = async ({ data: { names, limits } }) => {
  const dir = await openCache("test-cache");
  const entries = names.map((n) => ({ path: "files/" + n, url: "/files/" + n, stamp: "s-" + n }));
  try {
    const notes = [];
    const result = await syncFiles(dir, entries, { limits, onNote: (n) => notes.push(n) });
    postMessage({ result, notes });
  } catch (error) {
    postMessage({ error: error.message, file: error.file });
  }
};`;
const PAGE = `<!doctype html><script type="module">
window.run = (names, limits) => new Promise((resolve) => {
  const worker = new Worker("/worker.mjs", { type: "module" });
  worker.onmessage = ({ data }) => { resolve(data); worker.terminate(); };
  worker.postMessage({ names, limits });
});
window.ready = true;
</script>`;

let server: Server;
let origin: string;
let session: Session | undefined;
const profile = mkdtempSync(join(tmpdir(), "bar-web-opfs-tabs-"));
let page: Page;
const hits: Record<string, number> = {};
let silent = new Set<string>();
let gone = new Set<string>();
const GONE_AFTER_MS = 200; // the other files are there by then
let delayMs = 0; // every answer waits this long

before(async () => {
  server = createServer((req, res) => {
    const url = req.url ?? "";
    if (url === "/") return void res.writeHead(200, { "content-type": "text/html" }).end(PAGE);
    if (url === "/worker.mjs")
      return void res.writeHead(200, { "content-type": "text/javascript" }).end(WORKER);
    if (MODULE_DIRS.some((dir) => url.startsWith(dir))) {
      const body = readFileSync(new URL(url.slice(1), PAGES_DIR));
      return void res.writeHead(200, { "content-type": "text/javascript" }).end(body);
    }
    hits[url] = (hits[url] ?? 0) + 1;
    if (silent.has(url)) return; // accepted, never answered
    if (gone.has(url)) return void setTimeout(() => res.writeHead(404).end(), GONE_AFTER_MS);
    setTimeout(() => res.end(`content of ${url}`), delayMs);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  session = await launchHeadless({ profile }); // a persistent context: its pages are tabs of one profile
  page = session.page;
  await page.goto(`${origin}/`);
  await page.waitForFunction(() => (window as { ready?: boolean }).ready);
});

after(async () => {
  await session?.close();
  rmSync(profile, { recursive: true, force: true });
  server.closeAllConnections();
  server.close();
});

const limits = { stallMs: 400, attempts: 2, backoffMs: 10 };
interface Outcome {
  result: { files: number; downloadedFiles: number; retries: number };
  notes: string[];
  error: string;
  file: string;
}
type Run = (names: string[], limits: object) => Promise<Outcome>;
const run = (names: string[]) =>
  page.evaluate(([n, l]) => (window as unknown as { run: Run }).run(n, l), [
    names,
    limits,
  ] as const);

test("a failing download names its file, and the next visit downloads only what is missing", async () => {
  gone = new Set(["/files/c"]);
  const failed = await run(NAMES);
  assert.equal(failed.file, "files/c");
  assert.match(failed.error, /files\/c: HTTP 404 .*1 attempt/);
  gone = new Set();
  for (const key of Object.keys(hits)) hits[key] = 0;
  const resumed = await run(NAMES);
  assert.equal(resumed.result.files, 4);
  assert.ok(resumed.result.downloadedFiles < 4, "finished files were kept");
  assert.equal(
    Object.values(hits).reduce((a, b) => a + b, 0),
    resumed.result.downloadedFiles,
  );
});

test("a request that is answered late is retried and the load goes on", async () => {
  silent = new Set(["/files/x"]);
  const load = run(["x"]);
  await untilAsked("/files/x"); // the first request stays unanswered, the next is answered
  silent.clear();
  const done = await load;
  assert.equal(done.result.retries, 1);
  assert.match(done.notes.join("\n"), /retry 1 of files\/x: no bytes/);
});

test("a stored file that was emptied is downloaded again", async () => {
  await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle("test-cache");
    const files = await dir.getDirectoryHandle("files");
    const writable = await (await files.getFileHandle("a")).createWritable();
    await writable.close(); // truncated to nothing
  });
  for (const key of Object.keys(hits)) hits[key] = 0;
  const again = await run(NAMES);
  assert.equal(again.result.downloadedFiles, 1);
  assert.equal(hits["/files/a"], 1);
});

// A second tab of the same browser profile (the same origin, so the same OPFS and locks).
async function openTab(): Promise<Page> {
  const tab = await page.context().newPage();
  await tab.goto(`${origin}/`);
  await tab.waitForFunction(() => (window as { ready?: boolean }).ready);
  return tab;
}

const runIn = (tab: Page, names: string[]) =>
  tab.evaluate(([n, l]) => (window as unknown as { run: Run }).run(n, l), [names, limits] as const);

// What the cache holds: each file under files/ with its text, and the temporary directories left.
const readCache = (tab: Page) =>
  tab.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle("test-cache");
    const files: Record<string, string> = {};
    for await (const [name, handle] of (await dir.getDirectoryHandle("files")).entries())
      files[name] = await (await (handle as FileSystemFileHandle).getFile()).text();
    const tmp = await dir.getDirectoryHandle("tmp").catch(() => null);
    const contexts: string[] = [];
    if (tmp) for await (const name of tmp.keys()) contexts.push(name);
    return { files, contexts };
  });

// Resolves once the server has been asked for `path` (a fixed wait fails on a busy machine).
async function untilAsked(path: string, timeoutMs = 10_000): Promise<void> {
  const started = Date.now();
  while (!hits[path]) {
    if (Date.now() - started > timeoutMs) throw new Error(`${path} was never asked for`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

const clearHits = () => {
  for (const key of Object.keys(hits)) delete hits[key];
};
const clearStore = () =>
  page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    await root.removeEntry("test-cache", { recursive: true });
  });

test("two tabs downloading the same files at once fetch each file once, and both finish", async () => {
  await clearStore();
  clearHits();
  delayMs = 150;
  const names = ["m", "n", "o", "p", "q", "r"];
  const other = await openTab();
  const [one, two] = await Promise.all([run(names), runIn(other, names)]);
  await other.close();
  delayMs = 0;
  assert.equal(one.result.downloadedFiles + two.result.downloadedFiles, names.length);
  assert.ok(
    names.every((n) => hits[`/files/${n}`] === 1),
    JSON.stringify(hits),
  );
  const { files } = await readCache(page);
  for (const n of names) assert.equal(files[n], `content of /files/${n}`);
});

// A dying tab may still write a moment after its locks are free, so not the first visit but a
// later one may find its temporary files. Each visit leaves its own until the next.
async function untilSwept(names: string[], timeoutMs = 10_000): Promise<void> {
  const started = Date.now();
  while ((await readCache(page)).contexts.length !== 1) {
    if (Date.now() - started > timeoutMs) throw new Error("temporary files were never swept");
    await run(names);
  }
}

test("a tab killed in the middle of a download leaves no half file, and another tab finishes the file", async () => {
  await clearStore();
  clearHits();
  silent = new Set(["/files/k"]);
  const doomed = await openTab();
  const lost = runIn(doomed, ["k", "l"]).catch(() => null);
  await untilAsked("/files/k"); // the doomed tab is in the middle of k's download
  await doomed.close({ runBeforeUnload: false });
  await lost;
  await locksFree(page);
  silent = new Set();
  const finished = await run(["k", "l"]);
  assert.ok(finished.result.downloadedFiles >= 1);
  const { files } = await readCache(page);
  assert.equal(files.k, "content of /files/k");
  assert.equal(files.l, "content of /files/l");
  await untilSwept(["k", "l"]);
});
