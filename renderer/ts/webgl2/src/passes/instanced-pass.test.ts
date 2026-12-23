import assert from "node:assert/strict";
import { test } from "node:test";
import type { Program } from "../backend/program.ts";
import { STATES } from "../backend/state.ts";
import { argsOf, fakeGl } from "../testing/fake-gl.ts";
import { InstancedPass } from "./instanced-pass.ts";

test("only the instances from the first changed one on are uploaded", () => {
  const { gl, calls } = fakeGl();
  const program = { program: {}, units: {}, turn: "had" } as unknown as Program;
  const spec = { attributes: [], floats: 4, vertices: 6, capacity: 8, state: STATES.craters };
  new InstancedPass(gl, program, spec).upload(new Float32Array(32), 6, 5);
  const [, offset, , from, length] = argsOf(calls, "bufferSubData")[0] ?? [];
  assert.deepEqual([offset, from, length], [5 * 16, 5 * 4, 4]);
});
