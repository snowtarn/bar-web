// Presenting to a canvas in headless Chromium needs the Vulkan flags in CANVAS_FLAGS.
// With them the frame reaches the screenshot; without them the submit fails (headless
// Chromium has no swap chain for a canvas otherwise).
import assert from "node:assert/strict";
import { test } from "node:test";
import { HEADLESS_CHROMIUM_ARGS, WEBGPU_FLAG } from "../src/config.ts";
import { waitForResult } from "../src/run-page.ts";
import { pixelOf, withPage } from "./helpers.ts";

const RED = [255, 0, 0, 255];
const WHITE = [255, 255, 255, 255];
const CANVAS_CENTRE = 32;

async function canvasRun(args: string[]) {
  return withPage("canvas", { args }, async (page) => {
    const result = (await waitForResult(page)) as Record<string, unknown>;
    const screenshot = await page.screenshot();
    return { result, pixel: await pixelOf(page, screenshot, CANVAS_CENTRE, CANVAS_CENTRE) };
  });
}

test("a canvas frame is presented and shows in the screenshot", async () => {
  const { result, pixel } = await canvasRun(HEADLESS_CHROMIUM_ARGS);
  assert.deepEqual(result, {});
  assert.deepEqual(pixel, RED);
});

test("without the Vulkan flags the canvas frame fails and the screenshot is blank", async () => {
  const { result, pixel } = await canvasRun([WEBGPU_FLAG]);
  assert.match(String(result.error), /external Instance reference no longer exists/);
  assert.deepEqual(pixel, WHITE);
});
