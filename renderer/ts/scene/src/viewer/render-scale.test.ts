import assert from "node:assert/strict";
import { test } from "node:test";
import {
  defaultBounds,
  fixedRatio,
  ladder,
  RenderScale,
  renderScaleFor,
  scaleSetting,
} from "./render-scale.ts";

// A fake clock: frames of a given interval, fed to the scale as a page's loop would.
class Clock {
  now = 0;
  private readonly scale: RenderScale;

  constructor(scale: RenderScale) {
    this.scale = scale;
  }

  // Draws frames of `intervalMs` for `seconds`.
  frames(intervalMs: number, seconds: number): void {
    for (let t = 0; t < seconds * 1000; t += intervalMs) {
      this.now += intervalMs;
      this.scale.frame(this.now, intervalMs);
    }
  }

  // Frames whose interval is a function of the ratio drawn at (a GPU bound by pixels).
  framesAt(intervalOf: (ratio: number) => number, seconds: number): void {
    const end = this.now + seconds * 1000;
    while (this.now < end) {
      const ms = intervalOf(this.scale.ratio);
      this.now += ms;
      this.scale.frame(this.now, ms);
    }
  }
}

const round2 = (x: number) => Math.round(x * 100) / 100;
const PHONE = { pixelRatio: 3, shortSide: 280 };

test("the default cap: 2 on a computer, 1.5 on a phone with a high ratio, never above the screen's", () => {
  assert.deepEqual(defaultBounds({ pixelRatio: 2, shortSide: 900 }), { min: 1, max: 2 });
  assert.deepEqual(defaultBounds({ pixelRatio: 3, shortSide: 1200 }), { min: 1, max: 2 });
  assert.deepEqual(defaultBounds(PHONE), { min: 1, max: 1.5 });
  assert.deepEqual(defaultBounds({ pixelRatio: 2, shortSide: 390 }), { min: 1, max: 2 });
  assert.deepEqual(defaultBounds({ pixelRatio: 1, shortSide: 900 }), { min: 1, max: 1 });
  assert.deepEqual(defaultBounds({ pixelRatio: 0.8, shortSide: 900 }), { min: 0.8, max: 0.8 });
});

test("the setting: auto, or a ratio; a fixed ratio is at most the screen's", () => {
  assert.equal(scaleSetting(null), "auto");
  assert.equal(scaleSetting("auto"), "auto");
  assert.equal(scaleSetting("1.5"), 1.5);
  assert.throws(() => scaleSetting("big"));
  assert.throws(() => scaleSetting("0"));
  assert.equal(fixedRatio(3, { pixelRatio: 2, shortSide: 900 }), 2);
  assert.equal(fixedRatio(0.1, PHONE), 0.5);
});

test("the ladder steps down by about 0.8 to the minimum", () => {
  assert.deepEqual(ladder({ min: 1, max: 2 }).map(round2), [2, 1.68, 1.41, 1.19, 1]);
  assert.deepEqual(ladder({ min: 1, max: 1.5 }).map(round2), [1.5, 1.22, 1]);
  assert.deepEqual(ladder({ min: 1, max: 1 }), [1]);
});

test("fast frames keep the highest ratio", () => {
  const scale = new RenderScale({ min: 1, max: 2 });
  new Clock(scale).frames(16.7, 30);
  assert.equal(scale.ratio, 2);
  assert.equal(scale.changes, 0);
});

test("slow frames lower the ratio a step at a time while each step helps", () => {
  const scale = new RenderScale({ min: 1, max: 2 });
  const clock = new Clock(scale);
  clock.framesAt((r) => 10 * r * r, 20); // pixels cost: 40 ms at 2, 10 ms at 1
  assert.equal(round2(scale.ratio), 1.41); // 20 ms: fast enough, not fast to raise
  assert.equal(scale.lastChange, "slow");
});

test("one long frame in a window changes nothing", () => {
  const scale = new RenderScale({ min: 1, max: 2 });
  const clock = new Clock(scale);
  for (let i = 0; i < 10; i++) {
    clock.frames(16.7, 0.9);
    clock.frames(200, 0.2);
  }
  assert.equal(scale.ratio, 2);
});

test("a hidden page's long gaps are not frames", () => {
  const scale = new RenderScale({ min: 1, max: 2 });
  const clock = new Clock(scale);
  clock.frames(1000, 30);
  assert.equal(scale.ratio, 2);
});

test("a step down that does not make frames faster is undone, and not tried again soon", () => {
  const scale = new RenderScale({ min: 1, max: 1.5 });
  const clock = new Clock(scale);
  clock.frames(50, 4); // slow whatever the ratio: the cost is not the pixels
  assert.equal(scale.ratio, 1.5);
  assert.equal(scale.lastChange, "no-gain");
  const changes = scale.changes;
  clock.frames(50, 30);
  assert.equal(scale.changes, changes);
  assert.equal(scale.ratio, 1.5);
});

test("a phone: from the cap 1.5 down to 1, at its frame times (48 ms, 39 ms)", () => {
  const scale = new RenderScale(defaultBounds(PHONE));
  const clock = new Clock(scale);
  const phone = (r: number) => 39 + 9 * ((r * r - 1) / (1.5 * 1.5 - 1));
  clock.framesAt(phone, 20);
  assert.equal(scale.ratio, 1);
});

test("fast frames raise the ratio again, a step at a time", () => {
  const scale = new RenderScale({ min: 1, max: 2 }, 1);
  const clock = new Clock(scale);
  clock.frames(16.7, 4);
  assert.equal(round2(scale.ratio), 1.19);
  clock.frames(16.7, 20);
  assert.equal(scale.ratio, 2);
});

test("a ratio found too slow is tried again later, each time later (no flicker)", () => {
  const scale = new RenderScale({ min: 1, max: 1.5 });
  const tries: number[] = [];
  const clock = new Clock(scale);
  const atTop = (r: number) => (r === 1.5 ? 30 : 16);
  for (let s = 0; s < 120; s++) {
    clock.framesAt(atTop, 1);
    if (scale.ratio === 1.5 && scale.lastChange === "fast" && tries.at(-1) !== scale.changes)
      tries.push(scale.changes);
  }
  // down at once; tried again after about 10 s, 20 s and 40 s of waiting
  assert.equal(scale.changes, 7);
  assert.equal(tries.length, 3);
  assert.equal(round2(scale.ratio), 1.22);
});

test("a fixed ratio never changes", () => {
  const scale = RenderScale.fixed(1.5);
  new Clock(scale).frames(100, 30);
  assert.equal(scale.ratio, 1.5);
  assert.equal(scale.adaptive, false);
  assert.equal(scale.lastChange, "fixed");
});

test("a setting makes its scale: auto within the bounds, a number fixed", () => {
  assert.deepEqual(renderScaleFor("auto", PHONE).bounds, { min: 1, max: 1.5 });
  assert.equal(renderScaleFor("auto", PHONE).adaptive, true);
  assert.equal(renderScaleFor(3, PHONE).ratio, 3);
  assert.equal(renderScaleFor(3, PHONE).adaptive, false);
  assert.equal(renderScaleFor("auto", PHONE, { min: 1, max: 1.2 }).ratio, 1.2);
});
