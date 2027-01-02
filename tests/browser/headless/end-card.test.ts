// The end card (pages/player/parts/end/) on the demo page's made-up game, in a real browser.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Page } from "playwright-core";
import { withDemo } from "./ui-demo.ts";

interface Transport {
  last: number;
  frame(): number;
  paused(): boolean;
  seek(frame: number): Promise<void>;
}
interface Demo {
  demoUi: { ctx: { transport: Transport } };
}

const card = (page: Page) => page.locator("#end");

// The game at `back` frames before its last.
const goTo = (page: Page, back: number) =>
  page.evaluate((frames) => {
    const { transport } = (window as unknown as Demo).demoUi.ctx;
    return transport.seek(transport.last - frames);
  }, back);

const playback = (page: Page) =>
  page.evaluate(() => {
    const { transport } = (window as unknown as Demo).demoUi.ctx;
    return { frame: transport.frame(), paused: transport.paused() };
  });

test("the end card pauses the game and says who won and what is next", async () => {
  await withDemo(async (page) => {
    assert.equal(await card(page).count(), 0);
    await goTo(page, 0);
    await card(page).waitFor();
    assert.deepEqual(await card(page).locator("p").allInnerTexts(), [
      "Alice won",
      "Next: Isidis, 1v1, 7:41",
    ]);
    assert.deepEqual(await card(page).locator(".button").allInnerTexts(), [
      "Watch again",
      "Next replay",
      "All replays",
      "Close",
    ]);
    assert.equal((await playback(page)).paused, true);
  });
});

test("Watch again plays from the start", async () => {
  await withDemo(async (page) => {
    await goTo(page, 0);
    await card(page).getByText("Watch again").click();
    await card(page).waitFor({ state: "detached" });
    await page.waitForFunction(() => {
      const frame = (window as unknown as Demo).demoUi.ctx.transport.frame();
      return frame > 0 && frame < 300;
    });
    assert.equal((await playback(page)).paused, false);
  });
});

test("a closed card stays away until the end is reached again", async () => {
  await withDemo(async (page) => {
    await goTo(page, 0);
    await card(page).getByText("Close").click();
    await page.waitForTimeout(600); // the player has told its state again
    assert.equal(await card(page).count(), 0);
    await goTo(page, 3000);
    await page.waitForTimeout(600);
    await goTo(page, 0);
    await card(page).waitFor();
  });
});
