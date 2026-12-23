// Whether a page makes sound as a visitor gets it: the link opened as it
// is, one tap once the page is up, the default camera. Passes when an
// AudioBufferSourceNode starts within the time given; what it saw (sources
// started, frames drawn, the page's sound stats) goes into the report, so a
// page that draws no frames (no frame read, no Sound event) is told apart
// from one that reads them and stays silent; with the renderer it chose.
import type { Page } from "playwright-core";
import { whilePageMoves } from "./page-watch.ts";
import { gotoWhenReachable } from "./run-page.ts";

const POLL_MS = 1000;
const PAGE_UP_MS = 600_000; // an engine page downloads the game and starts the engine first

export interface Listened {
  starts: number; // AudioBufferSourceNode.start calls after the tap
  waitedS: number;
  framesDrawn: number | null;
  sound: unknown; // the watch page's sound stats (globalThis.ui.sound.stats())
  problem: string | null; // the page's own sound problem (sound-health.mjs)
  renderer: string | null; // "webgpu · <adapter>" or "webgl2 · <adapter>"
}

// Counts source starts in the page (installed before it loads).
function countStarts(): void {
  const w = globalThis as unknown as { __starts: number };
  w.__starts = 0;
  const start = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (this: AudioBufferSourceNode, ...a) {
    w.__starts++;
    return start.apply(this, a as Parameters<typeof start>);
  };
}

type PageState = Omit<Listened, "waitedS">;

function state(page: Page): Promise<PageState> {
  return page.evaluate(() => {
    const w = globalThis as unknown as {
      __starts: number;
      ui?: {
        viewer?: { framesDrawn?: number };
        sound?: { stats(): unknown; problem: string | null };
        renderer?: { choice: { renderer: string }; adapter: string };
      };
    };
    const renderer = w.ui?.renderer;
    return {
      starts: w.__starts,
      framesDrawn: w.ui?.viewer?.framesDrawn ?? null,
      sound: w.ui?.sound?.stats() ?? null,
      problem: w.ui?.sound?.problem ?? null,
      renderer: renderer ? `${renderer.choice.renderer} · ${renderer.adapter}` : null,
    };
  });
}

// Opens `url`, waits for the page's sound, taps the page's middle once and
// listens up to `seconds`.
export async function listen(page: Page, url: string, seconds: number): Promise<Listened> {
  await page.addInitScript(countStarts);
  await gotoWhenReachable(page, url, 60_000);
  const sound = page.waitForFunction(
    () => (globalThis as { ui?: { sound?: unknown } }).ui?.sound,
    null,
    { timeout: 0 },
  );
  await whilePageMoves(page, sound, PAGE_UP_MS, { servers: [url] });
  const size = page.viewportSize() ?? { width: 800, height: 600 };
  await page.mouse.click(size.width / 2, size.height / 2);
  const tapped = Date.now();
  let now = await state(page);
  while (now.starts === 0 && Date.now() - tapped < seconds * 1000) {
    await page.waitForTimeout(POLL_MS);
    now = await state(page);
  }
  return { ...now, waitedS: (Date.now() - tapped) / 1000 };
}

// What is wrong with what was heard, or null.
export function listenProblem(l: Listened): string | null {
  if (l.starts > 0) return null;
  const drawn = l.framesDrawn === null ? "" : `, ${l.framesDrawn} frames drawn`;
  const why = l.problem ? `, the page says: ${l.problem}` : "";
  const renderer = l.renderer ? ` (${l.renderer})` : "";
  return `no sound started within ${Math.round(l.waitedS)} s of a tap${drawn}${why}${renderer}`;
}
