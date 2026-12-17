import assert from "node:assert/strict";
import { test } from "node:test";
import { argsOf, fakeGl } from "../testing/fake-gl.ts";
import { Multisampled } from "./targets.ts";

// The framebuffers each blit reads and draws into, by the objects' numbers (null: the canvas).
function blits(calls: ReturnType<typeof fakeGl>["calls"]): [unknown, unknown][] {
  const reads = argsOf(calls, "bindFramebuffer").filter((a) => a[0] === "READ_FRAMEBUFFER");
  const draws = argsOf(calls, "bindFramebuffer").filter((a) => a[0] === "DRAW_FRAMEBUFFER");
  const id = (fb: unknown) => (fb === null ? null : (fb as { object: number }).object);
  return reads.map((r, i) => [id(r[1]), id(draws[i]?.[1])]);
}

test("into the canvas, the samples resolve through a single-sampled framebuffer", () => {
  const { gl, calls } = fakeGl();
  const ms = new Multisampled(gl, 4);
  const target = ms.of(8, 4).framebuffer as unknown as { object: number };
  calls.length = 0;
  ms.resolve(null);
  const [first, second] = blits(calls);
  assert.equal(first?.[0], target.object);
  assert.equal(second?.[1], null);
  assert.equal(first?.[1], second?.[0]);
});

test("into an RGBA8 framebuffer, the samples resolve at once", () => {
  const { gl, calls } = fakeGl();
  const ms = new Multisampled(gl, 4);
  ms.of(8, 4);
  calls.length = 0;
  const into = gl.createFramebuffer();
  ms.resolve(into);
  assert.equal(blits(calls).length, 1);
});
