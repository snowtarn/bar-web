// Helpers for the headless Chromium tests: launch with chosen flags, serve a test page,
// read a pixel out of a screenshot, wait for Web Locks.
import { readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import type { Page } from "playwright-core";
import type { HeadlessOptions } from "../src/browser.ts";
import { launchHeadless } from "../src/browser.ts";

const ORIGIN = "http://localhost"; // a secure context, which WebGPU needs; about:blank is not

function pageFile(name: string): string {
  return readFileSync(new URL(`./pages/${name}.html`, import.meta.url), "utf8");
}

// Runs `body` on a page showing headless/pages/<name>.html, then closes the browser.
export async function withPage<T>(
  name: string,
  options: HeadlessOptions,
  body: (page: Page) => Promise<T>,
): Promise<T> {
  const session = await launchHeadless(options);
  try {
    const { page } = session;
    const html = pageFile(name);
    await page.route(`${ORIGIN}/`, (route) =>
      route.fulfill({ contentType: "text/html", body: html }),
    );
    await page.goto(`${ORIGIN}/`);
    return await body(page);
  } finally {
    await session.close();
  }
}

// RGBA of one pixel of a PNG, decoded by the page itself.
export function pixelOf(page: Page, png: Buffer, x: number, y: number): Promise<number[]> {
  return page.evaluate(
    async ({ base64, x, y }) => {
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
      const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d");
      if (!context) throw new Error("no 2d context");
      context.drawImage(bitmap, 0, 0);
      return [...context.getImageData(x, y, 1, 1).data];
    },
    { base64: png.toString("base64"), x, y },
  );
}

// Waits until no tab or worker of the page's origin holds a Web Lock: those of a closed one are
// freed a moment later. Not with waitForFunction, which takes an async function's promise for true.
export async function locksFree(page: Page, timeoutMs = 20_000): Promise<void> {
  const held = () => page.evaluate(async () => (await navigator.locks.query()).held?.length);
  const deadline = Date.now() + timeoutMs;
  while ((await held()) !== 0) {
    if (Date.now() > deadline) throw new Error("locks are still held");
    await sleep(5);
  }
}
