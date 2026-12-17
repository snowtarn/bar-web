import assert from "node:assert/strict";
import { test } from "node:test";
import { errorLine, tailWithoutStack } from "./error-line.ts";

const THROWN = `==> record
file:///opt/bar-web/tools/replay/src/record/record.ts:42
    throw new Error("not recording");
          ^

Error: not recording: map 'X' is not in /c/maps
    at precheck (file:///opt/bar-web/tools/replay/src/record/record.ts:42:11)
    at async dispatch (file:///opt/bar-web/tools/replay/src/common/command-line.ts:36:3)

Node.js v26.13.1
`;

test("a thrown error's line, not Node's version", () => {
  assert.equal(errorLine(THROWN), "Error: not recording: map 'X' is not in /c/maps");
});

test("an expected failure's line", () => {
  assert.equal(errorLine("==> fetch\nerror: HTTP 404\n"), "error: HTTP 404");
});

test("a typed error's line", () => {
  assert.equal(
    errorLine("TypeError [ERR_X]: bad\n    at f (a.ts:1:1)\n"),
    "TypeError [ERR_X]: bad",
  );
});

test("a system call's error, not the closing brace of its fields", () => {
  const text =
    "==> assemble\n[Error: EMFILE: too many open files, open '/w/a.br'] {\n  errno: -24,\n}\n";
  assert.equal(errorLine(text), "[Error: EMFILE: too many open files, open '/w/a.br'] {");
});

test("without an error line, the last line that is not a stack frame", () => {
  assert.equal(errorLine("==> encode\nkilled\n    at x\n\nNode.js v26.13.1\n"), "killed");
  assert.equal(errorLine(""), "");
});

test("the tail leaves out stack frames and Node's version", () => {
  assert.equal(tailWithoutStack(THROWN, 2), "^\nError: not recording: map 'X' is not in /c/maps");
});
