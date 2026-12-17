// When the playback bar is shown, measured as a viewer sees it: on load, while playing with
// no input, after each kind of input (a mouse move or a tap, a key), and while paused. The
// convention is YouTube's: shown on load and while paused, hidden about HIDE_MS after the
// last input while playing, and shown again by any input.
import { setTimeout as wait } from "node:timers/promises";
import type { CDPSession, Page } from "playwright-core";
import { Fingers } from "./touch.ts";

const HIDE_WAIT_MS = 4500;
const SETTLE_MS = 900; // a slow (software drawn) page answers late

const shown = (page: Page) => page.evaluate(() => document.documentElement.dataset.bar === "shown");
const playing = (page: Page, on: boolean) =>
  page.evaluate((go) => {
    const { transport } = globalThis.ui.ui.ctx;
    transport.setPlayback(1, !go);
  }, on);

// Reloads the page and reads the bar as soon as the interface exists.
async function onLoad(page: Page, url: string) {
  await page.goto("about:blank");
  await page.goto(url);
  await page.waitForFunction(() => globalThis.ui?.ui?.ctx?.bar !== undefined, null, {
    timeout: 120_000,
  });
  return {
    shownAtLoad: await shown(page),
    pausedAtLoad: await page.evaluate(() => globalThis.ui.ui.ctx.transport.paused()),
  };
}

// An input that is not a mouse move: a tap at empty ground, or a key.
async function tapOrKey(page: Page, cdp: CDPSession, touch: boolean, kind: "tap" | "key") {
  if (kind === "key") return page.keyboard.press("Shift");
  if (touch) return new Fingers(cdp).tap([30, 120]);
  return page.mouse.click(300, 300);
}

export async function barHideChecks(page: Page, cdp: CDPSession, touch: boolean, url: string) {
  const result: Record<string, unknown> = await onLoad(page, url);
  await playing(page, true);
  await wait(HIDE_WAIT_MS);
  result.hiddenAfterIdleWhilePlaying = !(await shown(page));
  if (!touch) {
    await page.mouse.move(400, 400);
    await page.mouse.move(420, 410);
    await wait(SETTLE_MS);
    result.shownByMouseMove = await shown(page);
    await wait(HIDE_WAIT_MS);
    result.hiddenAgain = !(await shown(page));
  }
  await tapOrKey(page, cdp, touch, "tap");
  await wait(SETTLE_MS);
  result.shownByTap = await shown(page);
  await wait(HIDE_WAIT_MS);
  await tapOrKey(page, cdp, touch, "key");
  await wait(SETTLE_MS);
  result.shownByKey = await shown(page);
  await wait(HIDE_WAIT_MS);
  await page.keyboard.press("Space");
  await wait(SETTLE_MS);
  result.pausedBySpace = await page.evaluate(() => globalThis.ui.ui.ctx.transport.paused());
  result.shownWhileJustPaused = await shown(page);
  await wait(HIDE_WAIT_MS);
  result.shownWhilePaused = await shown(page);
  await page.keyboard.press("Space");
  await wait(SETTLE_MS);
  result.resumedBySpace = !(await page.evaluate(() => globalThis.ui.ui.ctx.transport.paused()));
  return result;
}
