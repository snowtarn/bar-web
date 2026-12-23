import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BarVisibility,
  fractionIn,
  fractionOf,
  frameAt,
  nextSpeed,
  pixelFraction,
  playLook,
  SeekQueue,
  scrubAt,
  staysShown,
} from "./bar-model.mjs";

test("a fraction moves to the nearest whole pixel of the line", () => {
  assert.equal(pixelFraction(0.5004, 100), 0.5);
  assert.equal(pixelFraction(0.506, 100), 0.51);
});

test("a pixel fraction stays within the line, and a line has at least one pixel", () => {
  assert.equal(pixelFraction(1.2, 100), 1);
  assert.equal(pixelFraction(-0.1, 100), 0);
  assert.equal(pixelFraction(0.7, 0), 1);
});

const playing = { playing: true };

test("the bar shows after a poke and hides a few seconds later while playing", () => {
  const bar = new BarVisibility({ hideMs: 3000 });
  assert.equal(bar.shown(0, playing), false);
  bar.poke(1000);
  assert.equal(bar.shown(3999, playing), true);
  assert.equal(bar.shown(4000, playing), false);
});

test("a large screen keeps the bar, another only when the viewer chose it", () => {
  assert.equal(staysShown("large", false), true);
  assert.equal(staysShown("laptop", false), false);
  assert.equal(staysShown("laptop", true), true);
});

test("the bar stays while paused", () => {
  const bar = new BarVisibility();
  assert.equal(bar.shown(60_000, { playing: false }), true);
});

test("a hold keeps the bar, and letting go starts the time again", () => {
  const bar = new BarVisibility({ hideMs: 3000 });
  bar.hold("drag", true, 0);
  assert.equal(bar.shown(10_000, playing), true);
  bar.hold("drag", false, 10_000);
  assert.equal(bar.shown(12_999, playing), true);
  assert.equal(bar.shown(13_000, playing), false);
});

test("a swipe down hides the bar at once, even while paused, until the next poke", () => {
  const bar = new BarVisibility();
  bar.poke(0);
  bar.hide();
  assert.equal(bar.shown(1, { playing: false }), false);
  bar.poke(2);
  assert.equal(bar.shown(3, playing), true);
});

test("a pinned bar always shows", () => {
  const bar = new BarVisibility({ pinned: true });
  bar.hide();
  assert.equal(bar.shown(1e9, playing), true);
});

test("frames and fractions of the line map both ways, clamped", () => {
  assert.equal(fractionOf(150, 100, 300), 0.25);
  assert.equal(fractionOf(400, 100, 300), 1);
  assert.equal(frameAt(0.25, 100, 300), 150);
  assert.equal(frameAt(-1, 100, 300), 100);
  assert.equal(fractionOf(5, 5, 5), 0);
});

// A seek that finishes only when the test says so.
function controlledSeek() {
  const asked = [];
  const finish = [];
  const seek = (frame) => {
    asked.push(frame);
    return new Promise((resolve) => finish.push(resolve));
  };
  return { asked, finish, seek };
}

test("dragging asks for one seek at a time and then only the newest frame", async () => {
  const { asked, finish, seek } = controlledSeek();
  const queue = new SeekQueue(seek);
  queue.request(100);
  queue.request(200);
  queue.request(300);
  assert.deepEqual(asked, [100]);
  finish[0]();
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(asked, [100, 300]);
  finish[1]();
  await queue.idle();
  assert.equal(queue.done, 2);
});

const line = { left: 100, width: 200 };

test("the pointer over the middle of the line names the frame a seek there lands on", () => {
  const at = scrubAt(200, line, 0, 9000);
  assert.equal(at.frame, frameAt(fractionIn(200, 100, 200), 0, 9000));
  assert.equal(at.frame, 4500);
  assert.equal(at.text, "2:30");
});

test("past either end of the line the label names the first or the last time", () => {
  assert.deepEqual(scrubAt(40, line, 0, 9000), { frame: 0, text: "0:00", offset: 0 });
  assert.deepEqual(scrubAt(900, line, 0, 9000), { frame: 9000, text: "5:00", offset: 200 });
});

test("the label's position is the pointer's, measured from the line's left end", () => {
  assert.equal(scrubAt(130, line, 0, 9000).offset, 30);
});

test("a long game's label has hours", () => {
  assert.equal(scrubAt(300, line, 0, 30 * 3700).text, "1:01:40");
});

test("the play button shows a line icon of what a press does", () => {
  assert.deepEqual(playLook(true), { icon: "pause", says: "Pause (space)" });
  assert.deepEqual(playLook(false), { icon: "play", says: "Play (space)" });
});

test("the speed button goes to the next faster speed and, after the fastest, back to 1", () => {
  assert.deepEqual(
    [0.5, 1, 2, 8].map((s) => nextSpeed(s)),
    [1, 2, 4, 16],
  );
  assert.equal(nextSpeed(16), 1);
  assert.equal(nextSpeed(3), 4);
});
