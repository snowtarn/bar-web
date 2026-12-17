// Leaving a replay and coming back resumes it (player/ui/resume.mjs): the page is
// left at a paused frame with the camera moved, opened again from the same
// address without a time, and must come back at that frame, camera and paused;
// opened with a link's own time, the link wins.
import type { Page } from "playwright-core";

const SECONDS_IN_LINK = 30;

interface Place {
  frame: number;
  paused: boolean;
  x: number;
  z: number;
}

// Opens `url` and waits for the interface's start (a link's or a remembered seek).
async function openAndStart(page: Page, url: string): Promise<Place> {
  await page.goto(url);
  await page.waitForFunction(() => (globalThis.ui?.viewer?.framesDrawn ?? 0) > 2, null, {
    timeout: 300_000,
  });
  await page.evaluate(() => globalThis.ui.ui.ctx.ready);
  return place(page);
}

function place(page: Page): Promise<Place> {
  return page.evaluate(() => {
    const { ctx } = globalThis.ui.ui;
    const c = globalThis.ui.viewer.camera;
    return {
      frame: ctx.transport.frame(),
      paused: ctx.transport.paused(),
      x: Math.round(c.target[0]),
      z: Math.round(c.target[2]),
    };
  });
}

// Seeks to `frame` paused, moves the camera and leaves the page.
async function leaveAt(page: Page, frame: number): Promise<Place> {
  await page.evaluate(async (f) => {
    const { ctx } = globalThis.ui.ui;
    ctx.transport.setPlayback(1, true);
    await ctx.transport.seek(f);
    const c = globalThis.ui.viewer.camera;
    c.target[0] += 300;
    c.target[2] += 200;
    globalThis.ui.viewer.cameraMoved();
  }, frame);
  const left = await place(page);
  await page.goto("about:blank"); // the page is hidden and left: it keeps its place
  return left;
}

// `url`: the watch page's address without a time.
export async function resumeChecks(page: Page, url: string, frame: number) {
  await openAndStart(page, url);
  const left = await leaveAt(page, frame);
  const back = await openAndStart(page, url);
  const linked = await openAndStart(page, `${url}&t=${SECONDS_IN_LINK}`);
  const resumed =
    Math.abs(back.frame - left.frame) <= 2 && back.paused && back.x === left.x && back.z === left.z;
  const linkWins = Math.abs(linked.frame - SECONDS_IN_LINK * 30) <= 2;
  return { ok: resumed && linkWins, left, back, linked, resumed, linkWins };
}
