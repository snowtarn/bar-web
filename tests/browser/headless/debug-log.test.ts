// Debug mode in a real browser: an exception thrown on the page, an unhandled
// rejection and an exception in a worker reach the session's file on the dev server, and
// every request the page made stayed on its own origin.
import assert from "node:assert/strict";
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { launchHeadless } from "../src/browser.ts";
import { LOGS_FOLDER } from "../src/debug-log.ts";
import { startServer } from "../src/static-server.ts";

const REPO = new URL("../../../", import.meta.url).pathname;

const PAGE = `<!doctype html><canvas></canvas><div id="status"></div>
<script type="module">
  import { startDebug } from "/pages/player/debug/index.mjs";
  const page = { canvas: document.querySelector("canvas"), status: document.getElementById("status") };
  const debug = startDebug(new URLSearchParams(location.search), page);
  window.session = debug.session;
  // a player's worker messages reach the log as the stream player passes them on
  const player = { paused: true, status: () => ({}), onWorkerLog: null };
  debug.attachPlayer(player);
  const worker = new Worker("/worker.mjs", { type: "module" });
  worker.onmessage = ({ data }) => player.onWorkerLog?.(data);
  setTimeout(() => { console.warn("page warning"); throw new Error("page boom"); }, 300);
  Promise.reject(new Error("page rejection"));
  window.ready = true;
</script>`;

const WORKER = `
import { reportWorkerLogs } from "/renderer/ts/stream/dist/worker/worker-log.js";
reportWorkerLogs(self, (log) => postMessage(log));
setTimeout(() => { throw new Error("worker boom"); }, 500);
`;

// A site with the pages and the stream package's build, and a page and a worker of its own.
function makeSite(): string {
  const root = mkdtempSync(join(tmpdir(), "debug-site-"));
  symlinkSync(join(REPO, "pages"), join(root, "pages"));
  symlinkSync(join(REPO, "renderer"), join(root, "renderer"));
  writeFileSync(join(root, "index.html"), PAGE);
  writeFileSync(join(root, "worker.mjs"), WORKER);
  return root;
}

type Entry = { kind?: string; message?: string; text?: string };

function loggedEntries(root: string): Entry[] {
  const folder = join(root, LOGS_FOLDER);
  try {
    return readdirSync(folder).flatMap((name) =>
      readFileSync(join(folder, name), "utf8")
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line).entry as Entry),
    );
  } catch {
    return [];
  }
}

async function waitFor(done: () => boolean, ms = 8000): Promise<void> {
  for (const start = Date.now(); !done() && Date.now() - start < ms; )
    await new Promise((resolve) => setTimeout(resolve, 100));
}

test("errors on the page and in a worker reach the session's file, and nothing leaves the origin", async () => {
  const root = makeSite();
  const server = await startServer(root, 0, undefined, { debug: {} });
  const session = await launchHeadless();
  const origin = `http://localhost:${server.port}`;
  const outside: string[] = [];
  session.page.on("request", (r) => r.url().startsWith(origin) || outside.push(r.url()));
  try {
    await session.page.goto(`${origin}/index.html`);
    const id = await session.page.evaluate(() => (window as { session?: string }).session);
    const has = (kind: string, text: string) => (e: Entry) =>
      e.kind === kind && `${e.message ?? e.text}`.includes(text);
    await waitFor(() => loggedEntries(root).some(has("worker", "worker boom")));
    await waitFor(() => loggedEntries(root).some(has("error", "page boom")));
    const entries = loggedEntries(root);
    assert.ok(entries.some(has("error", "page boom")), "the page's exception");
    assert.ok(entries.some(has("rejection", "page rejection")), "the page's rejection");
    assert.ok(entries.some(has("worker", "worker boom")), "the worker's exception");
    assert.ok(entries.some(has("console", "page warning")), "console.warn");
    assert.ok(
      entries.some((e) => e.kind === "device"),
      "the device",
    );
    assert.ok(readdirSync(join(root, LOGS_FOLDER)).every((n) => n.endsWith(`-${id}.jsonl`)));
    assert.deepEqual(outside, []);
  } finally {
    await session.close();
    await server.close();
    rmSync(root, { recursive: true }); // the symlinks go, not what they point to
  }
});
