// Several tabs of one browser profile on one site at once, to see what the cache in OPFS does
// when tabs share it: the same replay, different replays, a tab killed in the middle.
// The site (scripts/browser-replay.sh --site-only) is served here; each tab opens its page
// after its delay, and may be closed (killed, without letting it finish) after a time.
// Afterwards one more tab checks every pool file of the cache against the hash in its name.
//
// Usage: tabs.ts --site DIR [--host | --profile DIR] [--port N] [--timeout S]
//                [--cold] --tab "PAGE@DELAY_S[!KILL_AFTER_S]"...   (PAGE: the path and query from the site's root)
//        --host: Chrome on the host (it holds the host-browser lock); otherwise headless Chromium
//        on this machine, with --profile kept between runs (the cache stays) or a fresh one.

import { type ChildProcess, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import type { Page } from "playwright-core";
import { connectHost, launchHeadless, type Session } from "./browser.ts";
import { coldStart } from "./cold-start.ts";
import { hostBrowserLockPath, hostCdpUrl } from "./config.ts";
import { acquireHostLock } from "./lock.ts";
import { runPage } from "./run-page.ts";

interface TabSpec {
  page: string;
  delayS: number;
  killAfterS?: number;
}

export function parseTab(text: string): TabSpec {
  const match = /^(.+?)@(\d+(?:\.\d+)?)(?:!(\d+(?:\.\d+)?))?$/.exec(text);
  if (!match) throw new Error(`a tab is "PAGE@DELAY_S[!KILL_AFTER_S]", not "${text}"`);
  const [, page, delay, kill] = match;
  return { page, delayS: Number(delay), killAfterS: kill === undefined ? undefined : Number(kill) };
}

// Every pool file under content/pool of the cache: complete, and its content has the hash it is named by.
async function checkCache(page: Page): Promise<unknown> {
  return page.evaluate(async () => {
    const verifyFile = "/pages/player/replay/verify-file.mjs"; // served by the site
    const { gzipMd5 } = await import(verifyFile);
    const root = await navigator.storage.getDirectory();
    const out = { pool: 0, bad: [] as string[], tmp: [] as string[], stray: [] as string[] };
    const cache = await root.getDirectoryHandle("bar-web-content-v2").catch(() => null);
    const content = await cache?.getDirectoryHandle("content").catch(() => null);
    if (!content) return { ...out, note: "no cache" };
    for await (const [shard, dir] of (await content.getDirectoryHandle("pool")).entries()) {
      for await (const [name, handle] of (dir as FileSystemDirectoryHandle).entries()) {
        const file = await (handle as FileSystemFileHandle).getFile();
        const md5 = shard + name.replace(/\.gz$/, "");
        out.pool++;
        if ((await gzipMd5(file.stream()).catch(() => "unreadable")) !== md5) out.bad.push(md5);
      }
    }
    for (const dir of [cache, content]) {
      const tmp = await dir?.getDirectoryHandle("tmp").catch(() => null);
      if (tmp) for await (const name of tmp.keys()) out.tmp.push(name);
    }
    for await (const name of content.keys()) if (name.endsWith(".log")) out.stray.push(name);
    return out;
  });
}

async function runTab(session: Session, spec: TabSpec, origin: string, timeoutMs: number) {
  await sleep(spec.delayS * 1000);
  const started = Date.now();
  const run = runPage(session.page, { url: `${origin}/${spec.page}`, timeoutMs });
  if (spec.killAfterS === undefined) return { spec, ...(await run), killed: false };
  run.catch(() => {});
  await sleep(spec.killAfterS * 1000);
  await session.page.close({ runBeforeUnload: false }).catch(() => {});
  return { spec, killed: true, durationMs: Date.now() - started };
}

function startServer(site: string, port: string): ChildProcess {
  return spawn("node", [new URL("./serve.ts", import.meta.url).pathname, site, "--port", port], {
    stdio: "inherit",
  });
}

const summary = (r: Awaited<ReturnType<typeof runTab>>) => {
  const result = (r as { result?: Record<string, unknown> }).result;
  return {
    page: r.spec.page.slice(0, 60),
    delayS: r.spec.delayS,
    killed: r.killed,
    durationS: Math.round((r.durationMs ?? 0) / 1000),
    failure: (r as { failure?: string }).failure,
    pageErrors: (r as { pageErrors?: string[] }).pageErrors?.slice(0, 3),
    ok: result?.ok,
    files: (result?.files as { download?: unknown; content?: unknown } | undefined)?.content,
    sync: result?.syncCheck ?? result?.sync,
  };
};

async function main() {
  const { values } = parseArgs({
    options: {
      site: { type: "string" },
      host: { type: "boolean", default: false },
      cold: { type: "boolean", default: false },
      profile: { type: "string" },
      port: { type: "string", default: "8151" },
      timeout: { type: "string", default: "900" },
      tab: { type: "string", multiple: true },
    },
  });
  if (!values.site || !values.tab?.length) throw new Error("usage: tabs.ts --site DIR --tab ...");
  const specs = values.tab.map(parseTab);
  const lock = values.host ? await acquireHostLock(hostBrowserLockPath()) : null;
  const server = startServer(values.site, values.port);
  const scratch = values.profile ?? mkdtempSync(join(tmpdir(), "bar-web-tabs-"));
  const sessions: Session[] = [];
  try {
    await sleep(1500);
    const origin = `http://localhost:${values.port}`;
    if (values.host) {
      for (const _ of specs) sessions.push(await connectHost(hostCdpUrl(), { autoClean: false }));
    } else {
      const first = await launchHeadless({ profile: scratch });
      sessions.push(first);
      for (const _ of specs.slice(1))
        sessions.push({ ...first, page: await first.page.context().newPage() });
    }
    if (values.cold) await coldStart(sessions[0].page, origin);
    const timeoutMs = Number(values.timeout) * 1000;
    const runs = await Promise.all(specs.map((s, i) => runTab(sessions[i], s, origin, timeoutMs)));
    for (const r of runs) console.log(JSON.stringify(summary(r)));
    const [first] = sessions;
    const page = first.page.isClosed() ? await first.page.context().newPage() : first.page;
    await page.goto(`${origin}/manifest.json`); // any page of the origin: the cache is its OPFS
    console.log(JSON.stringify({ cache: await checkCache(page) }));
  } finally {
    for (const s of sessions) await s.close().catch(() => {});
    server.kill();
    if (!values.profile) rmSync(scratch, { recursive: true, force: true });
    lock?.release();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
