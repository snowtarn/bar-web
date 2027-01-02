// The interface's demo page (tests/browser/pages/ui-demo, its made-up replay) in headless
// Chromium, with the usage events it gives collected in window.seen.
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "playwright-core";
import { launchHeadless } from "../src/browser.ts";
import { waitForResult } from "../src/run-page.ts";
import { startServer } from "../src/static-server.ts";

export const REPO = new URL("../../../", import.meta.url).pathname;

const PAGE = `<!doctype html><meta charset="utf-8">
<link rel="stylesheet" href="/pages/player/viewer/hud.css">
<link rel="stylesheet" href="/pages/ui/ui.css">
<link rel="stylesheet" href="/pages/player/ui/interface.css">
<link rel="stylesheet" href="/pages/player/ui/connection/connection.css">
<link rel="stylesheet" href="/pages/player/parts/parts.css">
<link rel="stylesheet" href="/pages/player/parts/events/events.css">
<script type="module">
  import { watchActions } from "/pages/usage/actions.mjs";
  import { checkedEvent, EVENTS } from "/pages/usage/catalogue.mjs";
  import { demo } from "/tests/browser/pages/ui-demo/demo.mjs";
  window.events = EVENTS;
  window.seen = [];
  watchActions(document, (name, fields) => window.seen.push(checkedEvent(name, fields)));
  window.result = await demo(document.body, new URLSearchParams("connection=playing&events=1"));
</script>`;

export async function withDemo(fn: (page: Page) => Promise<void>): Promise<void> {
  const root = mkdtempSync(join(tmpdir(), "ui-actions-"));
  symlinkSync(join(REPO, "pages"), join(root, "pages"));
  symlinkSync(join(REPO, "tests"), join(root, "tests"));
  writeFileSync(join(root, "index.html"), PAGE);
  const server = await startServer(root, 0);
  const session = await launchHeadless();
  try {
    await session.page.goto(`http://localhost:${server.port}/index.html`);
    await waitForResult(session.page);
    await fn(session.page);
  } finally {
    await session.close();
    await server.close();
    rmSync(root, { recursive: true });
  }
}
