// The render scale on the page: the gear menu's resolution row (in its
// advanced section; pictured, scrolled into view), then each choice in turn
// through its button, with the canvas size it gives and a picture at the device's own pixels (so
// that the pictures show what the screen shows). Automatic last, after a few
// seconds of drawing: the ratio the controller settled at.
import { setTimeout as wait } from "node:timers/promises";
import type { Page } from "playwright-core";

type Result = Record<string, unknown>;

// The canvas and the ratio drawn at now, after choosing `setting` by its button.
function choose(page: Page, setting: string): Promise<Result> {
  return page.evaluate(async (s) => {
    const { ui, viewer } = globalThis.ui;
    const button = document.querySelector(`#bar-menu [data-scale="${s}"]`) as HTMLElement | null;
    if (!button) throw new Error(`no resolution button ${s}`);
    button.click();
    for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(r));
    ui.ctx.bar.closeMenu();
    return {
      setting: s,
      pixelRatio: viewer.pixelRatio,
      canvas: [viewer.canvasWidth, viewer.canvasHeight],
      css: [innerWidth, innerHeight],
    };
  }, setting);
}

async function openMenuAtResolution(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const { ctx } = globalThis.ui.ui;
    ctx.bar.ui.gear.click();
    // the row is in the advanced section, collapsed until opened
    if (!ctx.advancedOpen)
      (document.querySelector("#bar-menu .disclosure") as HTMLElement)?.click();
    const buttons = [...document.querySelectorAll("#bar-menu [data-scale]")] as HTMLElement[];
    buttons[0]?.scrollIntoView({ block: "center" });
    return buttons.map((b) => b.dataset.scale ?? "");
  });
}

export async function resolutionChecks(
  page: Page,
  shot: (name: string, device?: boolean) => Promise<void>,
  { settleMs = 8000 }: { settleMs?: number } = {},
): Promise<Result> {
  const choices = await openMenuAtResolution(page);
  await wait(400);
  await shot("resolution-menu");
  const fixed: Result[] = [];
  for (const setting of choices.filter((c) => c !== "auto")) {
    fixed.push(await choose(page, setting));
    await wait(1500);
    await shot(`resolution-${setting}`, true);
    await openMenuAtResolution(page);
  }
  const auto = await choose(page, "auto");
  await wait(settleMs);
  const settled = await page.evaluate(() => {
    const { viewer } = globalThis.ui;
    const s = viewer.renderScale;
    return {
      pixelRatio: viewer.pixelRatio,
      canvas: [viewer.canvasWidth, viewer.canvasHeight],
      changes: s?.changes,
      lastChange: s?.lastChange,
      medianMs: s?.medianMs,
    };
  });
  await shot("resolution-auto", true);
  return { choices, fixed, auto: { ...auto, settled } };
}
