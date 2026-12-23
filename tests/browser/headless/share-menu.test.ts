// Sharing on the demo page: the share button copies the link to the moment at once. The menu beside
// it names the times a link can start at, copies the one pressed, and steps to the exact moment.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Page } from "playwright-core";
import { withDemo } from "./ui-demo.ts";

const press = (page: Page, selector: string) =>
  page.locator(selector).evaluate((e) => (e as HTMLElement).click());

const pauseAt = (page: Page, frame: number) =>
  page.evaluate(async (frame) => {
    const { transport } = (globalThis as unknown as { demoUi: { ctx: DemoContext } }).demoUi.ctx;
    transport.setPlayback(1, true);
    await transport.seek(frame);
  }, frame);

interface DemoContext {
  transport: { setPlayback(speed: number, paused: boolean): void; seek(f: number): Promise<void> };
}

const times = (page: Page) => page.locator("#bar-share .at").allTextContents();

const copiedTime = async (page: Page) =>
  new URL(await page.evaluate(() => navigator.clipboard.readText())).searchParams.get("t");

const pausedAtOneMinute = (fn: (page: Page) => Promise<void>) =>
  withDemo(async (page) => {
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await pauseAt(page, 60 * 30);
    await fn(page);
  });

async function withShareMenu(fn: (page: Page) => Promise<void>): Promise<void> {
  await pausedAtOneMinute(async (page) => {
    await press(page, "#bar .share-more");
    await page.waitForFunction(
      () => document.querySelector("#bar-share .at")?.textContent === "1:00",
    );
    await fn(page);
  });
}

test("the share button copies the link to the moment, by mouse and by keyboard", async () => {
  await pausedAtOneMinute(async (page) => {
    await press(page, "#bar .share");
    await page.getByText("Link copied, it starts at 1:00").waitFor();
    assert.equal(await copiedTime(page), "1:00");
    assert.equal(await page.isVisible("#bar-share"), false);
    await pauseAt(page, 30 * 30);
    await page.focus("#bar .share");
    await page.keyboard.press("Enter");
    await page.getByText("Link copied, it starts at 0:30").waitFor();
    assert.equal(await copiedTime(page), "0:30");
  });
});

test("a link the browser will not copy is shown, selected", async () => {
  await pausedAtOneMinute(async (page) => {
    await page.evaluate(() => {
      navigator.clipboard.writeText = () => Promise.reject(new Error("denied"));
    });
    await press(page, "#bar .share");
    await page.waitForSelector("#bar-share .blocked");
    const selected = await page.evaluate(() => {
      const field = document.activeElement as HTMLInputElement;
      return field.value.slice(field.selectionStart ?? 0, field.selectionEnd ?? 0);
    });
    assert.equal(new URL(selected).searchParams.get("t"), "1:00");
    await page.keyboard.press("Escape");
    assert.equal(await page.isVisible("#bar-share"), false);
  });
});

test("the menu names the times and copies the link pressed", async () => {
  await withShareMenu(async (page) => {
    assert.deepEqual(await times(page), ["1:00", "0:55", "0:50"]);
    await press(page, '#bar-share .start[data-lead="5"]');
    await page.getByText("Link copied, it starts at 0:55").waitFor();
    assert.equal(await copiedTime(page), "0:55");
    assert.equal(await page.isVisible("#bar-share"), false);
  });
});

test("a step moves the playback and the times", async () => {
  await withShareMenu(async (page) => {
    await press(page, '#bar-share button[title="Back 1 second"]');
    await page.waitForFunction(
      () => document.querySelector("#bar-share .at")?.textContent === "0:59",
    );
    assert.deepEqual(await times(page), ["0:59", "0:54", "0:49"]);
  });
});

test("Escape and a press elsewhere close the menu", async () => {
  await withShareMenu(async (page) => {
    await page.keyboard.press("Escape");
    assert.equal(await page.isVisible("#bar-share"), false);
    await press(page, "#bar .share-more");
    assert.equal(await page.isVisible("#bar-share"), true);
    await page.mouse.click(400, 200);
    assert.equal(await page.isVisible("#bar-share"), false);
  });
});
