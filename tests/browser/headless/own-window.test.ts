// The host's browser is shared: while we open our window, other programs open tabs of their own.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { connectHost, launchHeadless } from "../src/browser.ts";

const OTHERS = "data:text/html,another-program";
const BETWEEN_TABS_MS = 15; // connecting keeps up with it

/** Where the browser with this profile listens: it writes that down soon after its start. */
async function devToolsUrl(profile: string): Promise<string> {
  const file = join(profile, "DevToolsActivePort");
  while (!existsSync(file)) await sleep(50);
  return `http://127.0.0.1:${readFileSync(file, "utf8").split("\n")[0]}`;
}

async function withSharedBrowser(run: (url: string) => Promise<void>): Promise<void> {
  const profile = mkdtempSync(join(tmpdir(), "own-window-"));
  const session = await launchHeadless({ profile, args: ["--remote-debugging-port=0"] });
  try {
    await run(await devToolsUrl(profile));
  } finally {
    await session.close();
    rmSync(profile, { recursive: true, force: true });
  }
}

const openTab = (url: string) => fetch(`${url}/json/new?${OTHERS}`, { method: "PUT" });

/** Opens tabs one after the other until `done`; how many. */
async function openTabsUntil(url: string, done: Promise<unknown>): Promise<number> {
  let open = true;
  void done.finally(() => {
    open = false;
  });
  let opened = 0;
  for (; open; opened++) {
    await openTab(url);
    await sleep(BETWEEN_TABS_MS);
  }
  return opened;
}

async function countOfOthers(url: string): Promise<number> {
  const tabs = (await (await fetch(`${url}/json/list`)).json()) as { url: string }[];
  return tabs.filter((tab) => tab.url === OTHERS).length;
}

test("a run takes the window it opened, and closes no other tab", () =>
  withSharedBrowser(async (url) => {
    const connecting = connectHost(url, { autoClean: false });
    const opened = await openTabsUntil(url, connecting);
    const session = await connecting;
    const taken = session.page.url();
    await session.close();
    assert.equal(taken, "about:blank");
    assert.ok(opened > 0);
    assert.equal(await countOfOthers(url), opened);
  }));
