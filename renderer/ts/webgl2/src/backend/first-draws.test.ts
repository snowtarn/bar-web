import assert from "node:assert/strict";
import test from "node:test";
import { fakeGl } from "../testing/fake-gl.ts";
import { FirstDraws, LONGEST_WAIT_MS, mayDraw } from "./first-draws.ts";
import type { Program } from "./program.ts";

const FRAME_MS = 16;
const SLOW_MS = 40;

/** `count` programs a pass each wants to draw with every frame, the GPU `slow` or not. */
function replay(count: number, { slow = false } = {}) {
  let gpuDone = true;
  const clientWaitSync = () => (gpuDone ? "DONE" : "TIMEOUT_EXPIRED");
  const { gl } = fakeGl({}, { fenceSync: () => ({}), clientWaitSync });
  const programs = Array.from(
    { length: count },
    (): Program => ({
      program: {},
      units: {},
      uniforms: new Map(),
      looks: false,
      turn: "none",
    }),
  );
  const turns = new FirstDraws(gl, programs);
  let now = 0;
  /** Draws a frame; how many passes were in it. */
  const frame = () => {
    now += slow ? SLOW_MS : FRAME_MS;
    turns.begin(now);
    const drawn = programs.filter(mayDraw).length;
    turns.end();
    return drawn;
  };
  const hold = (on: boolean) => {
    gpuDone = !on;
  };
  return { turns, frame, hold };
}

test("slow programs are let in one a frame", () => {
  const { frame } = replay(3, { slow: true });
  assert.deepEqual([frame(), frame(), frame(), frame()], [0, 1, 2, 3]);
});

test("quick programs are let in twice as many each time", () => {
  const { frame } = replay(7);
  assert.deepEqual([frame(), frame(), frame(), frame()], [0, 1, 3, 7]);
});

test("none is let in while the GPU is at the last ones", () => {
  const { frame, hold } = replay(3, { slow: true });
  frame();
  hold(true);
  assert.deepEqual([frame(), frame(), frame()], [1, 1, 1]);
  hold(false);
  assert.equal(frame(), 2);
});

test("none waits longer than the limit, however slow the GPU", () => {
  const { frame, hold } = replay(9, { slow: true });
  frame();
  hold(true);
  const frames = Array.from({ length: LONGEST_WAIT_MS / SLOW_MS }, frame);
  assert.equal(frames.at(-1), 1);
  assert.equal(frame(), 9);
});

test("a picture that must have everything lets them all in", () => {
  const { turns, frame } = replay(5);
  turns.all();
  assert.equal(frame(), 5);
});

test("something is waiting until every pass that asked was drawn", () => {
  const { turns, frame } = replay(1);
  assert.equal(turns.waiting, false);
  frame();
  assert.equal(turns.waiting, true);
  frame();
  assert.equal(turns.waiting, false);
});
