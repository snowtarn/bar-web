import assert from "node:assert/strict";
import { test } from "node:test";
import { compactShader } from "./compact.ts";

test("comments, indentation and blank lines go; code lines stay lines", () => {
  const text = [
    "// What the file is.",
    "",
    "struct Frame {",
    "  sun: vec4f,   // towards the sun",
    "};   ",
    "",
  ].join("\n");
  assert.equal(compactShader(text), "struct Frame {\nsun: vec4f,\n};\n");
});

test("preprocessor and include lines are kept whole", () => {
  const text = '#version 300 es\n  #define TEAM 1\n#include "frame.glsl"\n';
  assert.equal(compactShader(text), '#version 300 es\n#define TEAM 1\n#include "frame.glsl"\n');
});
