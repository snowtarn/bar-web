// Usage: node playback/screens.ts --out DIR [--states none,playing,buffering,too-slow,offline,view]
// Pictures of the connection mark and view on the interface's demo page
// (tests/browser/pages/ui-demo with a made-up playback buffer status), at two phone sizes
// (landscape, touch) and a laptop's, in headless Chromium. "frame-rate": healthy, with the frame rate overlay on; "none": the page
// without a status; "view": the connection view open.
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "playwright-core";
import { REPO } from "../landing/site.ts";
import { HEADLESS_CHROMIUM_ARGS } from "../src/config.ts";
import { waitForResult } from "../src/run-page.ts";
import { startServer } from "../src/static-server.ts";

const { values } = parseArgs({
  options: {
    out: { type: "string" },
    states: { type: "string", default: "none,playing,buffering,too-slow,offline,view" },
  },
});
if (!values.out) throw new Error("usage: screens.ts --out DIR");
const out = resolve(values.out);
mkdirSync(out, { recursive: true });

export const SIZES = [
  { name: "phone", width: 844, height: 390, touch: true },
  { name: "small-phone", width: 667, height: 375, touch: true },
  { name: "laptop", width: 1440, height: 900, touch: false },
];

function address(state: string): string {
  if (state === "none") return "";
  if (state === "view") return "connection=playing&view=1";
  if (state === "frame-rate") return "connection=playing&overlay=1";
  return `connection=${state}`;
}

const server = await startServer(REPO, 0, undefined, { isolation: false });
const browser = await chromium.launch({ args: HEADLESS_CHROMIUM_ARGS });
try {
  for (const size of SIZES) {
    const context = await browser.newContext({
      viewport: { width: size.width, height: size.height },
      isMobile: size.touch,
      hasTouch: size.touch,
      deviceScaleFactor: 2,
    });
    const page = await context.newPage();
    for (const state of values.states.split(",")) {
      const url = `http://localhost:${server.port}/tests/browser/pages/ui-demo/index.html?${address(state)}`;
      await page.goto(url);
      await waitForResult(page);
      await page.locator("#bar-edge").dispatchEvent("pointerdown"); // shows the bar where it hides
      await page.waitForTimeout(400);
      await page.screenshot({ path: join(out, `${size.name}-${state}.png`) });
    }
    await context.close();
  }
} finally {
  await browser.close();
  await server.close();
}
