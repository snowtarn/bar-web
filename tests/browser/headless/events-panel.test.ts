// The Events panel (pages/player/ui/events/) on the demo page's made-up game, in a real browser.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Page } from "playwright-core";
import { withDemo } from "./ui-demo.ts";

const ROWS = "#events .rows li";

interface Demo {
  demoUi: {
    ctx: {
      transport: {
        frame(): number;
        seek(frame: number): Promise<void>;
        setPlayback(speed: number, paused: boolean): void;
      };
      bar: { setSpoilers(on: boolean): void };
      settings: { spoilers: boolean };
    };
  };
}

const press = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((e) => (e as HTMLElement).click());

const frameShown = (page: Page) =>
  page.evaluate(() => (window as unknown as Demo).demoUi.ctx.transport.frame());

const rowCount = (page: Page) => page.locator(ROWS).count();

// The panel open and the game paused at `frame`.
async function openAt(page: Page, frame: number): Promise<void> {
  await page.evaluate(async (to) => {
    const { transport } = (window as unknown as Demo).demoUi.ctx;
    transport.setPlayback(1, true);
    await transport.seek(to);
  }, frame);
  await press(page, "#bar .extra");
}

const until = (page: Page, frame: number) =>
  page.waitForFunction(
    (wanted) => (window as unknown as Demo).demoUi.ctx.transport.frame() === wanted,
    frame,
  );

test("the list ends at the moment shown until what comes is asked for", async () => {
  await withDemo(async (page) => {
    await openAt(page, 15_000);
    const told = await rowCount(page);
    await press(page, "#events .foot .future");
    assert.ok((await rowCount(page)) > told);
    assert.ok((await page.locator(`${ROWS}.future`).count()) > 0);
    await press(page, "#events .foot .future");
    assert.equal(await rowCount(page), told);
  });
});

test("a row goes to five seconds before, and again goes back", async () => {
  await withDemo(async (page) => {
    await openAt(page, 30_000);
    const flight = "#events .rows button[data-key='flown:0']";
    await press(page, "[data-tab=flown]");
    await press(page, flight);
    await until(page, 9000 - 150);
    assert.equal(await rowCount(page), 1); // it stays to be pressed, though it is ahead now
    await press(page, flight);
    await until(page, 30_000);
  });
});

test("the arrow keys go between the tabs, and only the chosen one is in the tab order", async () => {
  await withDemo(async (page) => {
    await openAt(page, 30_000);
    await page.locator("#events [data-tab=highlights]").focus();
    await page.keyboard.press("ArrowRight");
    const focused = await page.evaluate(() => document.activeElement?.textContent);
    assert.equal(focused, "Losses");
    assert.equal(await page.locator("#events [role=tab][tabindex='0']").count(), 1);
  });
});

test("the chat and the events are not open together", async () => {
  await withDemo(async (page) => {
    await openAt(page, 0);
    await press(page, "#bar .chat");
    assert.equal(await page.locator("#events").isVisible(), false);
    await press(page, "#bar .extra");
    assert.equal(await page.locator("#chat").isVisible(), false);
    assert.equal(await frameShown(page), 0);
  });
});

test("the panel's marks are groups that the viewer switches off", async () => {
  await withDemo(async (page) => {
    const flights = page.locator("#bar .marker[data-shape=chevron]");
    await flights.first().waitFor({ state: "attached" });
    await press(page, '#bar-menu [data-marks="commander-flown"]');
    await flights.first().waitFor({ state: "detached" });
    assert.ok((await page.locator("#bar .marker.own").count()) > 0);
  });
});
