import assert from "node:assert/strict";
import test from "node:test";

import { PROGRAMS } from "../passes/programs.ts";
import { argsOf, type Call, fakeGl } from "../testing/fake-gl.ts";
import { GlPrograms } from "./gl-programs.ts";
import type { ProgramSpec } from "./program.ts";

const COUNT = Object.values<ProgramSpec>(PROGRAMS).filter((s) => s.looks !== "only").length;
const PARALLEL = { COMPLETION_STATUS_KHR: "COMPLETED" };

/** A context whose programs link, with `parallel` compiling or without. */
function context(parallel: boolean, answers: Record<string, unknown> = {}) {
  const canvas = new EventTarget();
  const made = fakeGl(
    {},
    {
      canvas,
      isContextLost: () => false,
      getExtension: () => (parallel ? PARALLEL : null),
      getProgramParameter: () => true,
      ...answers,
    },
  );
  return { ...made, canvas };
}

/** The links and the questions about programs, in order. */
function linksAndQuestions(calls: readonly Call[]): unknown[] {
  return calls.flatMap(({ name, args }) => {
    if (name === "linkProgram") return ["link"];
    return name === "getProgramParameter" ? [args[1]] : [];
  });
}

test("with parallel compiling every program is linked before the first question", () => {
  const { gl, calls } = context(true);
  new GlPrograms(gl);
  const order = linksAndQuestions(calls);
  assert.deepEqual(order.slice(0, COUNT), new Array(COUNT).fill("link"));
  assert.ok(!order.includes("LINK_STATUS"));
});

test("how the programs went is asked only once all are done", async () => {
  let done = false;
  const { gl, calls } = context(true, { getProgramParameter: () => done });
  const taken = new GlPrograms(gl).take();
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.ok(!linksAndQuestions(calls).includes("LINK_STATUS"));
  done = true;
  assert.deepEqual(Object.keys(await taken), Object.keys(PROGRAMS));
});

test("without it the programs are made one after another, each in its own task", async () => {
  const { gl, calls } = context(false);
  const programs = new GlPrograms(gl);
  assert.deepEqual(linksAndQuestions(calls), ["link", "LINK_STATUS"]);
  await programs.take();
  assert.equal(argsOf(calls, "linkProgram").length, COUNT);
});

test("each sampler has its unit, in the order the pass names them", async () => {
  const { gl } = context(true);
  const { minimapMap } = await new GlPrograms(gl).take();
  assert.deepEqual(minimapMap.units, { mapTexture: 0, heights: 1, fogField: 2 });
});

test("a shader that does not compile is told of when the programs are taken", async () => {
  const { gl } = context(true, {
    getProgramParameter: (_program: unknown, asked: string) => asked !== "LINK_STATUS",
    getAttachedShaders: () => ["shader"],
    getShaderParameter: () => false,
    getShaderInfoLog: () => "syntax error",
  });
  await assert.rejects(new GlPrograms(gl).take(), /^Error: compile: syntax error$/);
});

test("a context lost and given back has its programs made again", async () => {
  let lost = false;
  const { gl, calls, canvas } = context(true, { isContextLost: () => lost });
  const programs = new GlPrograms(gl);
  lost = true;
  const event = new Event("webglcontextlost", { cancelable: true });
  canvas.dispatchEvent(event);
  assert.ok(event.defaultPrevented);
  const taken = programs.take();
  lost = false;
  canvas.dispatchEvent(new Event("webglcontextrestored"));
  await taken;
  assert.equal(argsOf(calls, "linkProgram").length, 2 * COUNT);
});
