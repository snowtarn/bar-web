// How a chat caption fades out (a stepped fade looks like lag): plays at
// speed 1 from shortly before a line's last second and samples its opacity on
// every display frame for a few seconds. Smooth: many distinct levels and no
// big step between two frames; stepped (a 250 ms timer): a few levels
// with jumps of about a quarter.
import type { Page } from "playwright-core";

type Sample = [number, number]; // ms since the start, opacity

async function inPage(): Promise<{ line: number | null; samples: Sample[] }> {
  const { ctx } = globalThis.ui.ui;
  const chat = ctx.stats?.chat ?? [];
  const index = chat.findIndex((l: { frame: number }) => l.frame > 600);
  if (index < 0) return { line: null, samples: [] };
  ctx.transport.setPlayback(1, true);
  await ctx.transport.seek(chat[index].frame + 4 * 30);
  await new Promise((r) => setTimeout(r, 800));
  ctx.transport.setPlayback(1, false);
  const samples: Sample[] = [];
  const start = performance.now();
  await new Promise<void>((done) => {
    const tick = () => {
      const t = performance.now() - start;
      const e = document.querySelector(`#captions .caption[data-index="${index}"]`);
      samples.push([Math.round(t), e ? Number(getComputedStyle(e).opacity) : 0]);
      if (t < 3500) requestAnimationFrame(tick);
      else done();
    };
    requestAnimationFrame(tick);
  });
  return { line: index, samples };
}

// Levels seen and the largest change between two display frames while it fades.
export function judgeFade(samples: Sample[]) {
  const fading = samples.filter(([, o]) => o > 0.001 && o < 0.999);
  let step = 0;
  for (let i = 1; i < samples.length; i++)
    step = Math.max(step, Math.abs(samples[i][1] - samples[i - 1][1]));
  const levels = new Set(fading.map(([, o]) => o.toFixed(2))).size;
  return { frames: samples.length, fadingFrames: fading.length, levels, largestStep: step };
}

export async function fadeCheck(page: Page) {
  const { line, samples } = await page.evaluate(inPage);
  return { line, ...judgeFade(samples), samples: samples.filter((_, i) => i % 3 === 0) };
}
