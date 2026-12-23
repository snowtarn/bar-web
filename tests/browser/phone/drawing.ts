import type { Page } from "playwright-core";
import { whilePageMoves } from "../src/page-watch.ts";

const START_MS = 300_000;

// Waits until the page drew a few frames.
export async function drawing(page: Page): Promise<void> {
  const drawn = page.waitForFunction(() => (globalThis.ui?.viewer?.framesDrawn ?? 0) > 2, null, {
    timeout: 0,
  });
  await whilePageMoves(page, drawn, START_MS);
}
