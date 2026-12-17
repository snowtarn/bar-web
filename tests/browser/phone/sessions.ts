// Every load of the page is a new debug session: the page is opened
// `loads` times with debug=1 on a server that keeps the debug log, and each
// load must leave its own log file, named by the session id the page shows in
// the advanced section.

import { readdirSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import type { Page } from "playwright-core";

// The session id this load shows (its debug handle), once it has drawn.
async function sessionOfLoad(page: Page, url: string): Promise<string> {
  await page.goto(url);
  await page.waitForFunction(() => (globalThis.ui?.viewer?.framesDrawn ?? 0) > 2, null, {
    timeout: 300_000,
  });
  await wait(1500); // a batch of the log is sent every 500 ms
  return page.evaluate(
    () => globalThis.ui.ui.ctx.about.text().match(/Session id: (\w+)/)?.[1] ?? "",
  );
}

export async function sessionChecks(
  page: Page,
  url: string,
  site: string,
  loads = 2,
): Promise<Record<string, unknown>> {
  const ids: string[] = [];
  for (let i = 0; i < loads; i++) ids.push(await sessionOfLoad(page, `${url}&debug=1`));
  await page.goto("about:blank"); // the last batch goes as the page is hidden
  await wait(1000);
  const files = readdirSync(join(site, "debug-logs")).sort();
  const each = ids.map((id) => files.filter((f) => f.endsWith(`-${id}.jsonl`)).length);
  // (the runner's first load is a session too: the server says debug is on)
  const ok = new Set(ids).size === loads && each.every((n) => n === 1);
  return { ok, ids, files };
}
