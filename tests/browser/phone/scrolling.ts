// Panels taller than a phone's screen scroll by finger inside their own box,
// and the camera behind them stays: the gear menu with its advanced section
// open, and the player overview's list. Each is scrolled to its end by
// finger swipes (real touch events) and must show its last row.
import type { Page } from "playwright-core";
import type { Fingers, Point } from "./touch.ts";

const SWIPES = 8;

interface Scrolled {
  taller: boolean; // the panel is taller than its box (else there is nothing to check)
  reachedEnd: boolean;
  lastRowShown: boolean;
  cameraStill: boolean;
}

function cameraKey(page: Page): Promise<string> {
  return page.evaluate(() => {
    const c = globalThis.ui.viewer.camera;
    return [c.target[0], c.target[2], c.distance, c.yaw].map((v) => v.toFixed(1)).join();
  });
}

// The box of `selector`, its scroll state and whether the end of its last shown child is inside it.
function scrollState(page: Page, selector: string) {
  return page.evaluate((s) => {
    const box = document.querySelector(s) as HTMLElement;
    const r = box.getBoundingClientRect();
    const shown = [...box.children].filter((c) => c.getBoundingClientRect().height > 0);
    const last = shown.at(-1)?.getBoundingClientRect();
    return {
      rect: [r.x, r.y, r.width, r.height],
      taller: box.scrollHeight > box.clientHeight + 1,
      atEnd: box.scrollTop + box.clientHeight >= box.scrollHeight - 1,
      lastInside: last ? last.bottom <= r.bottom + 1 && last.bottom > r.top : false,
    };
  }, selector);
}

// Swipes up inside `selector` until it is scrolled to its end.
async function scrollToEnd(page: Page, fingers: Fingers, selector: string): Promise<Scrolled> {
  const camera = await cameraKey(page);
  let state = await scrollState(page, selector);
  const [x, y, w, h] = state.rect as [number, number, number, number];
  const from: Point = [x + w / 2, y + h * 0.8];
  const to: Point = [x + w / 2, y + h * 0.2];
  for (let i = 0; i < SWIPES && !state.atEnd; i++) {
    await fingers.drag(from, to, 12);
    await page.waitForTimeout(250);
    state = await scrollState(page, selector);
  }
  return {
    taller: state.taller,
    reachedEnd: state.atEnd,
    lastRowShown: state.lastInside,
    cameraStill: (await cameraKey(page)) === camera,
  };
}

// The gear menu (advanced section open) and the player overview's list.
export async function panelsScroll(page: Page, fingers: Fingers) {
  await page.evaluate(() => {
    const { ctx } = globalThis.ui.ui;
    ctx.followCamera(null);
    if (ctx.bar.ui.menu.hidden) ctx.bar.ui.gear.click();
    (document.querySelector("#bar-menu .disclosure") as HTMLElement | null)?.click();
  });
  const menu = await scrollToEnd(page, fingers, "#bar-menu");
  await page.evaluate(() => globalThis.ui.ui.ctx.bar.closeMenu());
  await page.evaluate(() => globalThis.ui.ui.ctx.panels.players.set(true));
  const players = await scrollToEnd(page, fingers, "#players .body");
  return { menu, players };
}
