import assert from "node:assert/strict";
import { test } from "node:test";
import { PROGRAMS } from "../passes/programs.ts";
import { argsOf, fakeGl } from "../testing/fake-gl.ts";
import { mayDraw } from "./first-draws.ts";
import { LookPrograms, withLooks } from "./look-programs.ts";
import { finishProgram, type ProgramSpec, uniformOf, unmade } from "./program.ts";

const SPECS: Record<string, ProgramSpec> = {
  ground: { sources: ["#version 300 es\n", "#version 300 es\n"], looks: true },
  units: { sources: ["#version 300 es\n", "#version 300 es\n"], looks: true },
  icons: { sources: ["#version 300 es\n", "#version 300 es\n"] },
};

/** The programs of SPECS and their looks, with parallel compiling that is done once `linked` says so. */
function setUp() {
  const state = { linked: false };
  const { gl, calls } = fakeGl(
    {},
    {
      getExtension: () => ({ COMPLETION_STATUS_KHR: "COMPLETED" }),
      getProgramParameter: (_: unknown, asked: string) => asked !== "COMPLETED" || state.linked,
      getUniformLocation: (program: unknown) => ({ program }),
    },
  );
  const programs = Object.fromEntries(
    Object.entries(SPECS).map(([name, spec]) => [name, finishProgram(gl, {}, spec)]),
  );
  const looks = new LookPrograms(gl, SPECS, programs);
  const having = () => Object.keys(programs).filter((name) => programs[name]?.looks);
  const built = () => argsOf(calls, "linkProgram").length;
  return { gl, programs, looks, state, having, built };
}

test("nothing is built until looks are wanted, then only what has looks", () => {
  const { looks, built } = setUp();
  looks.want(false);
  looks.begin();
  assert.equal(built(), 0);
  looks.want(true);
  assert.equal(built(), 2);
});

test("programs are taken over one a frame once they are linked", () => {
  const { looks, state, having } = setUp();
  looks.want(true);
  looks.begin();
  assert.deepEqual(having(), []);
  state.linked = true;
  looks.begin();
  assert.deepEqual(having(), ["ground"]);
  assert.ok(looks.waiting);
  looks.begin();
  assert.deepEqual(having(), ["ground", "units"]);
  assert.ok(!looks.waiting);
});

test("a picture that must have everything waits for all of them", () => {
  const { looks, having } = setUp();
  looks.want(true);
  looks.all();
  assert.deepEqual(having(), ["ground", "units"]);
});

test("a program only for looks is drawn with while they are wanted", () => {
  const { gl } = setUp();
  const spec = { ...SPECS.ground, looks: "only" } as ProgramSpec;
  const program = unmade(spec);
  const looks = new LookPrograms(gl, { contacts: spec }, { contacts: program });
  assert.ok(!mayDraw(program));
  assert.equal(program.turn, "none");
  looks.want(true);
  looks.all();
  assert.ok(program.program);
  looks.want(false);
  assert.ok(!mayDraw(program));
});

test("without looks the first programs are back, and nothing is built twice", () => {
  const { looks, having, built } = setUp();
  for (const on of [true, false, true]) {
    looks.want(on);
    looks.all();
    assert.equal(having().length, on ? 2 : 0);
  }
  assert.equal(built(), 2);
});

test("a uniform's location is that of the version drawn with", () => {
  const { gl, looks, programs } = setUp();
  const { ground } = programs as Record<"ground", ReturnType<typeof finishProgram>>;
  const plain = uniformOf(gl, ground, "surface");
  looks.want(true);
  looks.all();
  assert.notEqual(uniformOf(gl, ground, "surface"), plain);
});

test("LOOKS is defined right after the version's line", () => {
  const { sources } = withLooks({
    sources: ["#version 300 es\nvertex", "#version 300 es\nfragment"],
  });
  assert.deepEqual(sources, [
    "#version 300 es\n#define LOOKS\nvertex",
    "#version 300 es\n#define LOOKS\nfragment",
  ]);
});

test("every program that asks for a look has a version with them", () => {
  // each program's text beyond what all of them share
  const asked = ({ sources }: ProgramSpec) =>
    Math.max(...sources.map((s) => (s.match(/\b(look|hazed)\(/g) ?? []).length));
  const shared = asked(PROGRAMS.snow);
  for (const [name, spec] of Object.entries<ProgramSpec>(PROGRAMS))
    if (spec.looks !== "only") assert.equal(spec.looks ?? false, asked(spec) > shared, name);
});
