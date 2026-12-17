import assert from "node:assert/strict";
import { test } from "node:test";
import {
  failures,
  findTools,
  glslPrograms,
  type Program,
  validate,
  wgslPrograms,
} from "./validate.ts";

const tools = findTools();

const wgsl = (source: string): Program => ({ name: "test", language: "wgsl", source });
const frag = (source: string): Program => ({ name: "test", language: "frag", source });

test("every WGSL module the WebGPU renderer creates is valid", async () => {
  const programs = await wgslPrograms();
  assert.ok(programs.length >= 20);
  assert.deepEqual(failures(programs, tools), []);
});

test("every GLSL stage the WebGL2 renderer compiles is valid", async () => {
  const programs = await glslPrograms();
  assert.ok(programs.length >= 40);
  assert.deepEqual(failures(programs, tools), []);
});

test("a small valid WGSL module and GLSL stage pass", () => {
  assert.equal(validate(wgsl("fn one() -> f32 { return 1.0; }"), tools), undefined);
  const glsl =
    "#version 300 es\nprecision highp float;\nout vec4 c;\nvoid main() { c = vec4(1.0); }\n";
  assert.equal(validate(frag(glsl), tools), undefined);
});

test("a WGSL function declared twice is refused (a helper named as another include's: outside)", async () => {
  const minimap = (await wgslPrograms()).find((p) => p.name === "MINIMAP_SHADER");
  assert.ok(minimap);
  assert.match(minimap.source, /fn outside\(/);
  const clash = wgsl(`${minimap.source}\nfn outside(bit: u32) -> bool { return bit != 0u; }\n`);
  assert.match(validate(clash, tools) ?? "", /redefinition of `outside`/);
});

test("a WGSL type error and a GLSL undeclared name are refused", () => {
  assert.match(validate(wgsl("fn f() -> f32 { return 1u; }"), tools) ?? "", /error/);
  const glsl =
    "#version 300 es\nprecision highp float;\nout vec4 c;\nvoid main() { c = missing; }\n";
  assert.match(validate(frag(glsl), tools) ?? "", /missing/);
});
