import assert from "node:assert/strict";
import { test } from "node:test";
import { type Commands, helpText, runCommandLine } from "./command-line.ts";
import { ExitError } from "./exit-error.ts";

const failing = (code: number): Commands => ({
  fail: {
    summary: "fails",
    load: async () => ({
      run: async () => {
        throw new ExitError("no such replay", code);
      },
    }),
  },
});

test("help lists each command with its summary, aligned", () => {
  const commands: Commands = {
    a: { summary: "first", load: async () => ({ run: async () => {} }) },
    long: { summary: "second", load: async () => ({ run: async () => {} }) },
  };
  assert.equal(
    helpText("tool", commands),
    "usage: tool <command> [options]\n\n  a     first\n  long  second",
  );
});

test("an expected failure sets the exit code instead of throwing", async () => {
  await runCommandLine("tool", failing(3), ["fail"]);
  assert.equal(process.exitCode, 3);
  process.exitCode = 0;
});
